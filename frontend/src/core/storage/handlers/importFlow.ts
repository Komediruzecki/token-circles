/**
 * Import handlers — IndexedDB-backed implementations
 */
import { importedAccountTypeError } from '../../../../../shared/accountSchema'
import { importOptionsWithRules } from '../../../../../shared/bankImport/rulesSpec'
import { kindForName } from '../../../../../shared/guidance/kinds'
import { parseImportCsv } from '../../../../../shared/importCsv'
import { readImportDate } from '../../../../../shared/importDate'
import { planImport } from '../../../../../shared/importPlan'
import {
  existingAccountStartingBalance,
  startingBalanceKeptNote,
} from '../../../../../shared/importRowChecks'
import { checkSheetFetch, SHEET_UNREADABLE } from '../../../../../shared/importSourceSchema'
import { IMPORT_UPLOAD_MESSAGES, uploadRefusal } from '../../../../../shared/importUpload'
import { refusalOf } from '../../../../../shared/refusal'
import { importPageSourceOf } from '../../../../../shared/transactionSources'
import { localToday } from '../../../utils/period'
import { getLocalCurrency } from '../../api'
import { normalizeCurrencyCode } from '../../currencies'
import { parseImportNumber } from '../../importNumber'
import { BaseCurrencyConflictError, ensureBaseCurrency } from '../baseCurrency'
import { computeBalanceDeltas, getDB, SOURCES_STORE } from '../idb'
import { adapter, json, refuse } from './helpers'
import { localBankImportRules } from './importRules'
import { readUploadWithin, uploadReader } from './uploadRead'
import type {
  AccountRef,
  ExistingImportSource,
  ImportRowFields,
  PlannedRow,
} from '../../../../../shared/importPlan'
import type { ImportNote, ImportRowWarning } from '../../../../../shared/importRowChecks'
import type { TransactionSourceRecord } from '../../../../../shared/transactionSources'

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
      throw new Error('HTML response — likely CORS or auth wall')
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

  // CORS-proxy fallback: routes the user's sheet through the third-party corsproxy.io, which
  // then sees the sheet URL and contents. Kept as a LAST resort and created lazily so it never
  // fires when a direct-to-Google method works (audit S5). Google doesn't set CORS on the raw
  // /export endpoint, so this is the fallback for non-published sheets.
  const rawUrl = gid
    ? `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${gid}`
    : `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv`
  const proxyUrl = `https://corsproxy.io/?${encodeURIComponent(rawUrl)}`
  const proxyFallback = () =>
    tryStrategy(proxyUrl, (text) => {
      const { headers, rows } = parseCSV(text)
      const cleaned = cleanColumns(headers, rows)
      return json({
        headers: cleaned.headers,
        rows: cleaned.rows,
        sheetNames: [],
        selectedSheet: '',
      })
    })

  // Strategy 1: Published CSV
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
    const dataRows = (parsed.table.rows || []).map((r: Record<string, unknown>) =>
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
    const gvizCleaned = cleanColumns(rawCols, dataRows)
    return json({
      headers: gvizCleaned.headers,
      rows: gvizCleaned.rows,
      sheetNames: [],
      selectedSheet: '',
    })
  })

  // Strategy 3: CSV export (rarely works from browser, but try)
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

  // Direct-to-Google strategies (no third party) are tried first; the CORS proxy is only
  // used if they all fail (audit S5).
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
            // Direct method failed — try the next one.
          }
        }
        // All direct methods failed — fall back to the third-party CORS proxy as a last resort.
        return await proxyFallback()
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
        error: SHEET_UNREADABLE,
        serverlessMode: true,
      },
      422
    )
  } finally {
    clearTimeout(deadlineTimer)
  }
}

export async function importExecute(body: unknown): Promise<Response> {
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

    const profileId = await adapter.getCurrentProfileId()
    const db = await getDB()
    const categories = await db.getAllFromIndex('categories', 'by_profile', profileId)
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
    const fromRules = importOptionsWithRules(await localBankImportRules(profileId), {
      accountTypes,
      handling: data.handling,
    })

    const plan = planImport(
      rows as ImportRowFields[],
      {
        accounts: existingAccounts
          .filter((a) => typeof a.id === 'number')
          .map((a) => ({ id: a.id as number, name: toStr(a.name) })),
        categories: categories.map((c) => ({
          id: c.id as number,
          name: toStr(c.name),
          type: typeof c.type === 'string' ? c.type : null,
        })),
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
        })),
        sources: existingSources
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
      },
      {
        categoryTypes,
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
      }
    )
    const warnings: Array<ImportRowWarning | ImportNote> = [...plan.rowWarnings]
    const [refused] = plan.accountErrors
    if (refused) {
      return json(
        {
          error:
            refused.kind === 'type'
              ? importedAccountTypeError(refused.name)
              : `Invalid or ambiguous starting balance for account "${refused.name}"`,
          validation_errors: [{ field: refused.field, reason: refused.reason }],
          skipped_items: plan.skipped,
          warnings,
        },
        422
      )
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

    // A starting balance given for an account that already exists: an unused one takes it, one in
    // use keeps its own and the import says so. Mirrors the Worker (existingAccountStartingBalance).
    // A value that does not read as a number is left alone, as it always was for existing accounts.
    const balanceDateOf = (name: string): string => {
      const lower = name.toLowerCase()
      for (const [k, v] of Object.entries(accountBalanceDates)) {
        if (k.trim().toLowerCase() === lower && v) return v
      }
      return localToday()
    }
    const startingBalanceUpdates: Array<{
      record: Record<string, unknown>
      amount: number
      date: string
    }> = []
    for (const [rawName, rawBalance] of Object.entries(accountBalances)) {
      const name = rawName.trim()
      const lower = name.toLowerCase()
      const id = accountIdByKey.get(lower)
      if (id === undefined || !toStr(rawBalance).trim()) continue
      if (rows.length > 0 && !plan.namesInRows.has(lower)) continue
      const amount = parseImportNumber(toStr(rawBalance).trim())
      if (amount === null) continue
      const record = existingAccounts.find((a) => a.id === id)
      if (!record) continue
      const outcome = existingAccountStartingBalance(
        {
          startingBalance:
            typeof record.starting_balance === 'number' ? record.starting_balance : 0,
          hasTransactions: existingTxns.some(
            (t) => t.account_id === id || t.transfer_account_id === id
          ),
        },
        amount
      )
      if (outcome === 'keep') warnings.push({ reason: startingBalanceKeptNote(name, amount) })
      if (outcome === 'apply') {
        startingBalanceUpdates.push({ record, amount, date: balanceDateOf(name) })
      }
    }
    // Values set to Account that rows with a Means of Payment use as their category: one note each.
    warnings.push(...plan.notes)

    // Names of the records this import actually created, for the import session log.
    const newlyCreatedAccounts: string[] = []
    const newlyCreatedCategories: string[] = []
    const imported: number[] = []
    if (!dryRun) {
      for (const { record, amount, date } of startingBalanceUpdates) {
        const before = typeof record.starting_balance === 'number' ? record.starting_balance : 0
        const balance = typeof record.balance === 'number' ? record.balance : 0
        // Balances here move by deltas, not a recompute: shift by what the starting balance moved.
        await db.put('accounts', {
          ...record,
          starting_balance: amount,
          starting_date: date,
          balance: balance + (amount - before),
        })
      }
      for (const account of plan.accounts) {
        const id = await db.add('accounts', {
          name: account.name,
          type: account.type,
          balance: account.balance,
          starting_balance: account.balance,
          starting_date: account.balanceDate,
          currency: defaultCurrency,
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
          profile_id: profileId,
        })
        madeCategoryIds.set(category.key, id as number)
        newlyCreatedCategories.push(storedName)
      }

      const accountIdOf = (ref: AccountRef | null): number | null =>
        ref === null ? null : 'id' in ref ? ref.id : (accountIdByKey.get(ref.planned) ?? null)
      const toInsert = plan.rows.map((r) => ({
        profile_id: profileId,
        type: r.type,
        description: r.description,
        date: r.date,
        amount: r.amount,
        amount_local: r.amountLocal,
        currency: r.currency,
        exchange_rate: r.exchangeRate,
        category_id:
          r.category === null
            ? null
            : 'id' in r.category
              ? r.category.id
              : (madeCategoryIds.get(r.category.make) ?? null),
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

      if (toInsert.length > 0 || plan.sourceUpdates.length > 0) {
        // Insert every row with its source, update the sources (and transactions) of pending rows
        // that booked, and apply all account-balance adjustments inside ONE atomic IndexedDB
        // transaction. Balances are applied per delta in order against a lazily seeded in-memory
        // cache, and each touched account is written back exactly once.
        const tx = db.transaction(['transactions', 'accounts', SOURCES_STORE], 'readwrite')
        const txStore = tx.objectStore('transactions')
        const acctStore = tx.objectStore('accounts')
        const sourceStore = tx.objectStore(SOURCES_STORE)
        const deltas: Array<{ accountId: number; delta: number }> = []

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
          for (const adj of computeBalanceDeltas(old)) {
            deltas.push({ accountId: adj.accountId, delta: -adj.delta })
          }
          deltas.push(...computeBalanceDeltas(next))
          await txStore.put(next)
        }

        for (const [index, record] of toInsert.entries()) {
          const id = (await txStore.add(record)) as number
          imported.push(id)
          await sourceStore.add(sourceOf(plan.rows[index], id))
          deltas.push(...computeBalanceDeltas(record))
        }

        const balances = new Map<number, number>()
        const missing = new Set<number>()
        for (const adj of deltas) {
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
      }
    }

    const newAccounts = plan.accounts.map((a) => a.name)
    return json({
      imported: dryRun ? plan.rows.length : imported.length,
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
      // Second records of a move another row records, left out by `handling.mirroredMoves`.
      mirrors_left_out: plan.mirrorsLeftOut,
      // The handling the rows were read with: the request's, the rule set's, then the defaults.
      handling: plan.handling,
      // Every category the import would make, approved or not (audit B5).
      new_categories: plan.newCategories,
      // The accounts the import creates: the same list the preview shows.
      new_accounts: newAccounts,
      accounts_created: newlyCreatedAccounts.length,
      categories_created: newlyCreatedCategories.length,
      created_accounts: newlyCreatedAccounts,
      created_categories: newlyCreatedCategories,
    })
  } catch (err) {
    return json({ error: (err as Error).message }, 500)
  }
}

const CATEGORY_PALETTE = [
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
