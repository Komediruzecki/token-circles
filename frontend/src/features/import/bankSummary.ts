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
import { bankLabel, dateRangeText } from '../../components/onboarding/FirstImport'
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

const entries = (n: number) => `${formatNumber(n)} ${n === 1 ? 'entry' : 'entries'}`

/** Up to three names, then how many more. */
function someOf(names: readonly string[]): string {
  const shown = names.slice(0, 3)
  const more = names.length - shown.length
  return formatList(more > 0 ? [...shown, `${more} more`] : shown)
}

function otherAccountText(input: BankSummaryInput): string | null {
  const found = input.otherAccount
  if (!found) return null
  const which =
    input.files.length === 1 || found.files.length === 0
      ? 'this statement'
      : formatList(found.files.map((file) => file.name))
  const verb = input.files.length > 1 && found.files.length > 1 ? 'Do' : 'Does'
  return `${entries(found.rows)} are in ${found.name} already, with the same dates and amounts. ${verb} ${which} belong there?`
}

/** What waits at a balance check: said before the import, since its count leaves it out. */
function waitNotes(waits: BankSummaryInput['rowsThatWait']): string[] {
  if (!waits) return []
  const notes = waits.checks.map((check) => willWaitAtCheckLine(check, ['entry', 'entries']))
  if (waits.already > 0) {
    notes.push(
      `${entries(waits.already)} ${waits.already === 1 ? 'waits' : 'wait'} at a balance check already.`
    )
  }
  return notes
}

/** Up to three names with commas, then how many more. */
function namesOf(names: readonly string[]): string {
  const shown = [...new Set(names)]
  return shown.length <= 3
    ? shown.join(', ')
    : `${shown.slice(0, 3).join(', ')} and ${shown.length - 3} more`
}

/** "2 entries join payments you added (Kino, Ljekarna). 1 more may be one too." */
export function joinsText(found: BankSummaryInput['joins']): string | null {
  if (!found) return null
  const joining = found.joining.length
  const { asking } = found
  if (joining === 0 && asking === 0) return null
  if (joining === 0) {
    return `${entries(asking)} may be ${asking === 1 ? 'a payment' : 'payments'} you added.`
  }
  const said = `${entries(joining)} ${joining === 1 ? 'joins a payment' : 'join payments'} you added (${namesOf(found.joining)}).`
  if (asking === 0) return said
  return `${said} ${asking === 1 ? '1 more may be one too.' : `${asking} more may be too.`}`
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
  const recognised = `${formatList(banks)} ${input.files.length === 1 ? 'file' : 'files'} recognised`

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

  const hereNote =
    here.size === 0
      ? []
      : [
          here.size === 1
            ? '1 entry in it is here already and stays as it is.'
            : `${entries(here.size)} in it are here already and stay as they are.`,
        ]

  if (count === 0) {
    if (waits.length > 0) {
      const later = (input.rowsThatWait?.checks.length ?? 0) > 0
      return {
        line: `${recognised}: ${later ? 'nothing goes in right away' : 'nothing new to import'}.`,
        otherAccount,
        notes: [...waits, ...hereNote],
        joins,
      }
    }
    // Every row joins a payment the person added: nothing new comes in.
    if (joining > 0 && here.size === 0) {
      return { line: `${recognised}: nothing new to import.`, otherAccount, notes: [], joins }
    }
    // The dry run found nothing new in rows it could import: they are all here already.
    const allHere =
      here.size > 0 ||
      (input.newRows !== null && input.newRows !== undefined && input.selected.size > 0)
    return allHere
      ? {
          line:
            here.size > 1
              ? `${recognised}: all ${entries(here.size)} in it are here already.`
              : `${recognised}: every entry in it is here already.`,
          otherAccount,
          notes: [],
          joins,
        }
      : joining > 0
        ? { line: `${recognised}: nothing new to import.`, otherAccount, notes: [], joins }
        : {
            line: `${recognised}, but none of its rows can be imported as they are.`,
            otherAccount,
            notes: ['Check the columns to see why.'],
            joins,
          }
  }

  const dates = from ? `, ${dateRangeText(from, to, thisYear)}` : ''
  const accounts = [...new Set(input.files.map((f) => f.targetAccount).filter(Boolean))]
  const notes: string[] = []
  if (accounts.length > 0) notes.push(`Goes into ${formatList(accounts)}.`)
  if (input.newCategories.length > 0) notes.push(`New categories: ${someOf(input.newCategories)}.`)
  notes.push(...hereNote, ...waits)
  if (input.invalid > 0) {
    notes.push(
      input.invalid === 1
        ? "1 row can't be imported as it is. Check the columns to see why."
        : `${formatNumber(input.invalid)} rows can't be imported as they are. Check the columns to see why.`
    )
  }
  return {
    line: `${recognised}: ${entries(count)}${dates}.`,
    otherAccount,
    notes,
    joins,
  }
}
