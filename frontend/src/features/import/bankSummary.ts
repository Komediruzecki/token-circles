/**
 * What a statement from a bank the app knows brings in, in setup's words (review M4).
 *
 * Setup reads such a file and offers one line and one button. The Import page read the same file
 * into "Map your data columns to the 12 required fields", category types and a row count, and the
 * day-2 mail sends people there. A statement whose every file is from a bank the app knows now
 * opens on this summary after its dry run: "N26 file recognised: 300 entries, 1 Nov 2025 to 31 Oct
 * 2026." and the import's button, with the columns behind Check the columns. The button and its
 * label are the Import page's one action (importAction.ts).
 *
 * The count is what the import adds: the rows the dry run of exactly the rows it sends says it
 * inserts, the count the import's button and the preview's New filter show since #829. Until that
 * count is in (or when it could not be had), the rows picked, less those here already. The dates
 * are those rows' first and last day.
 */
import { willWaitAtCheckLine } from '../../../../shared/checkedPeriod'
import { formatList, formatNumber } from '../../../../shared/i18n/format'
import { IMPORT_PLAN } from '../../../../shared/importPlan.messages'
import { bankLabel, dateRangeText } from '../../components/onboarding/FirstImport'
import { BANK_SUMMARY } from './bankSummary.messages'
import { namesItsAccounts } from './importFlow'
import type { BankFileRow, RowsThatWait } from './importFlow'

/**
 * Whether these statements open on the summary: each from a bank the app knows, none naming its
 * own accounts. A YNAB Register file does (its accounts and their types are set on the columns
 * step), and a file the app does not know goes to its columns.
 */
export function summarises(files: readonly BankFileRow[]): boolean {
  return files.length > 0 && files.every((f) => f.bankId !== null && !namesItsAccounts(f))
}

export interface BankSummaryInput {
  files: readonly BankFileRow[]
  /** The rows the bank transform made, as the flow holds them. */
  rows: readonly (readonly string[])[]
  /** The column holding each row's ISO date. */
  dateColumn: number | undefined
  /** The rows picked for the import. */
  selected: ReadonlySet<number>
  /** The rows the dry run found here already. */
  alreadyHere: readonly number[]
  /** The rows the dry run could not import as they are. */
  invalid: number
  /** The categories the import would create. */
  newCategories: readonly string[]
  /**
   * The rows the import inserts, from the dry run of the rows it sends (importFlow's
   * newRowIndices). Null while that count is on its way or could not be had.
   */
  newRows?: readonly number[] | null
  /** The rows that wait at a balance check, which the count leaves out. */
  rowsThatWait?: RowsThatWait | null
  /** The account that has most of a statement's rows, when it is not the one picked for it. */
  otherAccount?: { name: string; rows: number; files: readonly File[] } | null
  /**
   * The rows that look like a payment the person added (shared/joinedLines.ts): the words of each
   * payment a row joins, and how many more pairs are set to Two payments.
   */
  joins?: { joining: readonly string[]; asking: number } | null
}

export interface BankSummary {
  line: string
  /** Asks whether the statement belongs to the account that has its rows already. */
  otherAccount: string | null
  notes: string[]
  /** What the rows that look like a payment the person added do: join it, or may. */
  joins: string | null
}

/** How many entries, as a sentence writes it. */
const written = (n: number) => ({ n: formatNumber(n) })

/** Up to three names, then how many more. */
function someOf(names: readonly string[]): string {
  const shown = names.slice(0, 3)
  const more = names.length - shown.length
  return formatList(more > 0 ? [...shown, BANK_SUMMARY.more(more)] : shown)
}

function otherAccountText(input: BankSummaryInput): string | null {
  const found = input.otherAccount
  if (!found) return null
  const said = BANK_SUMMARY.inAnother(found.rows, { ...written(found.rows), account: found.name })
  const asked =
    input.files.length === 1 || found.files.length === 0
      ? BANK_SUMMARY.belongsThere
      : BANK_SUMMARY.belongThere(found.files.length, {
          files: formatList(found.files.map((file) => file.name)),
        })
  return `${said} ${asked}`
}

/** What waits at a balance check: said before the import, since its count leaves it out. */
function waitNotes(waits: BankSummaryInput['rowsThatWait']): string[] {
  if (!waits) return []
  const notes = waits.checks.map((check) => willWaitAtCheckLine(check, 'entries'))
  if (waits.already > 0) {
    notes.push(BANK_SUMMARY.alreadyWaits(waits.already, written(waits.already)))
  }
  return notes
}

/** Up to three names with commas, then how many more. */
function namesOf(names: readonly string[]): string {
  const shown = [...new Set(names)]
  return shown.length <= 3
    ? shown.join(', ')
    : IMPORT_PLAN.more(shown.length - 3, { names: shown.slice(0, 3).join(', ') })
}

/** "2 entries join payments you added (Kino, Ljekarna). 1 more may be one too." */
export function joinsText(found: BankSummaryInput['joins']): string | null {
  if (!found) return null
  const joining = found.joining.length
  const { asking } = found
  if (joining === 0 && asking === 0) return null
  if (joining === 0) return BANK_SUMMARY.mayJoin(asking, written(asking))
  const said = BANK_SUMMARY.joins(joining, { ...written(joining), names: namesOf(found.joining) })
  return asking === 0 ? said : `${said} ${BANK_SUMMARY.moreMayJoin(asking)}`
}

export function bankSummary(
  input: BankSummaryInput,
  thisYear = new Date().getFullYear()
): BankSummary {
  const joins = joinsText(input.joins)
  const joining = input.joins?.joining.length ?? 0
  const otherAccount = otherAccountText(input)
  const waits = waitNotes(input.rowsThatWait)
  const banks = [...new Set(input.files.map((f) => bankLabel(f.bankId)).filter(Boolean))]
  const recognised = BANK_SUMMARY.recognised(input.files.length, { banks: formatList(banks) })

  const here = new Set(input.alreadyHere)
  const adds = input.newRows ?? [...input.selected].filter((index) => !here.has(index))
  let count = 0
  let from = ''
  let to = ''
  for (const index of adds) {
    count++
    const day =
      input.dateColumn === undefined
        ? ''
        : (input.rows[index]?.[input.dateColumn] ?? '').slice(0, 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue
    if (!from || day < from) from = day
    if (!to || day > to) to = day
  }

  const hereNote = here.size === 0 ? [] : [BANK_SUMMARY.here(here.size, written(here.size))]

  if (count === 0) {
    if (waits.length > 0) {
      const later = (input.rowsThatWait?.checks.length ?? 0) > 0
      return {
        line: (later ? BANK_SUMMARY.nothingNow : BANK_SUMMARY.nothingNew)({ recognised }),
        otherAccount,
        notes: [...waits, ...hereNote],
        joins,
      }
    }
    // Every row joins a payment the person added: nothing new comes in.
    if (joining > 0 && here.size === 0) {
      return { line: BANK_SUMMARY.nothingNew({ recognised }), otherAccount, notes: [], joins }
    }
    // The dry run found nothing new in rows it could import: they are all here already.
    const allHere =
      here.size > 0 ||
      (input.newRows !== null && input.newRows !== undefined && input.selected.size > 0)
    return allHere
      ? {
          line:
            here.size > 1
              ? BANK_SUMMARY.allHere(here.size, { ...written(here.size), recognised })
              : BANK_SUMMARY.everyHere({ recognised }),
          otherAccount,
          notes: [],
          joins,
        }
      : joining > 0
        ? { line: BANK_SUMMARY.nothingNew({ recognised }), otherAccount, notes: [], joins }
        : {
            line: BANK_SUMMARY.noneCanGoIn({ recognised }),
            otherAccount,
            notes: [BANK_SUMMARY.seeWhy],
            joins,
          }
  }

  const accounts = [...new Set(input.files.map((f) => f.targetAccount).filter(Boolean))]
  const notes: string[] = []
  if (accounts.length > 0) notes.push(BANK_SUMMARY.goesInto({ accounts: formatList(accounts) }))
  if (input.newCategories.length > 0)
    notes.push(BANK_SUMMARY.newCategories({ names: someOf(input.newCategories) }))
  notes.push(...hereNote, ...waits)
  if (input.invalid > 0) {
    notes.push(BANK_SUMMARY.cannotGoIn(input.invalid, written(input.invalid)))
  }
  const said = { ...written(count), recognised }
  return {
    line: from
      ? BANK_SUMMARY.addsDated(count, { ...said, dates: dateRangeText(from, to, thisYear) })
      : BANK_SUMMARY.adds(count, said),
    otherAccount,
    notes,
    joins,
  }
}
