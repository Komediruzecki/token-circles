/**
 * The review of a loan's payments, worked out from the matcher's proposal (shared/loanHistory):
 * what each question says, what one press links, what the found ones, the months nothing pays and
 * the runs already linked come to, and what the schedule's Paid column shows. Pure: the screen
 * (LoanReview.tsx, LoanSchedule.tsx) only draws it.
 *
 * Amounts are the page's money; dates are calendar days, never read through a clock.
 */
import { addCalendarMonths, dayNumber } from '../../../../shared/calendarMonths'
import { formatDate, formatMoment, monthName } from '../../../../shared/dateFormat'
import type {
  LinkedPayment,
  LoanHistoryProposal,
  LoanPaymentRole,
  MatchQuestion,
  ProposedLink,
} from '../../../../shared/loanHistory/types'
import type { LinkRequest } from './loanHistoryApi'
import type { ShownPayments } from './loanRoute'

/** Names the review shows for what the proposal gives as ids. */
export interface ReviewNames {
  money: (amount: number) => string
  account: (id: number | null) => string | null
  category: (id: number | null) => string | null
}

/** What each linked payment is called: in Linked, in a question, among the answers to one. */
export const ROLE_TITLES: Record<LoanPaymentRole, string> = {
  installment: 'Installment',
  extra: 'Extra payment',
  fee: 'Fee',
  interim: 'Interim interest',
  insurance: 'Insurance',
  payout: 'Money paid out',
}

const PARTS = ['', 'one part', 'two parts', 'three parts']

const month = (date: string) => formatDate(date, 'month')
/** "Jun 2024–Jan 2026", or "Jul–Oct 2025" within one year: a range, so the line fits a phone. */
const span = (from: string, to: string) =>
  from.slice(0, 4) === to.slice(0, 4)
    ? `${monthName(from)}–${month(to)}`
    : `${month(from)}–${month(to)}`
const cents = (amount: number) => Math.round(amount * 100)
const distinct = (links: readonly ProposedLink[]) => [
  ...new Set(links.map((l) => l.transaction_id)),
]

/** "12 payments", "One payment". */
function payments(n: number): string {
  return n === 1 ? 'One payment' : `${String(n)} payments`
}

/** The bank's own text of a charge, or what the review says for none. */
export function chargeText(text: string): string {
  return text.trim() === '' ? 'No description' : text.trim()
}

/** What a question's title says it found. */
export function questionTitle(q: MatchQuestion, names: ReviewNames): string {
  const n = distinct(q.links).length
  const first = q.links[0]
  switch (q.kind) {
    case 'split':
    case 'sum': {
      const perMonth = Math.max(
        ...[...new Set(q.links.map((l) => l.due_date))].map(
          (d) => q.links.filter((l) => l.due_date === d).length
        )
      )
      const parts = PARTS[perMonth] ?? `${String(perMonth)} parts`
      return q.months === 1 ? `One month in ${parts}` : `${String(q.months)} months in ${parts}`
    }
    case 'schedule-only':
    case 'payee':
      return `${payments(n)} to ${chargeText(first?.charge.text ?? '')}`
    case 'amount':
      return q.amount !== null
        ? `${payments(n)} of ${names.money(q.amount)}`
        : `${payments(n)} of ${names.money(q.amount_min)} to ${names.money(q.amount_max)}`
    case 'account': {
      const name = names.account(first?.charge.account_id ?? null)
      return name ? `${payments(n)} from ${name}` : `${payments(n)} from another account`
    }
    case 'transfer':
      return n === 1 ? 'One payment kept as a transfer' : `${String(n)} payments kept as transfers`
    case 'category': {
      const name = names.category(first?.charge.category_id ?? null)
      return name ? `${payments(n)} in ${name}` : `${payments(n)} in the loan's category`
    }
    case 'double':
      return 'One payment for two months'
    case 'unplaced': {
      if (!first) return 'Paid on another day'
      const days = dayNumber(first.charge.date) - dayNumber(first.due_date)
      if (days === 0) return 'Paid on the due date'
      const count = Math.abs(days) === 1 ? '1 day' : `${String(Math.abs(days))} days`
      return days > 0 ? `Paid ${count} late` : `Paid ${count} early`
    }
    case 'role':
      return ROLE_TITLES[first?.role ?? 'extra']
  }
}

/** "Jun 2024 to Jan 2026 · €790.10 a month, plan €812.35": when, how much, and the plan's when it differs. */
export function questionFacts(q: MatchQuestion, names: ReviewNames): string {
  const first = q.links[0]
  if (q.kind === 'role' && first) {
    const paid = names.money(first.charge.amount)
    const plan =
      q.expected !== null && cents(q.expected) !== cents(first.charge.amount)
        ? `, plan ${names.money(q.expected)}`
        : ''
    return `${formatDate(first.charge.date)} · ${paid}${plan}`
  }
  const when =
    q.kind === 'double'
      ? `${month(q.from)} and ${month(q.to)}`
      : q.months > 1
        ? span(q.from, q.to)
        : q.kind === 'unplaced' && first
          ? `${formatDate(first.charge.date)}, due ${formatDate(first.due_date)}`
          : month(q.from)
  const each = q.months > 1 && q.kind !== 'double' ? ' a month' : ''
  if (q.kind === 'double' && first) {
    // One charge for both: what it took, against the two installments together.
    const plan =
      q.expected !== null && cents(q.expected) !== cents(first.charge.amount)
        ? `, plan ${names.money(q.expected)}`
        : ''
    return `${when} · ${names.money(first.charge.amount)}${plan}`
  }
  const plan =
    q.expected !== null && (q.amount === null || cents(q.expected) !== cents(q.amount))
      ? `, plan ${names.money(q.expected)}`
      : ''
  // Beside the plan's amount the month goes without saying, and the line fits a phone.
  const per = plan === '' ? each : ''
  const paid =
    q.amount !== null
      ? `${names.money(q.amount)}${per}`
      : `${names.money(q.amount_min)} to ${names.money(q.amount_max)}${per}`
  return `${when} · ${paid}${plan}`
}

/** The bank's or the sheet's own text, on one line. */
export function questionText(q: MatchQuestion): string {
  return q.texts.map(chargeText).join(' · ')
}

/** Whether the text line adds anything: not when the title already names the one text. */
export function showsText(q: MatchQuestion): boolean {
  return !((q.kind === 'schedule-only' || q.kind === 'payee') && q.texts.length === 1)
}

/** "Link 40 payments", or "Link it" for one charge. */
export function linkLabel(links: readonly ProposedLink[]): string {
  const n = distinct(links).length
  return n === 1 ? 'Link it' : `Link ${String(n)} payments`
}

/** "Not this loan: all 25 payments", for everything the review still asks about. */
export function restLabel(n: number): string {
  if (n === 1) return 'Not this loan'
  return n === 2 ? 'Not this loan: both payments' : `Not this loan: all ${String(n)} payments`
}

/** The links a press sends: what the proposal suggests, found by the matcher. */
export function linksOf(links: readonly ProposedLink[]): LinkRequest[] {
  return links.map((l) => ({
    transaction_id: l.transaction_id,
    due_date: l.due_date,
    role: l.role,
    amount: l.amount,
    found_by: 'matcher',
  }))
}

/** The transactions a question or a row is about, once each. */
export function transactionsOf(links: readonly ProposedLink[]): number[] {
  return distinct(links)
}

/** Whether the person has anything left to answer: a question, or found payments to link. */
export function hasWork(p: LoanHistoryProposal): boolean {
  return p.questions.length > 0 || p.found.length > 0
}

/** How many payments are waiting for a press: the found ones and the questions', once each. */
export function reviewCount(p: LoanHistoryProposal): number {
  return new Set([...p.found, ...p.questions.flatMap((q) => q.links)].map((l) => l.transaction_id))
    .size
}

/** "10 of 31 linked". */
export function linkedLine(p: LoanHistoryProposal): string {
  return `${String(p.counts.linked)} of ${String(p.counts.due)} linked`
}

/** The newest payment linked, of either table: its charge's day, else its due date. */
export function lastLinkedDate(p: LoanHistoryProposal): string | null {
  let last: string | null = null
  for (const l of p.linked) {
    const day = l.charge?.date ?? l.due_date
    if (last === null || day > last) last = day
  }
  return last
}

/** The panel's line in its two parts, so the date never breaks inside itself. */
export function panelParts(p: LoanHistoryProposal): { head: string; last: string | null } {
  const last = lastLinkedDate(p)
  return {
    head: `${String(p.counts.linked)} of ${String(p.counts.due)} ${p.counts.due === 1 ? 'payment' : 'payments'} linked`,
    last: last ? formatDate(last) : null,
  }
}

/** "30 of 31 payments linked · last on 5 Dec 2026". */
export function panelLine(p: LoanHistoryProposal): string {
  const last = lastLinkedDate(p)
  const head = `${String(p.counts.linked)} of ${String(p.counts.due)} ${p.counts.due === 1 ? 'payment' : 'payments'} linked`
  return last ? `${head} · last on ${formatDate(last)}` : head
}

/** "Review 21 payments". */
export function reviewLabel(n: number): string {
  return n === 1 ? 'Review 1 payment' : `Review ${String(n)} payments`
}

/** The found row's line: "26 more payments match the plan". */
export function foundLine(n: number, more: boolean): string {
  const extra = more ? ' more' : ''
  return n === 1
    ? `1${extra} payment matches the plan`
    : `${String(n)}${extra} payments match the plan`
}

/** Items in groups by the year of `dateOf`, oldest first. */
export function byYear<T>(items: readonly T[], dateOf: (item: T) => string): [string, T[]][] {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const year = dateOf(item).slice(0, 4)
    groups.set(year, [...(groups.get(year) ?? []), item])
  }
  return [...groups.entries()].sort(([year], [other]) => year.localeCompare(other))
}

/** The months nothing pays: those before the first transaction in the app, and the rest. */
export function notFound(p: LoanHistoryProposal): { before: string[]; open: string[] } {
  const early = new Set(p.due.filter((d) => d.before_history).map((d) => d.due_date))
  return {
    before: p.not_found.filter((d) => early.has(d)),
    open: p.not_found.filter((d) => !early.has(d)),
  }
}

/** What a month paid another way counts: the plan's installment, else the nearest one paid. */
export function outsideAmount(p: LoanHistoryProposal, dueDate: string): number {
  const due = p.due.find((d) => d.due_date === dueDate)
  if (due?.expected !== null && due?.expected !== undefined) return due.expected
  const paid = [...p.linked, ...p.found]
    .filter((l) => l.role === 'installment')
    .sort(
      (a, b) =>
        Math.abs(dayNumber(a.due_date) - dayNumber(dueDate)) -
        Math.abs(dayNumber(b.due_date) - dayNumber(dueDate))
    )[0]
  return paid?.amount ?? 0
}

/** The links that mark `dates` as paid another way. */
export function outsideLinks(p: LoanHistoryProposal, dates: readonly string[]): LinkRequest[] {
  return dates.map((due_date) => ({
    transaction_id: null,
    due_date,
    role: 'installment',
    amount: outsideAmount(p, due_date),
    found_by: 'person',
  }))
}

/** "1 payment", "3 payments": a count inside a line. */
const counted = (n: number) => (n === 1 ? '1 payment' : `${String(n)} payments`)

/** When `dates` (sorted) are: one month, or the range from the first to the last. */
const monthsOf = (dates: readonly string[]) =>
  dates.length === 1 ? month(dates[0]!) : span(dates[0]!, dates[dates.length - 1]!)

/** How many payments linked rows are: one for two months is one, a month paid another way is one. */
const paymentsIn = (rows: readonly LinkedPayment[]) =>
  new Set(rows.map((l) => l.transaction_id ?? `${l.due_date}|${l.role}`)).size

/** What Linked holds in all, beside its title: "21 payments". */
export function linkedCount(runs: readonly LinkedRun[]): string {
  return counted(paymentsIn(runs.flatMap((run) => run.rows)))
}

/**
 * What a run holds, as its row in Linked says it: "Aug–Oct 2024 · 3 payments", "Apr 2026",
 * "Extra payment, 17 Feb 2026", "Jun–Jul 2024, paid another way".
 */
export function runTitle(rows: readonly LinkedPayment[]): string {
  const installments = rows.filter((l) => l.role === 'installment')
  if (installments.length === 0) {
    const first = rows[0]
    if (!first) return ''
    const title = `${ROLE_TITLES[first.role]}, ${formatDate(first.charge?.date ?? first.due_date)}`
    return rows.length === 1 ? title : `${title} · ${counted(rows.length)}`
  }
  const when = monthsOf([...new Set(installments.map((l) => l.due_date))].sort())
  if (installments.every((l) => l.transaction_id === null)) return `${when}, paid another way`
  const paid = paymentsIn(installments)
  const months = new Set(installments.map((l) => l.due_date)).size
  return paid === 1 && months === 1 ? when : `${when} · ${counted(paid)}`
}

/** One run linked in the review: what it holds, when it was linked, its id and rows. */
export interface LinkedRun {
  runId: string
  /** What it holds (runTitle). */
  title: string
  /** The person's day it was linked on, as written. */
  day: string
  rows: LinkedPayment[]
  /** One extra payment or one fee the plan does not have: what "Add to the plan" fills in. */
  addToPlan: { role: 'extra' | 'fee'; date: string; amount: number } | null
}

/** The runs linked so far, newest first. Bill payments are taken back on the bill. */
export function linkedRuns(p: LoanHistoryProposal): LinkedRun[] {
  const runs = new Map<string, { at: string; rows: LinkedPayment[]; last: number }>()
  for (const l of p.linked) {
    if (l.source !== 'loan' || l.run_id === null) continue
    const run = runs.get(l.run_id) ?? { at: l.created_at ?? '', rows: [], last: 0 }
    run.rows.push(l)
    run.last = Math.max(run.last, l.id)
    runs.set(l.run_id, run)
  }
  // Newest first: by when it was linked, and two in one second by their rows' order.
  return [...runs.entries()]
    .sort((a, b) => b[1].at.localeCompare(a[1].at) || b[1].last - a[1].last)
    .map(([runId, run]) => {
      const only = run.rows.length === 1 ? run.rows[0]! : null
      return {
        runId,
        title: runTitle(run.rows),
        day: run.at ? formatMoment(run.at, { time: false }) : '',
        rows: run.rows,
        addToPlan:
          only?.add_to_plan && (only.role === 'extra' || only.role === 'fee')
            ? {
                role: only.role,
                date: only.charge?.date ?? only.due_date,
                amount: only.charge?.amount ?? only.amount,
              }
            : null,
      }
    })
}

/** Where linked payments stand on Month by month. */
export interface ShownPlace {
  /** The due dates they pay, oldest first: their Paid cells. */
  dates: string[]
  /** They pay the interim interest, which has a row of its own. */
  interim: boolean
  /** Their runs: where a payment stands that pays neither (a fee), as a line of Linked. */
  runs: string[]
}

/** Where the payments `show` names stand, or null when none of them is linked. */
export function placeOf(p: LoanHistoryProposal, show: ShownPayments): ShownPlace | null {
  const rows = p.linked.filter((l) =>
    'run' in show ? l.run_id === show.run : l.transaction_id === show.charge
  )
  if (rows.length === 0) return null
  const dates = rows.filter((l) => l.role === 'installment').map((l) => l.due_date)
  return {
    dates: [...new Set(dates)].sort(),
    interim: rows.some((l) => l.role === 'interim'),
    runs: [...new Set(rows.map((l) => l.run_id).filter((id) => id !== null))],
  }
}

/** Whether a run pays a month or the interim interest, whose Paid cell "Show" opens. */
export function hasPaidCell(run: LinkedRun): boolean {
  return run.rows.some((l) => l.role === 'installment' || l.role === 'interim')
}

/** The run's second line: "Linked 22 Dec 2026". */
export function runLinkedLine(run: LinkedRun): string {
  return run.day ? `Linked ${run.day}` : ''
}

/**
 * What the sheet of one due date takes back: the loan's links of that date in `role`, both parts,
 * and every other month a payment of them also pays (half a payment for two months can't stay
 * linked). Bill payments are taken back on the bill.
 */
export function monthLinks(
  p: LoanHistoryProposal,
  dueDate: string,
  role: LoanPaymentRole = 'installment'
): LinkedPayment[] {
  const own = p.linked.filter((l) => l.source === 'loan')
  const picked = new Set(
    own.filter((l) => l.role === role && (role !== 'installment' || l.due_date === dueDate))
  )
  for (let grew = true; grew;) {
    grew = false
    const charges = new Set([...picked].map((l) => l.transaction_id).filter((id) => id !== null))
    for (const l of own) {
      if (!picked.has(l) && l.transaction_id !== null && charges.has(l.transaction_id)) {
        picked.add(l)
        grew = true
      }
    }
  }
  return [...picked].sort((a, b) => a.due_date.localeCompare(b.due_date) || a.id - b.id)
}

/** The toast after the sheet's Take back: "Aug 2025 taken back.", "Aug–Sep 2025 taken back." */
export function takenBackLine(rows: readonly LinkedPayment[]): string {
  const installments = rows.filter((l) => l.role === 'installment')
  if (installments.length === 0) {
    return rows[0] ? `${ROLE_TITLES[rows[0].role]} taken back.` : 'Taken back.'
  }
  return `${monthsOf([...new Set(installments.map((l) => l.due_date))].sort())} taken back.`
}

/** What the schedule's Paid column shows for one due date. */
export type PaidCell =
  | { kind: 'paid'; day: string; amounts: number[]; payments: LinkedPayment[] }
  | { kind: 'outside'; payments: LinkedPayment[] }
  | { kind: 'open' }
  | { kind: 'later' }

/** What a cell shows for the rows that pay one date: a payment, another way, or nothing. */
function cellOf(paid: readonly LinkedPayment[], past: boolean, read: boolean): PaidCell {
  const charged = paid.filter((l) => l.charge !== null)
  if (charged.length > 0) {
    const first = [...charged].sort((a, b) => a.charge!.date.localeCompare(b.charge!.date))[0]!
    return {
      kind: 'paid',
      day: first.charge!.date,
      amounts: charged.map((l) => l.amount),
      payments: [...paid],
    }
  }
  if (paid.length > 0) return { kind: 'outside', payments: [...paid] }
  return { kind: past && read ? 'open' : 'later' }
}

/**
 * The Paid column, by due date: what pays each due date up to today, and one still to come that
 * is paid already (the 5th paid on the 31st before it). `skip` leaves out rows a press is taking
 * back.
 */
export function paidCells(
  p: LoanHistoryProposal | null | undefined,
  dates: readonly string[],
  today: string,
  skip: (l: LinkedPayment) => boolean = () => false
): Map<string, PaidCell> {
  const byDue = new Map<string, LinkedPayment[]>()
  for (const l of p?.linked ?? []) {
    if (l.role !== 'installment' || skip(l)) continue
    byDue.set(l.due_date, [...(byDue.get(l.due_date) ?? []), l])
  }
  const cells = new Map<string, PaidCell>()
  for (const date of dates) {
    if (date === '') {
      cells.set(date, { kind: 'later' })
      continue
    }
    cells.set(date, cellOf(byDue.get(date) ?? [], date <= today, Boolean(p)))
  }
  return cells
}

/** The interim interest's Paid cell, on its own row: a payment linked in that role. */
export function interimCell(
  p: LoanHistoryProposal | null | undefined,
  date: string,
  today: string,
  skip: (l: LinkedPayment) => boolean = () => false
): PaidCell {
  const paid = (p?.linked ?? []).filter((l) => l.role === 'interim' && !skip(l))
  return cellOf(paid, date !== '' && date <= today, Boolean(p))
}

/** The CSV's Paid and Paid on for a due date: the amount that counts and the day, or "Another way". */
export function paidCsv(cell: PaidCell | undefined): [string, string] {
  if (!cell) return ['', '']
  if (cell.kind === 'paid') {
    const total = cell.amounts.reduce((n, a) => n + cents(a), 0) / 100
    return [total.toFixed(2), cell.day]
  }
  if (cell.kind === 'outside') return ['Another way', '']
  return ['', '']
}

/** The date a picker for a month starts from, and how far it reads either side. */
export function pickWindow(dueDate: string): { from: string; to: string } {
  return {
    from: addCalendarMonths(dueDate, -1),
    to: addCalendarMonths(dueDate, 1),
  }
}

/** The role a link's toast offers to add to the plan, when the plan has no such payment. */
export function addToPlanRole(q: MatchQuestion): 'extra' | 'fee' | null {
  if (q.kind !== 'role' || !q.add_to_plan) return null
  const role = q.links[0]?.role
  return role === 'extra' || role === 'fee' ? role : null
}
