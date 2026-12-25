/**
 * Import handlers — IndexedDB-backed implementations
 */
import { importedAccountTypeError } from '../../../../../shared/accountSchema'
import {
  changesToAskAbout,
  checkChangeRefusal,
  defaultDriftCheck,
  movedAnchor,
  planCheckMove,
  withRowsNow,
} from '../../../../../shared/balanceAnchors'
import {
  importOptionsWithRules,
  resolveEffectiveRules,
} from '../../../../../shared/bankImport/rulesSpec'
import {
  checkedPeriodItemFields,
  checkedPeriodList,
  checkedPeriodPairKey,
  NOT_WAITING,
  planEffects,
  previewWaitingList,
  readingOf,
} from '../../../../../shared/checkedPeriod'
import { changedColumns, editOutcome } from '../../../../../shared/editedRows'
import { filedColumns, NOT_FILED } from '../../../../../shared/filedBy'
import { chosenRow } from '../../../../../shared/filing/remembered'
import { kindForName } from '../../../../../shared/guidance/kinds'
import { parseImportCsv } from '../../../../../shared/importCsv'
import { readImportDate } from '../../../../../shared/importDate'
import { planImport } from '../../../../../shared/importPlan'
import { IMPORT_PLAN } from '../../../../../shared/importPlan.messages'
import {
  existingAccountStart,
  startingBalanceKeptNote,
  startingBalancesGiven,
} from '../../../../../shared/importRowChecks'
import { checkSheetFetch } from '../../../../../shared/importSourceSchema'
import { IMPORT_SOURCE_MESSAGES } from '../../../../../shared/importSourceSchema.messages'
import { uploadRefusal } from '../../../../../shared/importUpload'
import { IMPORT_UPLOAD_MESSAGES } from '../../../../../shared/importUpload.messages'
import {
  filledMark,
  joinOutcome,
  joinPairKey,
  joinRecordFields,
} from '../../../../../shared/joinedLines'
import { refusalOf } from '../../../../../shared/refusal'
import { teachBody } from '../../../../../shared/rememberedSchema'
import { ROW_GUARD_MESSAGES, rowAsRead, stillAsRead } from '../../../../../shared/rowGuard'
import { importPageSourceOf } from '../../../../../shared/transactionSources'
import { transferPairKey, waitingPairKey } from '../../../../../shared/transferLinks'
import {
  keptLegOf,
  linkedClearedStates,
  ownClearedState,
  writeReviewDetail,
} from '../../../../../shared/transferReviews'
import { localToday } from '../../../utils/period'
import { getLocalCurrency } from '../../api'
import { normalizeCurrencyCode } from '../../currencies'
import { parseImportNumber } from '../../importNumber'
import {
  ANCHORS_STORE,
  anchorsOfAccount,
  checksForAccounts,
  countingDeltas,
  latestAnchorDays,
  localComputedBalance,
  localEffects,
} from '../anchorStore'
import { BaseCurrencyConflictError, ensureBaseCurrency } from '../baseCurrency'
import {
  datedBalanceDeltas,
  getDB,
  PEOPLE_STORE,
  ProfileGoneError,
  REVIEWS_STORE,
  SOURCES_STORE,
} from '../idb'
import { json, refuse, writeProfileIdFromHeaders } from './helpers'
import { localBankImportRules } from './importRules'
import { recordStopsSoftly, rememberedRows } from './remembered'
import { teachAfterImport } from './teach'
import { readUploadWithin, uploadReader } from './uploadRead'
import { waitingLedger } from './waitingLedger'
import type { AnchorMove, LedgerRow } from '../../../../../shared/balanceAnchors'
import type {
  AccountRef,
  CategoryRef,
  ExistingImportSource,
  ExistingTransferReview,
  ImportRowFields,
  LinkRowRef,
  PersonRef,
  PlannedFiled,
  PlannedLink,
  PlannedPairDetail,
  PlannedRow,
} from '../../../../../shared/importPlan'
import type { ImportNote, ImportRowWarning } from '../../../../../shared/importRowChecks'
import type { TransactionSourceRecord } from '../../../../../shared/transactionSources'
import type { StoredLinkRestore, TransferReviewRow } from '../../../../../shared/transferReviews'
import type { StoredRow } from '../anchorStore'

/** Parse a spreadsheet amount cell that may be numeric or locale-formatted text
 *  ("1.234,56", "1,234.56", "1234,56"). Bare parseFloat truncated these — a 1000x
 *  corruption for European statements (audit I1). Returns NaN for blank/garbage.
 *  Exported for tests. */
export function parseAmount(v: unknown): number {
  return parseImportNumber(v) ?? NaN
}

/** Today on the person's calendar, the fallback for a row whose sheet gave no date. */
export function isoToday(): string {
  return localToday()
}

function toStr(v: unknown): string {
  if (v === null || v === undefined) return ''
  if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') return ''
  return String(v)
}

/** A date cell as yyyy-mm-dd, or '' when it names no day. Read as the Worker reads it
 *  (shared/importDate.ts). Exported for tests. */
export function normalizeDate(v: unknown): string {
  return readImportDate(v)
}

/**
 * A file uploaded on the Import page, read as the Worker reads it (shared/importUpload.ts): its
 * header row, the rows under it as lists of cells, and the workbook's sheets. Stateless: the page
 * chooses another sheet by uploading the file again with that sheet's `sheetName`. The file is
 * read off the page's thread, with a time limit (uploadRead.ts).
 */
export async function importUpload(body: unknown): Promise<Response> {
  const form = body instanceof FormData ? body : null
  const entry = form?.get('file') ?? form?.get('import') ?? null
  const file = entry instanceof File ? entry : null
  const refused = uploadRefusal(file)
  if (refused || !file) {
    const answer = refused ?? { status: 400, fields: { file: IMPORT_UPLOAD_MESSAGES.file } }
    return json(refusalOf(answer.fields), answer.status)
  }
  const requested = form?.get('sheetName')
  const sheet = await readUploadWithin(
    uploadReader(),
    {
      name: file.name,
      type: file.type,
      size: file.size,
      bytes: new Uint8Array(await file.arrayBuffer()),
    },
    typeof requested === 'string' ? requested : undefined
  )
  if (!sheet.ok) return refuse(sheet.fields)
  return json(sheet.value)
}

/**
 * The old pick-a-sheet step after an upload, which kept the workbook in memory under a session.
 * Retired as the Worker's is: the page uploads the file again with the sheet's name.
 */
export async function importFileSheet(): Promise<Response> {
  return json(
    { error: 'Re-upload via /api/import/upload with a sheetName field (stateless Worker flow).' },
    410
  )
}

export async function importGoogleSheet(body: unknown): Promise<Response> {
  // The Worker's rule and words for the link (shared/importSourceSchema.ts).
  const checked = checkSheetFetch(body)
  if (!checked.ok) return refuse(checked.fields)
  // The tab read is the link's gid, or the first tab, in every way below, as the Worker reads it.
  // A tab name the page sends is not used: none is known here (the CSV does not carry it), so the
  // answer names none, where it said "Sheet1" and the page sent that back as the tab for the
  // Visualization API to read (review of 19 Nov).
  const { id: sheetId, gid } = checked.value

  // CSV parse helper (handles quoted fields, commas in values)
  const parseCSV = (text: string): { headers: string[]; rows: string[][] } => parseImportCsv(text)

  const GOOGLE_SHEETS_TIMEOUT = 10000

  // Fetch helper that rejects on non-ok or non-data response
  const tryFetch = async (url: string): Promise<Response> => {
    const controller = new AbortController()
    const timer = setTimeout(() => {
      controller.abort()
    }, GOOGLE_SHEETS_TIMEOUT)
    try {
      const res = await fetch(url, { signal: controller.signal })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return res
    } finally {
      clearTimeout(timer)
    }
  }

  // Try a single strategy — returns the parsed result or throws
  const tryStrategy = async (
    url: string,
    parser: (text: string) => ReturnType<typeof json> | null
  ): Promise<ReturnType<typeof json>> => {
    const res = await tryFetch(url)
    const text = await res.text()
    // Reject HTML responses (Google login walls, CORS errors disguised as HTML)
    const trimmed = text.trim()
    if (trimmed.startsWith('<!DOCTYPE') || trimmed.startsWith('<html')) {
      throw new Error('HTML response: likely CORS or auth wall')
    }
    const parsed = parser(trimmed)
    if (parsed) return parsed
    throw new Error('Parse returned empty')
  }

  /** Strip trailing columns that are both empty-headed and empty-bodied */
  const cleanColumns = (
    headers: string[],
    rows: string[][]
  ): { headers: string[]; rows: string[][] } => {
    // Find last column with a meaningful header or data
    let lastUsed = -1
    for (let c = 0; c < headers.length; c++) {
      const hasHeader = headers[c] && !/^[A-Z]{1,2}$/.test(headers[c])
      const hasData = rows.some((r) => r[c] && r[c].trim())
      if (hasHeader || hasData) lastUsed = c
    }
    if (lastUsed >= 0 && lastUsed < headers.length - 1) {
      return {
        headers: headers.slice(0, lastUsed + 1),
        rows: rows.map((r) => r.slice(0, lastUsed + 1)),
      }
    }
    return { headers, rows }
  }

  /**
   * The names and the rows of the Visualization API's answer. Google guesses which rows hold the
   * names, and can find none in a sheet whose cells are all text. They are in the first row that
   * isn't empty then, where the CSV ways and the Worker take them from. Every entry the import can
   * bring in has an amount it can read, so a first row with a number in it stays an entry.
   */
  const withNames = (
    headers: string[],
    rows: string[][]
  ): { headers: string[]; rows: string[][] } => {
    if (headers.some(Boolean)) return { headers, rows }
    const at = rows.findIndex((row) => row.some((cell) => cell.trim() !== ''))
    const first: string[] | undefined = rows[at]
    if (!first || first.some((cell) => parseImportNumber(cell) !== null)) return { headers, rows }
    // The answer may leave out a row's last empty cells, so the columns count, not the cells.
    return { headers: headers.map((_, i) => (first[i] ?? '').trim()), rows: rows.slice(at + 1) }
  }

  // Every way below asks Google itself. No other service may come between: it would see the sheet's
  // link, and the sheet with it (audit M-11).

  // Strategy 1: Published CSV, which Google answers for a published sheet only
  const pubUrl = gid
    ? `https://docs.google.com/spreadsheets/d/${sheetId}/pub?output=csv&gid=${gid}`
    : `https://docs.google.com/spreadsheets/d/${sheetId}/pub?output=csv`
  const strategy1 = tryStrategy(pubUrl, (text) => {
    const { headers, rows } = parseCSV(text)
    const cleaned = cleanColumns(headers, rows)
    return json({
      headers: cleaned.headers,
      rows: cleaned.rows,
      sheetNames: [],
      selectedSheet: '',
    })
  })

  // Strategy 2: Google Visualization API
  const gvizUrl = `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:json${gid ? `&gid=${gid}` : ''}`
  const strategy2 = tryStrategy(gvizUrl, (text) => {
    const jsonStr = text
      .replace(/^\)\]\}'/, '')
      .replace(/^\/\*O_o\*\/\s*google\.visualization\.Query\.setResponse\(/, '')
      .replace(/\);?\s*$/, '')
    const parsed = JSON.parse(jsonStr)
    if (!parsed.table) return null
    const rawCols = parsed.table.cols.map((c: Record<string, unknown>) => {
      const label = (c.label as string) || ''
      const id = (c.id as string) || ''
      // Google Viz uses Excel-style column letters (A, B, ..., L, M, ...) as id
      // If label is empty and id is a single/double uppercase letter, treat as empty header
      if (!label && /^[A-Z]{1,2}$/.test(id)) return ''
      return label || id
    })
    const dataRows: string[][] = (parsed.table.rows || []).map((r: Record<string, unknown>) =>
      (r.c as Array<{ v: unknown }>).map((cell) => {
        const v = cell?.v
        if (v === null || v === undefined) return ''
        return typeof v === 'string'
          ? v
          : typeof v === 'number'
            ? String(v)
            : typeof v === 'boolean'
              ? String(v)
              : JSON.stringify(v)
      })
    )
    const named = withNames(rawCols, dataRows)
    const gvizCleaned = cleanColumns(named.headers, named.rows)
    return json({
      headers: gvizCleaned.headers,
      rows: gvizCleaned.rows,
      sheetNames: [],
      selectedSheet: '',
    })
  })

  // Strategy 3: CSV export
  const csvUrl = gid
    ? `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${gid}`
    : `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv`
  const strategy3 = tryStrategy(csvUrl, (text) => {
    const { headers, rows } = parseCSV(text)
    const cleaned = cleanColumns(headers, rows)
    return json({
      headers: cleaned.headers,
      rows: cleaned.rows,
      sheetNames: [],
      selectedSheet: '',
    })
  })

  // Race all strategies against each other and a hard deadline
  let deadlineTimer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_, reject) => {
    deadlineTimer = setTimeout(() => {
      reject(new Error('TIMEOUT'))
    }, GOOGLE_SHEETS_TIMEOUT + 500)
  })

  const strategies: Promise<ReturnType<typeof json>>[] = [strategy1, strategy2, strategy3]
  // All three are under way at once and awaited in turn below. One that fails after an earlier one
  // answered has no one waiting for it any more: its failure is handled here, as nothing.
  for (const strategy of strategies) strategy.catch(() => undefined)

  // Try strategies sequentially with fast failure — first success wins,
  // but each gets at most GOOGLE_SHEETS_TIMEOUT total across all attempts
  try {
    const result = await Promise.race([
      (async () => {
        for (const s of strategies) {
          try {
            return await s
          } catch {
            // This way failed. Any after it are under way already.
          }
        }
        throw new Error('No way into the sheet worked')
      })(),
      deadline,
    ])
    return result as ReturnType<typeof json>
  } catch {
    return json(
      {
        // The Worker's words for a sheet it cannot read: share it by its link, or upload it. The
        // page shows `error` at the link. It said "Could not access the Google Sheet from the
        // browser." there, and kept the advice in `message`, which nothing showed.
        error: IMPORT_SOURCE_MESSAGES.sheetUnreadable,
        serverlessMode: true,
      },
      422
    )
  } finally {
    clearTimeout(deadlineTimer)
  }
}

/**
 * Import anyway (L4a, handlers/checkedPeriod.ts), as on the Worker (executeImport `release`): the
 * rows are rows that wait at a balance check, imported again. Their held sources are left out of
 * matching and deleted once their rows are in; no row waits; and the write asks first when it
 * changes a checked period, unless `confirm`.
 */
export interface ReleaseHeld {
  /** The profile the rows wait in. */
  profileId: number
  sourceIds: number[]
  confirm: boolean
  /**
   * `move`: the checks move with the rows (shared/balanceAnchors.ts planCheckMove), so nothing
   * asks; `keep` (the default) keeps them, under the soft lock.
   */
  check?: 'keep' | 'move'
}

/**
 * The rows go to the profile the request names (X-Profile-Id), as on the Worker: a saved sheet's
 * Sync reads the sheet first, and the tab may have another profile open once it is read.
 */
export async function importExecute(
  body: unknown,
  headers?: HeadersInit,
  release?: ReleaseHeld
): Promise<Response> {
  try {
    const data = body as Record<string, unknown>
    const mapping = (data.mapping as Record<string, string>) || {}
    const dryRun = Boolean(data.dry_run)
    const categoryTypes = (data.categoryTypes as Record<string, string>) || {}
    const accountTypes = (data.accountTypes as Record<string, string>) || {}
    const accountBalances = (data.accountBalances as Record<string, string>) || {}
    const accountBalanceDates = (data.accountBalanceDates as Record<string, string>) || {}
    let defaultCurrency: string
    try {
      defaultCurrency = await ensureBaseCurrency(
        normalizeCurrencyCode(data.defaultCurrency, getLocalCurrency()),
        !dryRun
      )
    } catch (error) {
      if (error instanceof BaseCurrencyConflictError) {
        return json({ error: error.message }, 409)
      }
      throw error
    }

    // The rows come with the request, as on the Worker, from every tab of the Import page: a
    // file, a pasted CSV or a Google Sheet.
    if (!Array.isArray(data.rows)) return json({ error: 'Missing data' }, 400)
    // Convert string[][] from the page into named-object rows using the mapping.
    const idxToField: Record<number, string> = {}
    for (const [field, idx] of Object.entries(mapping)) {
      const n = Number(idx)
      if (!isNaN(n)) idxToField[n] = field
    }
    const rows = (data.rows as string[][]).map((r) => {
      const obj: Record<string, unknown> = {}
      for (let c = 0; c < r.length; c++) obj[idxToField[c] || `col_${c}`] = r[c]
      return obj
    })

    const profileId = release?.profileId ?? (await writeProfileIdFromHeaders(headers))
    const db = await getDB()
    const categories = await db.getAllFromIndex('categories', 'by_profile', profileId)
    const existingPeople = (await db.getAllFromIndex(
      PEOPLE_STORE,
      'by_profile',
      profileId
    )) as Array<{ id: number; name: string; name_key: string }>
    const existingAccounts = (await db.getAllFromIndex(
      'accounts',
      'by_profile',
      profileId
    )) as Record<string, unknown>[]
    const existingTxns = (await db.getAllFromIndex(
      'transactions',
      'by_profile',
      profileId
    )) as Record<string, unknown>[]
    // Active and deleted alike, as on the Worker: a row whose transaction was deleted stays out,
    // and a retry under the same importId finds the first attempt's rows through their sources.
    const existingSources = (await db.getAllFromIndex(
      SOURCES_STORE,
      'by_profile',
      profileId
    )) as Record<string, unknown>[]
    // Every review item and decision: a decided pair is never linked again (shared/transferLinks.ts).
    const existingReviews = (await db.getAllFromIndex(
      REVIEWS_STORE,
      'by_profile',
      profileId
    )) as Record<string, unknown>[]
    // Import anyway plans its rows without their own held sources, and holds none of them again;
    // any other import holds a row dated inside a checked period (L4a, shared/checkedPeriod.ts),
    // while the check still has the rows it agreed with: after Delete all transactions or an
    // undone import, the same rows come back without waiting. As on the Worker.
    const released = new Set(release?.sourceIds ?? [])
    const catalogSources = release
      ? existingSources.filter((row) => !released.has(row.id as number))
      : existingSources
    const checkRead = db.transaction([ANCHORS_STORE, 'accounts'])
    const checks = release
      ? null
      : withRowsNow(
          await checksForAccounts(
            {
              anchors: checkRead.objectStore(ANCHORS_STORE) as never,
              accounts: checkRead.objectStore('accounts'),
            },
            existingAccounts.map((a) => a.id as number)
          ),
          (existingTxns as unknown as StoredRow[]).flatMap(localEffects)
        )
    // The connection the rows came from, as the Import page names it.
    const source = importPageSourceOf(data.source)
    const importId =
      typeof data.importId === 'string'
        ? data.importId
        : typeof data.import_id === 'string'
          ? data.import_id
          : null
    // The profile's rule set gives the account types and handling the request leaves out, as on
    // the Worker (executeImport), so a sheet comes in the same in both runtimes.
    const ruleSpec = await localBankImportRules(profileId)
    const effectiveRules = resolveEffectiveRules(ruleSpec)
    const fromRules = importOptionsWithRules(ruleSpec, {
      accountTypes,
      handling: data.handling,
    })

    // The words and payees it remembers file rows before the history does (shared/filing).
    const remembered = await rememberedRows(profileId)
    const plan = planImport(
      rows as ImportRowFields[],
      {
        accounts: existingAccounts
          .filter((a) => typeof a.id === 'number')
          .map((a) => ({ id: a.id as number, name: toStr(a.name), bank_name: a.bank_name })),
        categories: categories.map((c) => ({
          id: c.id as number,
          name: toStr(c.name),
          type: typeof c.type === 'string' ? c.type : null,
          exclude_from_totals: c.exclude_from_totals,
          holds_loans: c.holds_loans,
        })),
        people: existingPeople,
        transactions: existingTxns.map((t) => ({
          id: typeof t.id === 'number' ? t.id : null,
          date: t.date,
          description: t.description,
          amount: t.amount,
          type: t.type,
          currency: t.currency,
          account_id: typeof t.account_id === 'number' ? t.account_id : null,
          imported: typeof t.import_id === 'string' && t.import_id !== '',
          means_of_payment: t.means_of_payment,
          transfer_account_id:
            typeof t.transfer_account_id === 'number' ? t.transfer_account_id : null,
          category_id: typeof t.category_id === 'number' ? t.category_id : null,
          filed_by: t.filed_by,
          filed_category_id: t.filed_category_id,
          filed_at: t.filed_at,
          beneficiary: t.beneficiary,
          payor: t.payor,
          notes: t.notes,
          transfer_date: t.transfer_date,
          transfer_group_id: t.transfer_group_id,
          amount_local: t.amount_local,
          person_id: typeof t.person_id === 'number' ? t.person_id : null,
          loan_role: typeof t.loan_role === 'string' ? t.loan_role : null,
        })),
        sources: catalogSources
          .filter((row) => typeof row.id === 'number')
          .map((row): ExistingImportSource => ({
            ...row,
            id: row.id as number,
            transaction_id: typeof row.transaction_id === 'number' ? row.transaction_id : null,
            kind: row.kind,
            source_ref: row.source_ref,
            external_id: row.external_id,
            posted_date: row.posted_date,
            raw_amount: row.raw_amount,
            raw_currency: row.raw_currency,
            raw_description: row.raw_description,
            raw_account: row.raw_account,
            state: row.state,
            status: row.status,
          })),
        reviews: existingReviews as unknown as ExistingTransferReview[],
        // The words and payees it remembers file rows before the history does (shared/filing).
        remembered,
      },
      {
        checks,
        categoryTypes,
        // The names whose type the person picked by hand: their choice, as the rule set's roles.
        pickedCategoryTypes: data.pickedCategoryTypes,
        accountTypes: fromRules.accountTypes,
        accountBalances,
        accountBalanceDates,
        // Category-creation gating (audit B5): present, even empty, makes only approved names.
        approvedCategories: data.approvedCategories ?? data.createCategories,
        today: isoToday(),
        defaultCurrency,
        preview: dryRun,
        noMeansOfPayment: 'book-into-account',
        defaultAccountId: data.account_id ? Number(data.account_id) : null,
        handling: fromRules.handling,
        ruleRoles: fromRules.ruleRoles,
        source,
        rawRows: data.rows as unknown[],
        sourceRows: Array.isArray(data.sourceRows) ? (data.sourceRows as unknown[]) : null,
        occurrences: Array.isArray(data.occurrences) ? (data.occurrences as unknown[]) : null,
        statementAccounts: Array.isArray(data.statementAccounts)
          ? (data.statementAccounts as unknown[])
          : null,
        statementBanks: Array.isArray(data.statementBanks)
          ? (data.statementBanks as unknown[])
          : null,
        statementFiles: Array.isArray(data.statementFiles)
          ? (data.statementFiles as unknown[])
          : null,
        categoryGuesses: Array.isArray(data.categoryGuesses)
          ? (data.categoryGuesses as unknown[])
          : null,
        categoryChoices: Array.isArray(data.categoryChoices)
          ? (data.categoryChoices as unknown[])
          : null,
        teach: data.remember,
        categoryRules: effectiveRules.categoryRules,
        transferRules: effectiveRules.transferRules,
        subAccountPhrases: fromRules.subAccountPhrases,
        // Which look-alikes join the payment they look like (shared/joinedLines.ts).
        joins: data.joins,
        // Which rows changed in the sheet change the transaction they became
        // (shared/editedRows.ts).
        edits: data.edits,
      }
    )
    const warnings: Array<ImportRowWarning | ImportNote> = [...plan.rowWarnings]
    // What the review taught, once the rows are in (handlers/teach.ts).
    let teachOutcome: Awaited<ReturnType<typeof teachAfterImport>> = {}
    const [refused] = plan.accountErrors
    if (refused) {
      return json(
        {
          error:
            refused.kind === 'type'
              ? importedAccountTypeError(refused.name)
              : IMPORT_PLAN.balanceOf({ name: refused.name }),
          validation_errors: [{ field: refused.field, reason: refused.reason }],
          skipped_items: plan.skipped,
          warnings,
        },
        422
      )
    }

    // Rows that wait at a balance check (L4a): what the person reads about them, by check.
    const accountNameOf = (id: number | null): string | null => {
      if (id === null) return null
      const found = existingAccounts.find((a) => a.id === id)
      return found ? toStr(found.name) : null
    }
    // Import anyway changes a checked period only once the person says so (the soft lock), before
    // anything is written; a dry run says what it would change. As on the Worker.
    let releaseChanges: Record<string, unknown> = {}
    let checkMoves: AnchorMove[] = []
    if (release?.check === 'move') {
      // The checks move with the rows, as on the Worker: no difference changes, so nothing asks.
      const storedRows = new Map(
        existingTxns
          .filter((t) => typeof t.id === 'number')
          .map((t) => [t.id as number, t as unknown as LedgerRow])
      )
      const { before, after } = planEffects(plan, storedRows)
      const read = db.transaction([ANCHORS_STORE, 'accounts'])
      const ledgers = await checksForAccounts(
        {
          anchors: read.objectStore(ANCHORS_STORE) as never,
          accounts: read.objectStore('accounts'),
        },
        [...before, ...after].map((effect) => effect.accountId)
      )
      const moved = planCheckMove(ledgers, before, after)
      if (!moved.ok) return json({ error: moved.error, code: moved.code }, 409)
      checkMoves = moved.moves
      releaseChanges = { check_changes: [], check_asks: [], check_moves: moved.moves }
    } else if (release) {
      const storedRows = new Map(
        existingTxns
          .filter((t) => typeof t.id === 'number')
          .map((t) => [t.id as number, t as unknown as LedgerRow])
      )
      const { before, after } = planEffects(plan, storedRows)
      const read = db.transaction([ANCHORS_STORE, 'accounts'])
      const ledgers = await checksForAccounts(
        {
          anchors: read.objectStore(ANCHORS_STORE) as never,
          accounts: read.objectStore('accounts'),
        },
        [...before, ...after].map((effect) => effect.accountId)
      )
      const refusal = checkChangeRefusal(ledgers, before, after, false)
      if (refusal && !dryRun && !release.confirm) return json(refusal, 409)
      releaseChanges = {
        check_changes: refusal?.changes ?? [],
        check_asks: refusal ? changesToAskAbout(ledgers, refusal.changes) : [],
      }
    }

    // Trim as well as lowercase: the row side trims its values, so an account stored as
    // "Card " must key on the trimmed form or a transfer loses its destination leg.
    const accountIdByKey = new Map<string, number>()
    for (const a of existingAccounts) {
      const key = toStr(a.name).toLowerCase().trim()
      if (key && typeof a.id === 'number' && !accountIdByKey.has(key)) {
        accountIdByKey.set(key, a.id)
      }
    }

    // A starting balance and date given for an account that already exists, read by name without
    // case, as the Worker reads them (startingBalancesGiven): an unused account takes them, one in
    // use keeps its own and the import says so (existingAccountStart). A balance that does not read
    // as a number leaves the account alone, as it always did.
    const startingBalanceUpdates: Array<{
      record: Record<string, unknown>
      amount: number
      date: string
    }> = []
    for (const [key, given] of startingBalancesGiven(accountBalances, accountBalanceDates)) {
      const id = accountIdByKey.get(key)
      if (id === undefined) continue
      if (rows.length > 0 && !plan.namesInRows.has(key)) continue
      const amount = given.balance === '' ? null : parseImportNumber(given.balance)
      if (given.balance !== '' && amount === null) continue
      if (amount === null && given.date === '') continue
      const record = existingAccounts.find((a) => a.id === id)
      if (!record) continue
      const start = existingAccountStart(
        {
          startingBalance:
            typeof record.starting_balance === 'number' ? record.starting_balance : 0,
          hasTransactions: existingTxns.some(
            (t) => t.account_id === id || t.transfer_account_id === id
          ),
        },
        { balance: amount, date: given.date },
        plan.startDates.get(key) ?? localToday()
      )
      if (start === 'keep' && amount !== null) {
        warnings.push({ reason: startingBalanceKeptNote(given.name, amount) })
      } else if (start !== null && start !== 'keep') {
        startingBalanceUpdates.push({ record, amount: start.balance, date: start.date })
      }
    }
    // Values set to Account that rows with a Means of Payment use as their category: one note each.
    warnings.push(...plan.notes)

    // Names of the records this import actually created, for the import session log.
    const newlyCreatedAccounts: string[] = []
    const newlyCreatedCategories: string[] = []
    const newlyCreatedPeople: string[] = []
    const imported: number[] = []
    const heldSourceIds: number[] = []
    if (!dryRun) {
      for (const { record, amount, date } of startingBalanceUpdates) {
        // These accounts have no rows yet (shared/importRowChecks.ts), so an opening anchor one
        // holds was made from the old starting balance and says nothing more: it goes, and the
        // account counts from its new starting balance, as on the Worker (executeImport).
        const startTx = db.transaction(['accounts', ANCHORS_STORE], 'readwrite')
        const anchorStore = startTx.objectStore(ANCHORS_STORE)
        for (const anchor of await anchorsOfAccount(anchorStore, record.id as number)) {
          if (anchor.source === 'migrated') await anchorStore.delete(anchor.id)
        }
        const next = { ...record, starting_balance: amount, starting_date: date }
        const left = await anchorsOfAccount(anchorStore, record.id as number)
        await startTx
          .objectStore('accounts')
          .put({ ...next, balance: localComputedBalance(next as never, left, []) })
        await startTx.done
      }
      for (const account of plan.accounts) {
        const id = await db.add('accounts', {
          name: account.name,
          type: account.type,
          balance: account.balance,
          starting_balance: account.balance,
          starting_date: account.balanceDate,
          currency: defaultCurrency,
          // The drift check starts off for a brokerage account (decision 11), as on the Worker.
          drift_tolerance: null,
          drift_check: defaultDriftCheck(account.type),
          profile_id: profileId,
          created_at: new Date().toISOString(),
        })
        accountIdByKey.set(account.key, id as number)
        newlyCreatedAccounts.push(account.name)
      }
      const madeCategoryIds = new Map<string, number>()
      for (const category of plan.categories) {
        // Preserve the sheet's casing, with a capital first letter.
        const storedName = category.name.charAt(0).toUpperCase() + category.name.slice(1)
        const color =
          CATEGORY_PALETTE[
            (categories.length + newlyCreatedCategories.length) % CATEGORY_PALETTE.length
          ]
        const id = await db.add('categories', {
          name: storedName,
          type: category.type,
          color,
          icon: 'tag',
          tax_deductible: false,
          // An expense category takes the kind its name suggests, as on the Worker: "Restaurant"
          // is eating out (shared/guidance/kinds.ts).
          kind: category.type === 'expense' ? kindForName(storedName) : null,
          essential: null,
          // A value set to Excluded from totals or Loan, and the held sub-account rows' category,
          // are made with "Exclude from totals & charts" on, as on the Worker.
          exclude_from_totals: category.excludeFromTotals || category.holdsLoans,
          holds_loans: category.holdsLoans,
          profile_id: profileId,
        })
        madeCategoryIds.set(category.key, id as number)
        newlyCreatedCategories.push(storedName)
      }

      const madePersonIds = new Map<string, number>()
      if (plan.people.length > 0) {
        const nowIso = new Date().toISOString()
        const currentPeople = (await db.getAllFromIndex(
          PEOPLE_STORE,
          'by_profile',
          profileId
        )) as Array<{ id: number; name_key: string }>
        for (const p of currentPeople) madePersonIds.set(p.name_key, p.id)
        for (const plannedPerson of plan.people) {
          if (madePersonIds.has(plannedPerson.key)) continue
          const id = Number(
            await db.add(PEOPLE_STORE, {
              profile_id: profileId,
              name: plannedPerson.name,
              name_key: plannedPerson.key,
              note: '',
              linked_profile_id: null,
              created_at: nowIso,
              updated_at: nowIso,
            } as never)
          )
          madePersonIds.set(plannedPerson.key, id)
          newlyCreatedPeople.push(plannedPerson.name)
        }
      }

      const accountIdOf = (ref: AccountRef | null): number | null =>
        ref === null ? null : 'id' in ref ? ref.id : (accountIdByKey.get(ref.planned) ?? null)
      const personIdOf = (ref: PersonRef | null): number | null =>
        ref === null ? null : 'id' in ref ? ref.id : (madePersonIds.get(ref.make) ?? null)
      const categoryIdOf = (ref: CategoryRef | null): number | null =>
        ref === null ? null : 'id' in ref ? ref.id : (madeCategoryIds.get(ref.make) ?? null)
      // Every row this import files has one time, so its filings can be found together.
      const filedAt = new Date().toISOString()
      const markedAt = (filed: PlannedFiled | null) =>
        filed ? { filed: { by: filed.by, at: filed.at ?? filedAt } } : {}
      const toInsert = plan.rows.map((r) => ({
        profile_id: profileId,
        type: r.type,
        description: r.description,
        date: r.date,
        amount: r.amount,
        amount_local: r.amountLocal,
        currency: r.currency,
        exchange_rate: r.exchangeRate,
        category_id: categoryIdOf(r.category),
        ...filedColumns(r.filedBy && { by: r.filedBy, at: filedAt }, categoryIdOf(r.category)),
        person_id: personIdOf(r.person),
        loan_role: r.loanRole,
        notes: r.notes,
        beneficiary: r.beneficiary,
        payor: r.payor,
        // Kept, as the Worker keeps it, so a later import can find this row by the cell it came
        // from when it reads the row differently (shared/importPlan.ts).
        means_of_payment: r.meansOfPayment,
        account_id: accountIdOf(r.account),
        transfer_account_id: accountIdOf(r.transferAccount) || undefined,
        // Stamp the batch id so a whole import can be undone later (delete-recent-import).
        import_id: importId,
        // The day the money reached the transfer account, for a row linked with another one.
        transfer_date: r.transferDate,
        transfer_reconciled: 0,
        transfer_reconciled_at: null,
        created_at: new Date().toISOString(),
      }))

      const now = new Date().toISOString()
      // The source a planned row was read from, naming the transaction it became, as the Worker
      // writes it beside the row (executeImport).
      const sourceOf = (
        row: PlannedRow,
        transactionId: number
      ): Omit<TransactionSourceRecord, 'id'> => ({
        profile_id: profileId,
        transaction_id: transactionId,
        side: row.source.side,
        kind: source.kind,
        source_ref: source.ref,
        external_id: row.source.externalId,
        posted_date: row.source.postedDate,
        raw_amount: row.source.rawAmount,
        raw_currency: row.source.rawCurrency,
        raw_description: row.source.rawDescription,
        raw_account: row.source.rawAccount,
        raw_counterparty: row.source.rawCounterparty,
        raw_type: row.source.rawType,
        raw_category: row.source.rawCategory,
        raw_row: row.source.rawRow,
        raw_fingerprint: row.source.rawFingerprint,
        occurrence: row.source.occurrence,
        state: row.source.state,
        status: 'active',
        import_id: importId,
        row_number: row.source.rowNumber,
        created_at: now,
        updated_at: now,
      })

      if (
        toInsert.length > 0 ||
        plan.sourceUpdates.length > 0 ||
        plan.links.length > 0 ||
        plan.joins.length > 0 ||
        plan.edits.length > 0 ||
        plan.reviews.length > 0 ||
        plan.checkedPeriod.length > 0 ||
        released.size > 0
      ) {
        // Insert every row with its source, update the sources (and transactions) of pending rows
        // that booked, and apply all account-balance adjustments inside ONE atomic IndexedDB
        // transaction. Balances are applied per delta in order against a lazily seeded in-memory
        // cache, and each touched account is written back exactly once.
        const tx = db.transaction(
          ['transactions', 'accounts', SOURCES_STORE, REVIEWS_STORE, ANCHORS_STORE],
          'readwrite'
        )
        const txStore = tx.objectStore('transactions')
        const acctStore = tx.objectStore('accounts')
        const sourceStore = tx.objectStore(SOURCES_STORE)
        const reviewStore = tx.objectStore(REVIEWS_STORE)
        // A stored row this import links into is read again inside the write, as the Worker's
        // statements check it (shared/rowGuard.ts): when another device has changed or deleted
        // it since the plan read it, nothing of the import's rows is written.
        // Import anyway: the held sources of the rows it settles are read again inside the write,
        // as the Worker's batch guards on them. When another request ended their wait first,
        // nothing is written, so a row never comes in twice.
        if (release) {
          const settled = new Set([
            ...plan.rows.map((r) => r.index),
            ...plan.linked,
            ...plan.duplicates,
            ...plan.booked,
          ])
          for (const [index, sourceId] of release.sourceIds.entries()) {
            if (!settled.has(index)) continue
            const held = (await sourceStore.get(sourceId)) as Record<string, unknown> | undefined
            if (held?.profile_id !== profileId || held.status !== 'held') {
              tx.abort()
              await tx.done.catch(() => undefined)
              return json({ error: IMPORT_PLAN.notWaiting, code: NOT_WAITING }, 409)
            }
          }
        }
        const readById = new Map(existingTxns.map((t) => [t.id as number, t]))
        for (const link of plan.links) {
          if (!link.update || 'index' in link.kept) continue
          const read = readById.get(link.kept.transactionId) as
            (Record<string, unknown> & { id: number }) | undefined
          const again = (await txStore.get(link.kept.transactionId)) as
            (Record<string, unknown> & { id: number }) | undefined
          if (!read || !stillAsRead(rowAsRead(read), again)) {
            tx.abort()
            await tx.done.catch(() => undefined)
            return json({ error: ROW_GUARD_MESSAGES.changed }, 409)
          }
        }
        // So is a row a line joins (shared/joinedLines.ts): nothing of it changes, and the line
        // goes onto it only while it is as the plan read it. And one whose row changed in the
        // sheet, which takes the change (shared/editedRows.ts).
        for (const { transactionId } of [...plan.joins, ...plan.edits]) {
          const read = readById.get(transactionId) as
            (Record<string, unknown> & { id: number }) | undefined
          const again = (await txStore.get(transactionId)) as
            (Record<string, unknown> & { id: number }) | undefined
          if (!read || !stillAsRead(rowAsRead(read), again)) {
            tx.abort()
            await tx.done.catch(() => undefined)
            return json({ error: ROW_GUARD_MESSAGES.changed }, 409)
          }
        }
        // Each move with the day it counts on: a row dated on or before its account's latest
        // anchor moves that anchor's drift, not the balance (shared/balanceAnchors.ts).
        const deltas: Array<{ accountId: number; delta: number; date: string }> = []

        // A pending row that booked updates its source and its transaction together; a reverted
        // one updates its source and leaves the transaction to the person.
        for (const update of plan.sourceUpdates) {
          const stored = (await sourceStore.get(update.sourceId)) as
            Record<string, unknown> | undefined
          if (!stored || stored.profile_id !== profileId) continue
          await sourceStore.put({
            ...stored,
            state: update.state,
            posted_date: update.postedDate,
            raw_amount: update.rawAmount,
            raw_currency: update.rawCurrency,
            raw_description: update.rawDescription,
            raw_account: update.rawAccount,
            raw_counterparty: update.rawCounterparty,
            raw_row: update.rawRow,
            raw_fingerprint: update.rawFingerprint,
            occurrence: update.occurrence,
            external_id: stored.external_id ?? update.externalId,
            updated_at: now,
          })
          if (!update.transaction) continue
          const old = await txStore.get(update.transaction.id)
          if (!old || old.profile_id !== profileId) continue
          const next = {
            ...old,
            date: update.transaction.date,
            amount: update.transaction.amount,
            amount_local: update.transaction.amountLocal,
            exchange_rate: update.transaction.exchangeRate,
          }
          for (const adj of datedBalanceDeltas(old)) deltas.push({ ...adj, delta: -adj.delta })
          deltas.push(...datedBalanceDeltas(next))
          await txStore.put(next)
        }

        // A row changed in the sheet: its source takes the row's cells, and its transaction the
        // one thing that changed, as on the Worker.
        for (const edit of plan.edits) {
          const stored = (await sourceStore.get(edit.sourceId)) as
            Record<string, unknown> | undefined
          if (!stored || stored.profile_id !== profileId) continue
          await sourceStore.put({
            ...stored,
            posted_date: edit.source.postedDate,
            raw_amount: edit.source.rawAmount,
            raw_currency: edit.source.rawCurrency,
            raw_description: edit.source.rawDescription,
            raw_account: edit.source.rawAccount,
            raw_counterparty: edit.source.rawCounterparty,
            raw_type: edit.source.rawType,
            raw_category: edit.source.rawCategory,
            raw_row: edit.source.rawRow,
            raw_fingerprint: edit.source.rawFingerprint,
            occurrence: edit.source.occurrence,
            external_id: stored.external_id ?? edit.source.externalId,
            updated_at: now,
          })
          const old = edit.change ? await txStore.get(edit.transactionId) : undefined
          if (!edit.change || !old || old.profile_id !== profileId) continue
          const next = {
            ...old,
            ...Object.fromEntries(
              changedColumns(edit.change).map(({ column, value }) => [column, value])
            ),
            updated_at: now,
          }
          for (const adj of datedBalanceDeltas(old)) deltas.push({ ...adj, delta: -adj.delta })
          deltas.push(...datedBalanceDeltas(next))
          await txStore.put(next)
        }

        // The transaction and source each planned row became, by the row's index.
        const insertedByIndex = new Map<number, { transactionId: number; sourceId: number }>()
        for (const [index, record] of toInsert.entries()) {
          const id = (await txStore.add(record)) as number
          imported.push(id)
          const sourceId = (await sourceStore.add(sourceOf(plan.rows[index], id))) as number
          insertedByIndex.set(plan.rows[index].index, { transactionId: id, sourceId })
          deltas.push(...datedBalanceDeltas(record))
        }
        const idsOf = (ref: LinkRowRef) =>
          'index' in ref ? (insertedByIndex.get(ref.index) ?? null) : ref
        const detailOf = (
          detail: PlannedPairDetail,
          restore: StoredLinkRestore | null = null,
          second: PlannedLink['second'] | null = null
        ) =>
          writeReviewDetail({
            reasons: detail.reasons,
            gap: detail.gap,
            shape: detail.shape,
            bothMoves: detail.bothMoves,
            secondLeg: detail.secondLeg,
            secondStatement: detail.secondStatement,
            destinations: detail.destinations.map(accountIdOf),
            restore,
            ...(second
              ? {
                  second: {
                    category_id: second.categoryId,
                    category_name: second.categoryName,
                    ...markedAt(second.filed),
                  },
                }
              : {}),
          })
        // A review record, unless the pair has one: one per pair of sources, as the Worker's
        // unique (profile_id, pair_key) keeps it.
        const addReview = async (record: Record<string, unknown>) => {
          const key = [profileId, String(record.pair_key)]
          if (await reviewStore.index('by_pair').get(key)) return
          await reviewStore.add({ profile_id: profileId, created_at: now, ...record })
        }

        // A row linked into another one is not inserted: its source joins the kept transaction
        // with its own side, a stored kept row takes the linked values, and the link is recorded
        // with the kept row as it was, as on the Worker (executeImport).
        for (const link of plan.links) {
          const kept = idsOf(link.kept)
          if (!kept) continue
          if (link.update) {
            const old = await txStore.get(kept.transactionId)
            if (!old || old.profile_id !== profileId) continue
            // Each leg keeps its own cleared state: this import's row starts uncleared.
            const cleared = linkedClearedStates(keptLegOf(link.detail), ownClearedState(old), {
              reconciled: 0,
              reconciled_at: null,
            })
            const next = {
              ...old,
              type: 'transfer',
              account_id: accountIdOf(link.update.account),
              transfer_account_id: accountIdOf(link.update.transferAccount),
              category_id: null,
              ...NOT_FILED,
              person_id: null,
              loan_role: null,
              date: link.update.date,
              transfer_date: link.update.transferDate,
              description: link.update.description,
              notes: link.update.notes,
              ...cleared,
              updated_at: now,
            }
            for (const adj of datedBalanceDeltas(old)) deltas.push({ ...adj, delta: -adj.delta })
            deltas.push(...datedBalanceDeltas(next))
            await txStore.put(next)
            // A held sub-account row this one links into was waiting for it: its waiting item
            // closes, as on the Worker.
            const waiting = (await reviewStore
              .index('by_first')
              .getAll(kept.transactionId)) as Array<Record<string, unknown>>
            for (const item of waiting) {
              if (
                item.profile_id === profileId &&
                item.status === 'open' &&
                item.kind === 'waiting'
              ) {
                await reviewStore.delete(item.id as number)
              }
            }
          }
          const s = link.source
          const sourceId = (await sourceStore.add({
            profile_id: profileId,
            transaction_id: kept.transactionId,
            side: s.side,
            kind: source.kind,
            source_ref: source.ref,
            external_id: s.externalId,
            posted_date: s.postedDate,
            raw_amount: s.rawAmount,
            raw_currency: s.rawCurrency,
            raw_description: s.rawDescription,
            raw_account: s.rawAccount,
            raw_counterparty: s.rawCounterparty,
            raw_type: s.rawType,
            raw_category: s.rawCategory,
            raw_row: s.rawRow,
            raw_fingerprint: s.rawFingerprint,
            occurrence: s.occurrence,
            state: s.state,
            status: 'active',
            import_id: importId,
            row_number: s.rowNumber,
            created_at: now,
            updated_at: now,
          } satisfies Omit<TransactionSourceRecord, 'id'>)) as number
          const r = link.restore
          await addReview({
            kind: 'pair',
            status: 'linked',
            first_transaction_id: kept.transactionId,
            first_source_id: kept.sourceId,
            second_transaction_id: kept.transactionId,
            second_source_id: sourceId,
            pair_key: transferPairKey(kept.sourceId, sourceId),
            proposed_from_account_id: accountIdOf(link.proposal.from),
            proposed_to_account_id: accountIdOf(link.proposal.to),
            proposed_amount: link.proposal.amount,
            proposed_currency: link.proposal.currency,
            proposed_date: link.proposal.date,
            proposed_transfer_date: link.proposal.transferDate,
            proposed_description: link.proposal.description,
            reason: '',
            detail: detailOf(
              link.detail,
              {
                type: r.type,
                account_id: accountIdOf(r.account),
                transfer_account_id: accountIdOf(r.transferAccount),
                category_id: r.categoryId,
                category_name: r.categoryName,
                date: r.date,
                transfer_date: r.transferDate,
                description: r.description,
                notes: r.notes,
                note_line: r.noteLine,
                ...markedAt(r.filed),
              },
              link.second
            ),
            decided_at: now,
          })
        }

        // A row that joins a transaction the person added: its source names that row, and the
        // join is recorded with the category the row would have had, as on the Worker.
        for (const join of plan.joins) {
          const s = join.source
          const sourceId = (await sourceStore.add({
            profile_id: profileId,
            transaction_id: join.transactionId,
            side: s.side,
            kind: source.kind,
            source_ref: source.ref,
            external_id: s.externalId,
            posted_date: s.postedDate,
            raw_amount: s.rawAmount,
            raw_currency: s.rawCurrency,
            raw_description: s.rawDescription,
            raw_account: s.rawAccount,
            raw_counterparty: s.rawCounterparty,
            raw_type: s.rawType,
            raw_category: s.rawCategory,
            raw_row: s.rawRow,
            raw_fingerprint: s.rawFingerprint,
            occurrence: s.occurrence,
            state: s.state,
            status: 'active',
            import_id: importId,
            row_number: s.rowNumber,
            created_at: now,
            updated_at: now,
          } satisfies Omit<TransactionSourceRecord, 'id'>)) as number
          await addReview({
            ...joinRecordFields(join, join.second.categoryId, filedAt),
            second_source_id: sourceId,
            pair_key: joinPairKey(sourceId),
            decided_at: now,
          })
          // A row whose category said nothing takes the line's, with its mark, as on the Worker.
          if (join.fill) {
            const old = await txStore.get(join.transactionId)
            if (old && old.profile_id === profileId) {
              await txStore.put({
                ...old,
                category_id: join.fill.categoryId,
                ...filedColumns(filledMark(join, filedAt), join.fill.categoryId),
                updated_at: now,
              })
            }
          }
        }

        // The pairs that wait for a person: both rows imported as they are. A waiting item has
        // one row: a held sub-account row with no move to pair with yet.
        for (const review of plan.reviews) {
          const first = idsOf(review.first)
          if (!first) continue
          if (review.second === null) {
            await addReview({
              kind: 'waiting',
              status: 'open',
              first_transaction_id: first.transactionId,
              first_source_id: first.sourceId,
              second_transaction_id: null,
              second_source_id: null,
              pair_key: waitingPairKey(first.sourceId),
              proposed_from_account_id: accountIdOf(review.proposal.from),
              proposed_to_account_id: accountIdOf(review.proposal.to),
              proposed_amount: review.proposal.amount,
              proposed_currency: review.proposal.currency,
              proposed_date: review.proposal.date,
              proposed_transfer_date: review.proposal.transferDate,
              proposed_description: review.proposal.description,
              reason: review.reason,
              detail: detailOf(review.detail),
              decided_at: null,
            })
            continue
          }
          const second = idsOf(review.second)
          if (!second) continue
          await addReview({
            kind: review.kind,
            status: 'open',
            first_transaction_id: first.transactionId,
            first_source_id: first.sourceId,
            second_transaction_id: second.transactionId,
            second_source_id: second.sourceId,
            pair_key: transferPairKey(first.sourceId, second.sourceId),
            proposed_from_account_id: accountIdOf(review.proposal.from),
            proposed_to_account_id: accountIdOf(review.proposal.to),
            proposed_amount: review.proposal.amount,
            proposed_currency: review.proposal.currency,
            proposed_date: review.proposal.date,
            proposed_transfer_date: review.proposal.transferDate,
            proposed_description: review.proposal.description,
            reason: review.reason,
            detail: detailOf(review.detail),
            decided_at: null,
          })
        }

        // Rows dated inside a checked period wait at the check (L4a), as on the Worker: each keeps
        // its source as held, with no transaction, and a checked_period item names it.
        const readingInput = {
          categoryTypes,
          pickedCategoryTypes: data.pickedCategoryTypes,
          accountTypes,
          approvedCategories: data.approvedCategories ?? data.createCategories,
          handling: plan.handling,
          defaultCurrency,
          statement: Boolean(source.statement),
          statementAccounts: Array.isArray(data.statementAccounts)
            ? (data.statementAccounts as unknown[])
            : null,
          statementBanks: Array.isArray(data.statementBanks)
            ? (data.statementBanks as unknown[])
            : null,
          categoryGuesses: Array.isArray(data.categoryGuesses)
            ? (data.categoryGuesses as unknown[])
            : null,
          defaultAccountId: data.account_id ? Number(data.account_id) : null,
        }
        for (const held of plan.checkedPeriod) {
          const sourceId = (await sourceStore.add({
            profile_id: profileId,
            transaction_id: null,
            side: held.source.side,
            kind: source.kind,
            source_ref: source.ref,
            external_id: held.source.externalId,
            posted_date: held.source.postedDate,
            raw_amount: held.source.rawAmount,
            raw_currency: held.source.rawCurrency,
            raw_description: held.source.rawDescription,
            raw_account: held.source.rawAccount,
            raw_counterparty: held.source.rawCounterparty,
            raw_type: held.source.rawType,
            raw_category: held.source.rawCategory,
            raw_row: held.source.rawRow,
            raw_fingerprint: held.source.rawFingerprint,
            occurrence: held.source.occurrence,
            state: held.source.state,
            status: 'held',
            import_id: importId,
            row_number: held.source.rowNumber,
            created_at: now,
            updated_at: now,
          })) as number
          heldSourceIds.push(sourceId)
          await addReview({
            ...checkedPeriodItemFields(held, readingOf(held, readingInput), accountNameOf),
            first_transaction_id: null,
            first_source_id: sourceId,
            second_transaction_id: null,
            second_source_id: null,
            pair_key: checkedPeriodPairKey(sourceId),
            decided_at: null,
          })
        }
        // Import anyway: the rows now in end their wait. Their held sources and items go; a row
        // the plan could not take keeps waiting.
        if (release) {
          // A row that booked a pending one is in too: its values are.
          const settled = new Set([
            ...plan.rows.map((r) => r.index),
            ...plan.linked,
            ...plan.duplicates,
            ...plan.booked,
          ])
          for (const [index, sourceId] of release.sourceIds.entries()) {
            if (!settled.has(index)) continue
            const heldSource = (await sourceStore.get(sourceId)) as
              Record<string, unknown> | undefined
            if (heldSource?.profile_id !== profileId || heldSource.status !== 'held') continue
            await sourceStore.delete(sourceId)
            const item = (await reviewStore
              .index('by_pair')
              .get([profileId, checkedPeriodPairKey(sourceId)])) as { id: number } | undefined
            if (item) await reviewStore.delete(item.id)
          }
        }

        const balances = new Map<number, number>()
        const missing = new Set<number>()
        // The checks move with the rows (`check: 'move'`): each anchor by its move, and an account
        // whose latest anchor moved by that move too, as its balance counts from it.
        if (checkMoves.length > 0) {
          const anchorStore = tx.objectStore(ANCHORS_STORE)
          const latestOf = await latestAnchorDays(
            anchorStore,
            checkMoves.map((move) => move.account_id)
          )
          for (const move of checkMoves) {
            const anchor = (await anchorStore.get(move.anchor_id)) as
              (Record<string, unknown> & { id: number }) | undefined
            if (!anchor || anchor.source !== 'you') continue
            const to = Math.round((Number(anchor.balance) + move.change) * 100) / 100
            await anchorStore.put(movedAnchor(anchor as never, { ...move, to }, now))
            if (latestOf.get(move.account_id) === move.as_of_date) {
              const acct = await acctStore.get(move.account_id)
              if (acct) balances.set(move.account_id, (acct.balance as number) + move.change)
            }
          }
        }
        const latest = await latestAnchorDays(
          tx.objectStore(ANCHORS_STORE),
          deltas.map((d) => d.accountId)
        )
        for (const adj of countingDeltas(deltas, latest)) {
          if (missing.has(adj.accountId)) continue
          let bal = balances.get(adj.accountId)
          if (bal === undefined) {
            const acct = await acctStore.get(adj.accountId)
            if (!acct) {
              // Account not found: skip the adjustment, as _adjustAccountBalance does.
              missing.add(adj.accountId)
              continue
            }
            bal = (acct.balance as number) ?? 0
          }
          balances.set(adj.accountId, bal + adj.delta)
        }

        for (const [accountId, balance] of balances) {
          const acct = await acctStore.get(accountId)
          if (acct) {
            acct.balance = balance
            await acctStore.put(acct)
          }
        }

        await tx.done
        // A row whose category the person or their sheet gave, and that a remembered word would
        // have put elsewhere, stops that word, as on the Worker. The app's own filings say nothing.
        const categoryNames = new Map(categories.map((c) => [c.id as number, toStr(c.name)]))
        await recordStopsSoftly(
          profileId,
          plan.rows.map((r) => {
            if (r.filedBy !== null || r.category === null) return null
            const name = 'id' in r.category ? categoryNames.get(r.category.id) : r.category.make
            return name === undefined ? null : chosenRow(r, { id: categoryIdOf(r.category), name })
          }),
          remembered
        )
        // What the review taught, after the rows and their stops, as on the Worker: a word taught
        // here is never stopped by this import, and the import stands if the write fails.
        teachOutcome = await teachAfterImport(profileId, teachBody(plan.teaching, categoryIdOf))
      }
    }

    const newAccounts = plan.accounts.map((a) => a.name)
    // The rows that wait at a balance check, by check: the items written, or what a dry run says
    // will wait.
    let waitingAtChecks = previewWaitingList(plan.checkedPeriod, accountNameOf)
    if (!dryRun) {
      const items: TransferReviewRow[] = []
      for (const sourceId of heldSourceIds) {
        const item = (await db.getFromIndex(REVIEWS_STORE, 'by_pair', [
          profileId,
          checkedPeriodPairKey(sourceId),
        ])) as TransferReviewRow | undefined
        if (item) items.push(item)
      }
      waitingAtChecks = checkedPeriodList(
        items,
        accountNameOf,
        items.length > 0 ? await waitingLedger(profileId, items) : null
      )
    }
    return json({
      ...teachOutcome,
      imported: dryRun ? plan.rows.length : imported.length,
      waiting_at_checks: waitingAtChecks,
      already_waiting: plan.alreadyWaiting.length,
      imported_indices: plan.rows.map((r) => r.index),
      ...releaseChanges,
      skipped: plan.skipped.length,
      dry_run: dryRun,
      imported_ids: dryRun ? [] : imported,
      skipped_items: plan.skipped,
      warnings,
      issues: plan.issues,
      // Rows that match a transaction already stored (audit A2).
      duplicates: plan.duplicates.length,
      duplicate_indices: plan.duplicates,
      // Rows that booked a pending transaction, and transactions a reverted row names for the
      // person to remove (shared/importPlan.ts). Neither adds a row.
      booked: plan.booked.length,
      booked_indices: plan.booked,
      reverted_transactions: plan.reverted.map((r) => ({
        index: r.index,
        transaction_id: r.transactionId,
      })),
      // Moves recorded twice: the rows linked into one transfer (not inserted), and the pairs
      // that wait in the transfers to check.
      linked: plan.links.length,
      linked_indices: plan.linked,
      // Pairs only, as on the Worker: a held sub-account row waiting alone has its own finding.
      to_check: plan.reviews.filter((review) => review.kind !== 'waiting').length,
      // The rows that joined a payment the person added, and every look-alike pair.
      ...joinOutcome(plan),
      // The rows changed in the sheet since an import brought them in (shared/editedRows.ts).
      ...editOutcome(plan),
      // The handling the rows were read with: the request's, the rule set's, then the defaults.
      handling: plan.handling,
      // Every category the import would make, approved or not (audit B5).
      new_categories: plan.newCategories,
      // The accounts the import creates: the same list the preview shows.
      new_accounts: newAccounts,
      new_people: plan.people.map((p) => p.name),
      unnamed_loan_rows: plan.unnamedLoanRows,
      // The rows that come in without a category, and for a preview what the app files the others
      // under and offers for these (shared/filing/planFiling.ts).
      without_category: plan.withoutCategory,
      ...(dryRun ? { filing: plan.filing } : {}),
      accounts_created: newlyCreatedAccounts.length,
      categories_created: newlyCreatedCategories.length,
      people_created: newlyCreatedPeople.length,
      created_accounts: newlyCreatedAccounts,
      created_categories: newlyCreatedCategories,
      created_people: newlyCreatedPeople,
    })
  } catch (err) {
    // The router answers it as the Worker does (403).
    if (err instanceof ProfileGoneError) throw err
    return json({ error: (err as Error).message }, 500)
  }
}

export const CATEGORY_PALETTE = [
  '#EF4444',
  '#F97316',
  '#EAB308',
  '#22C55E',
  '#14B8A6',
  '#06B6D4',
  '#3B82F6',
  '#6366F1',
  '#8B5CF6',
  '#A855F7',
  '#EC4899',
  '#F43F5E',
  '#D946EF',
  '#84CC16',
  '#10B981',
  '#0EA5E9',
  '#2563EB',
  '#7C3AED',
  '#C026D3',
  '#E11D48',
]
