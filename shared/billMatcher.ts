/**
 * Which charges pay a bill on their own, and which ones the person is asked about first (Payments
 * to check). Pure, for both runtimes: each reads a profile's active bills, their payments and
 * decisions, and the unlinked expenses in reach, runs matchBillPayments, and writes the links it
 * answers. Running it twice writes nothing the second time, so both run it whenever bills are read.
 *
 * A charge pays a bill's date when all of these hold (proposal 5.2, decision D2):
 * - it is an expense in the bill's profile that pays no bill yet, and the person has not said it is
 *   not this bill's ("Not this one", "Keep both");
 * - its payee is the bill's: the bill's payee pattern as whole words, else a word of its name
 *   (shared/payeeText.ts payeeFits);
 * - it falls in the window around one of the bill's dates (billSchedule.ts occurrenceNear), from
 *   the date before the current one on (billSchedule.ts matchFrom), and that date's period has
 *   begun (billSchedule.ts periodBegun): a charge early for the next date waits for it;
 * - its amount, in the base currency, is within 5% or 0.50 of the bill's, whichever is larger, or
 *   inside the bill's own range ("Amount varies"); and it is on the bill's account, when the bill
 *   names one.
 * A charge that fits every rule but the last links only when the person says so. One at another
 * amount is asked about only when it may well be the bill's (mayBeTheBills): "Health insurance"
 * shares a word with "Contents insurance", and that alone is no question worth asking.
 *
 * The dates and charges that fit are paired best first, across every bill: the pair nearest its
 * date, then the nearer amount, links, and its date and its charge are taken. So a charge the next
 * bill fits worse still pays it when the bill it fits best took a nearer one. A charge two bills'
 * open dates fit equally well links to neither on its own: each asks. A date paid outside the app
 * takes the bank's charge when it comes, and so does a date autopay recorded an expense for (the
 * expense goes, shared/billAutopay.ts); a date the person recorded an expense for asks whether to
 * remove it, and so does an autopay date whose charge does not fit.
 */
import { baseAmountOf, paymentBehind } from './billPayments';
import { addCalendarMonths } from './calendarMonths';
import {
  chargeWindow,
  daysFrom,
  matchFrom,
  occurrenceNear,
  paidDateFor,
  paymentCovers,
  periodBegun,
} from './billSchedule';
import { nameSureness, namesBillByWords, payeeFits, payeePatternOf, payeeText } from './payeeText';
import { keptPattern, wordsToLearn } from './payeeWords';
import type { BillCharge, BillPaymentKind, ReplacedPayment } from './billPayments';
import type { PayeeTexts } from './payeeText';
import type { PayeeWordStats } from './payeeWords';
import type { BillTiming } from './billSchedule';

/** What the matcher reads of a bill. */
export interface MatchBill extends BillTiming {
  id: number;
  name: string;
  amount: number;
  account_id?: number | null;
  payee_pattern?: string | null;
  /** 1 when the saved words name no payee (shared/payeeWords.ts): the bill goes by its name. */
  payee_words_inert?: unknown;
  amount_min?: number | null;
  amount_max?: number | null;
  is_active?: unknown;
}

/** What the matcher reads of a transaction. */
export interface MatchCharge {
  id: number;
  date: string;
  type: string;
  description?: string | null;
  beneficiary?: string | null;
  payor?: string | null;
  amount: number;
  amount_local?: number | null;
  account_id?: number | null;
}

/** What the matcher reads of a payment. */
export interface MatchPayment {
  id: number;
  bill_id: number;
  occurrence: string;
  transaction_id: number | null;
  kind: BillPaymentKind;
  paid_date: string;
}

/** A charge the person said is not the bill's (bill_match_decisions). */
export interface MatchDecision {
  bill_id: number;
  transaction_id: number;
}

/** A payment the matcher makes: a `matched` row. */
export interface MatchedPayment {
  bill_id: number;
  occurrence: string;
  transaction_id: number;
  amount: number;
  paid_date: string;
  /**
   * 1 when only the bill's payee words found the charge: it names the bill by none of its name's
   * words. Forgetting the payee takes back these rows (paymentsToForget), and a rename later does
   * not change which they are. Stored as bill_payments.by_payee_pattern (migration 0055).
   */
  by_payee_pattern: 0 | 1;
}

/**
 * A date paid outside the app, or recorded by autopay, that the bank's charge now pays: the row
 * takes the charge. For autopay, the expense it wrote (`expense_id`) goes, and its note and
 * category move to the charge when the charge has none.
 */
export interface Takeover extends MatchedPayment {
  payment_id: number;
  payment_kind: 'outside' | 'autopay';
  /** For `autopay`: the expense the app wrote, which the charge replaces. */
  expense_id: number | null;
}

/**
 * Why a charge is asked about rather than linked: its amount is outside the bill's, it is on
 * another account than the bill's, another bill fits it as well, or the app already recorded an
 * expense for that date.
 */
export type CheckReason = 'amount' | 'account' | 'tie' | 'replaces';

/** One of the Payments to check. */
export interface PaymentCheck {
  bill_id: number;
  occurrence: string;
  transaction_id: number;
  reason: CheckReason;
  /** The charge's amount, in the base currency. */
  amount: number;
  /** The bill's amount. */
  expected: number;
  /** For `replaces`: the payment the app recorded, which the charge would take the place of. */
  payment_id?: number;
  /** For `replaces`: the day that payment counts as paid on. */
  paid_date?: string;
  /** For `replaces`: who recorded it, the person (Mark paid) or autopay. */
  payment_kind?: 'recorded' | 'autopay';
}

export interface MatchInput {
  bills: readonly MatchBill[];
  /** The expenses of the bills' profile that pay no bill, from the earliest day in reach. */
  charges: readonly MatchCharge[];
  payments: readonly MatchPayment[];
  decisions: readonly MatchDecision[];
  /** The person's date. */
  today: string;
  /**
   * What the profile's rows say about payee words (shared/payeeWords.ts payeeWordStats): a bill's
   * saved words that name no payee find no charge. Both runtimes leave it out and give each bill
   * the verdict it keeps (payee_words_inert), worked out when the rows were last read.
   */
  payeeWords?: PayeeWordStats;
}

/** One of the Payments to check as GET /api/bills/payments-to-check answers it. */
export interface PaymentToCheck extends PaymentCheck {
  bill_name: string;
  /** The bill's profile: the answer and the charge go there. */
  profile_id: number;
  charge: BillCharge;
}

/** What describeChecks reads of a charge: a MatchCharge with its currency. */
export type CheckedCharge = MatchCharge & { currency?: string | null };

/**
 * `checks` (one profile's) as the Payments to check list them: each with its bill's name, its
 * profile and its charge. A check whose bill or charge is not given is left out.
 */
export function describeChecks(
  checks: readonly PaymentCheck[],
  bills: readonly Pick<MatchBill, 'id' | 'name'>[],
  charges: readonly CheckedCharge[],
  profileId: number
): PaymentToCheck[] {
  const billById = new Map(bills.map((bill) => [bill.id, bill]));
  const chargeById = new Map(charges.map((charge) => [charge.id, charge]));
  const described: PaymentToCheck[] = [];
  for (const check of checks) {
    const bill = billById.get(check.bill_id);
    const charge = chargeById.get(check.transaction_id);
    if (!bill || !charge) continue;
    described.push({
      ...check,
      bill_name: bill.name,
      profile_id: profileId,
      charge: {
        id: charge.id,
        date: charge.date,
        description: charge.description ?? '',
        beneficiary: charge.beneficiary ?? null,
        payor: charge.payor ?? null,
        amount: Number(charge.amount) || 0,
        currency: charge.currency ?? null,
        amount_local:
          charge.amount_local === null || charge.amount_local === undefined
            ? null
            : Number(charge.amount_local),
        account_id: charge.account_id ?? null,
      },
    });
  }
  return described;
}

/** The Payments to check in the order they are listed: the newest charge first. */
export function newestChargeFirst(a: PaymentToCheck, b: PaymentToCheck): number {
  return (
    b.charge.date.slice(0, 10).localeCompare(a.charge.date.slice(0, 10)) ||
    b.transaction_id - a.transaction_id ||
    a.bill_id - b.bill_id
  );
}

/**
 * The payee pattern a bill learns from the first charge a person links to it, when it has none and
 * no word of its name is in the charge's text: "Rent" paid by "BRAMBLE LETTINGS 0042" learns
 * 'bramble lettings', so the next month's charge pays it on its own. Null when it learns nothing,
 * and when the words name no payee on the profile `words` reads (shared/payeeWords.ts: the
 * account holder's own name, or a prefix on everyone's charges), or the charge is a transfer
 * (`from`).
 */
export function patternToLearn(
  bill: { name: string; payee_pattern?: string | null },
  charge: PayeeTexts,
  words?: PayeeWordStats,
  from?: { transfer?: boolean }
): string | null {
  const kept = typeof bill.payee_pattern === 'string' ? bill.payee_pattern.trim() : '';
  if (kept !== '' || namesBillByWords(bill.name, charge)) return null;
  return wordsToLearn(payeePatternOf([payeeText(charge, words)]), words, from);
}

export interface MatchResult {
  links: MatchedPayment[];
  takeovers: Takeover[];
  checks: PaymentCheck[];
}

/** A bill's own range ("Amount varies"); null when it has none. */
function rangeOf(
  bill: Pick<MatchBill, 'amount_min' | 'amount_max'>
): { min: number; max: number } | null {
  const min = Number(bill.amount_min);
  const max = Number(bill.amount_max);
  const ranged =
    bill.amount_min !== null &&
    bill.amount_min !== undefined &&
    bill.amount_max !== null &&
    bill.amount_max !== undefined &&
    Number.isFinite(min) &&
    Number.isFinite(max);
  return ranged ? { min, max } : null;
}

/** The amount a charge may differ from the bill's by and still link: 5% or 0.50, the larger. */
export function amountFits(
  bill: Pick<MatchBill, 'amount' | 'amount_min' | 'amount_max'>,
  amount: number
): boolean {
  const range = rangeOf(bill);
  if (range && amount >= range.min - 0.005 && amount <= range.max + 0.005) return true;
  const expected = Math.abs(Number(bill.amount) || 0);
  return Math.abs(amount - expected) <= Math.max(0.5, expected * 0.05) + 1e-9;
}

/** How far from the bill's amount a charge that shares only part of its name may be: a fifth. */
const NEAR_AMOUNT = 0.2;

/**
 * Whether a charge from the bill's payee, at an amount that is not the bill's, may well be its
 * payment: the bill's payee words found it, its texts name the bill (payeeText.ts nameSureness), or
 * they name part of it and the amount is near. Mark paid chooses a charge beforehand by it as well
 * (frontend/src/features/billCharges.ts).
 */
export function mayBeTheBills(
  bill: Pick<MatchBill, 'name' | 'amount' | 'payee_pattern' | 'amount_min' | 'amount_max'>,
  charge: PayeeTexts,
  amount: number
): boolean {
  if (typeof bill.payee_pattern === 'string' && bill.payee_pattern.trim() !== '') return true;
  const sure = nameSureness(bill.name, charge);
  if (sure !== 'partly') return sure === 'payee';
  const expected = Math.abs(Number(bill.amount) || 0);
  const { min, max } = rangeOf(bill) ?? { min: expected, max: expected };
  return amount >= min * (1 - NEAR_AMOUNT) - 1e-9 && amount <= max * (1 + NEAR_AMOUNT) + 1e-9;
}

const isActive = (bill: MatchBill) =>
  bill.is_active === undefined ||
  bill.is_active === null ||
  bill.is_active === 1 ||
  bill.is_active === true;

interface Candidate {
  bill: MatchBill;
  occurrence: string;
  charge: MatchCharge;
  day: string;
  amount: number;
  /** Days from the bill's date. */
  apart: number;
  /** How far the amount is from the bill's. */
  off: number;
  /** Whether it links without asking: amount and account fit. */
  fits: boolean;
  accountFits: boolean;
  amountFits: boolean;
  /**
   * Whether the charge is on the bill's account, or the bill names none. A charge with no account
   * fits a bill on one, but takes an autopay payment's place only after asking: the expense it
   * removes gives that account back what it took, and nothing takes it again.
   */
  sameAccount: boolean;
  payment: MatchPayment | undefined;
}

/** Nearest the date first, then the nearer amount, then the older transaction. */
const better = (a: Candidate, b: Candidate) =>
  a.apart - b.apart || a.off - b.off || a.charge.id - b.charge.id;

const sameFit = (a: Candidate, b: Candidate) =>
  a.apart === b.apart && Math.abs(a.off - b.off) < 0.005;

const slot = (billId: number, occurrence: string) => `${billId}|${occurrence}`;

/**
 * How far back an autopay payment that still holds the expense the app wrote can be taken over by
 * the bank's charge: three calendar months, the reach autopay asks within too. A statement
 * imported once an account is kept by hand no more can bring lines that old, and each takes the
 * place of autopay's payment for its date rather than standing beside it.
 */
export const AUTOPAY_TAKEOVER_MONTHS = 3;

/** The first due date an autopay payment holding its expense is still taken over from. */
export function autopayTakeoverFrom(today: string): string {
  return addCalendarMonths(today, -AUTOPAY_TAKEOVER_MONTHS);
}

/** Whether `payment` is autopay's and still holds the expense the app wrote. */
const holdsExpense = (payment: Pick<MatchPayment, 'kind' | 'transaction_id'> | undefined) =>
  payment !== undefined && payment.kind === 'autopay' && payment.transaction_id !== null;

/**
 * For each bill, the first day of the charge window of its oldest autopay payment that still holds
 * its expense and is within autopayTakeoverFrom: the matcher looks at charges from there for those
 * dates, whatever matchFrom says.
 */
function autopayReach(
  bills: readonly MatchBill[],
  payments: readonly Pick<MatchPayment, 'bill_id' | 'occurrence' | 'kind' | 'transaction_id'>[],
  today: string
): Map<number, string> {
  const byId = new Map(bills.map((bill) => [bill.id, bill]));
  const since = autopayTakeoverFrom(today);
  const reach = new Map<number, string>();
  for (const payment of payments) {
    const bill = byId.get(payment.bill_id);
    if (!bill || !holdsExpense(payment) || payment.occurrence < since) continue;
    const from = chargeWindow(bill, payment.occurrence).from;
    if (from < (reach.get(bill.id) ?? '\uffff')) reach.set(bill.id, from);
  }
  return reach;
}

/**
 * The first day a run reads the profile's charges from (both runtimes): each bill's matchFrom,
 * and the charge window of each autopay payment that still holds its expense, three months back.
 */
export function chargesFrom(
  bills: readonly MatchBill[],
  payments: readonly Pick<MatchPayment, 'bill_id' | 'occurrence' | 'kind' | 'transaction_id'>[],
  today: string
): string {
  let from = '\uffff';
  for (const bill of bills) {
    const day = matchFrom(bill, today);
    if (day < from) from = day;
  }
  for (const day of autopayReach(bills, payments, today).values()) if (day < from) from = day;
  return from === '\uffff' ? today : from;
}

export function matchBillPayments(input: MatchInput): MatchResult {
  const linked = new Set<number>();
  const paymentAt = new Map<string, MatchPayment>();
  for (const payment of input.payments) {
    if (payment.transaction_id !== null) linked.add(payment.transaction_id);
    paymentAt.set(slot(payment.bill_id, payment.occurrence), payment);
  }
  // A payment also pays the date its paid day covers on the bill's schedule as it is now
  // (paymentCovers): after the due day moved, the bank's charge on the new day takes over or asks
  // about the payment filed under the old one, where it linked beside it and paid the month twice.
  const billById = new Map(input.bills.map((bill) => [bill.id, bill]));
  for (const payment of input.payments) {
    const bill = billById.get(payment.bill_id);
    const covers = bill === undefined ? null : paymentCovers(bill, payment);
    if (covers === null || covers === payment.occurrence) continue;
    const key = slot(payment.bill_id, covers);
    if (!paymentAt.has(key)) paymentAt.set(key, payment);
  }
  const declined = new Set(input.decisions.map((d) => slot(d.bill_id, String(d.transaction_id))));

  const candidates: Candidate[] = [];
  // Charges early for a date whose period has not begun: they link to nothing yet, and they keep
  // another bill from taking them meanwhile (blocked, below).
  const waiting: Candidate[] = [];
  const reach = autopayReach(input.bills, input.payments, input.today);
  // Saved words that name no payee find nothing (shared/payeeWords.ts keptPattern): the bill goes by
  // its name, as one with no words does.
  const bills = input.bills.map((bill) => {
    const kept = keptPattern(bill, input.payeeWords);
    const saved = typeof bill.payee_pattern === 'string' ? bill.payee_pattern.trim() : '';
    return kept === saved ? bill : { ...bill, payee_pattern: null };
  });
  for (const bill of bills) {
    if (!isActive(bill)) continue;
    const from = matchFrom(bill, input.today);
    const earliest = reach.get(bill.id) ?? from;
    for (const charge of input.charges) {
      const day = typeof charge.date === 'string' ? charge.date.slice(0, 10) : '';
      if (charge.type !== 'expense' || linked.has(charge.id)) continue;
      if (day === '' || day < (earliest < from ? earliest : from) || day > input.today) continue;
      if (declined.has(slot(bill.id, String(charge.id)))) continue;
      if (!payeeFits(bill, charge)) continue;
      const occurrence = occurrenceNear(bill, day);
      if (occurrence === null) continue;
      // A charge early for a date whose period has not begun waits for it (periodBegun).
      const begun = periodBegun(bill, occurrence, input.today);
      // Before matchFrom, a charge is only for a date autopay's payment still holds the expense of.
      if (day < from && !holdsExpense(paymentAt.get(slot(bill.id, occurrence)))) continue;
      const apart = Math.abs(daysFrom(occurrence, day));
      const amount = baseAmountOf(charge);
      const amountFit = amountFits(bill, amount);
      if (!amountFit && !mayBeTheBills(bill, charge, amount)) continue;
      const accountFits =
        bill.account_id === null ||
        bill.account_id === undefined ||
        charge.account_id === null ||
        charge.account_id === undefined ||
        bill.account_id === charge.account_id;
      (begun ? candidates : waiting).push({
        bill,
        occurrence,
        charge,
        day,
        amount,
        apart,
        off: Math.abs(amount - Math.abs(Number(bill.amount) || 0)),
        fits: accountFits && amountFit,
        accountFits,
        amountFits: amountFit,
        sameAccount:
          bill.account_id === null ||
          bill.account_id === undefined ||
          bill.account_id === charge.account_id,
        payment: paymentAt.get(slot(bill.id, occurrence)),
      });
    }
  }

  // Every date and charge that fit, best first (nearest the date, then the nearer amount, then the
  // older transaction): the best pair left links, and its date and its charge are taken, until no
  // pair is left. A charge two dates still open fit equally well links to neither, and each asks.
  const takesCharge = (c: Candidate) =>
    c.fits &&
    (c.payment === undefined ||
      (c.payment.kind === 'outside' && c.payment.transaction_id === null) ||
      (c.payment.kind === 'autopay' && c.payment.transaction_id !== null && c.sameAccount));
  // A charge whose best date has not begun waits for it: it is neither linked nor asked about. A
  // bill whose date was open took it, though it fit the waiting date as well (two gym bills, one
  // due the 28th and one the 1st: the 30 December charge went to the 28th).
  const asGood = (a: Candidate, b: Candidate) =>
    a.apart < b.apart || (a.apart === b.apart && a.off <= b.off + 0.005);
  const blocked = new Set<number>();
  for (const w of waiting) {
    if (!takesCharge(w)) continue;
    const rivals = candidates.filter((c) => c.charge.id === w.charge.id && takesCharge(c));
    if (rivals.every((c) => asGood(w, c))) blocked.add(w.charge.id);
  }
  const open = candidates.filter((c) => !blocked.has(c.charge.id));
  candidates.length = 0;
  candidates.push(...open);
  const ranked = candidates
    .filter(takesCharge)
    .sort(
      (a, b) => better(a, b) || a.occurrence.localeCompare(b.occurrence) || a.bill.id - b.bill.id
    );
  const byCharge = new Map<number, Candidate[]>();
  for (const c of ranked) {
    const list = byCharge.get(c.charge.id) ?? [];
    list.push(c);
    byCharge.set(c.charge.id, list);
  }
  const result: MatchResult = { links: [], takeovers: [], checks: [] };
  const used = new Set<number>();
  const tied = new Set<number>();
  const settled = new Set<string>();
  const picks: Candidate[] = [];
  for (const pick of ranked) {
    const key = slot(pick.bill.id, pick.occurrence);
    if (settled.has(key) || used.has(pick.charge.id) || tied.has(pick.charge.id)) continue;
    // Two candidates for one charge are two bills': a bill's windows never overlap.
    const rival = byCharge
      .get(pick.charge.id)!
      .some(
        (c) =>
          c.bill.id !== pick.bill.id &&
          !settled.has(slot(c.bill.id, c.occurrence)) &&
          sameFit(c, pick)
      );
    if (rival) {
      tied.add(pick.charge.id);
      continue;
    }
    used.add(pick.charge.id);
    settled.add(key);
    picks.push(pick);
  }
  // Oldest date first, as they are listed.
  picks.sort((a, b) => a.occurrence.localeCompare(b.occurrence) || a.bill.id - b.bill.id);
  for (const pick of picks) {
    const pattern =
      typeof pick.bill.payee_pattern === 'string' ? pick.bill.payee_pattern.trim() : '';
    const row: MatchedPayment = {
      bill_id: pick.bill.id,
      occurrence: pick.occurrence,
      transaction_id: pick.charge.id,
      amount: pick.amount,
      paid_date: paidDateFor(pick.bill, pick.occurrence, pick.day, input.today),
      by_payee_pattern: pattern !== '' && !namesBillByWords(pick.bill.name, pick.charge) ? 1 : 0,
    };
    if (pick.payment === undefined) result.links.push(row);
    else if (pick.payment.kind === 'autopay') {
      result.takeovers.push({
        ...row,
        payment_id: pick.payment.id,
        payment_kind: 'autopay',
        expense_id: pick.payment.transaction_id,
      });
    } else {
      result.takeovers.push({
        ...row,
        payment_id: pick.payment.id,
        payment_kind: 'outside',
        expense_id: null,
      });
    }
  }

  const slots = new Map<string, Candidate[]>();
  for (const c of candidates) {
    const key = slot(c.bill.id, c.occurrence);
    const list = slots.get(key) ?? [];
    list.push(c);
    slots.set(key, list);
  }
  const ordered = [...slots.entries()].sort(
    ([, a], [, b]) => a[0].occurrence.localeCompare(b[0].occurrence) || a[0].bill.id - b[0].bill.id
  );

  // What is left asks, once for each date: a date with no payment about the best charge for it, a
  // date the app recorded an expense for (by hand, or by autopay for a charge that does not fit)
  // about the bank's charge.
  for (const [key, list] of ordered) {
    if (settled.has(key)) continue;
    const open = list.filter((c) => !used.has(c.charge.id));
    const payment = list[0].payment;
    let pick: Candidate | undefined;
    let reason: CheckReason;
    if (payment === undefined) {
      pick = open.sort(better)[0];
      if (!pick) continue;
      // A charge whose amount fits is asked about only for why it did not link.
      if (tied.has(pick.charge.id)) reason = 'tie';
      else if (!pick.accountFits) reason = 'account';
      else if (!pick.amountFits) reason = 'amount';
      else continue;
    } else if (payment.kind === 'recorded' || payment.kind === 'autopay') {
      pick = open.sort(better)[0];
      if (!pick) continue;
      reason = 'replaces';
    } else {
      continue;
    }
    const check: PaymentCheck = {
      bill_id: pick.bill.id,
      occurrence: pick.occurrence,
      transaction_id: pick.charge.id,
      reason,
      amount: pick.amount,
      expected: Math.abs(Number(pick.bill.amount) || 0),
    };
    if (reason === 'replaces' && payment !== undefined) {
      check.payment_id = payment.id;
      check.paid_date = payment.paid_date;
      check.payment_kind = payment.kind === 'autopay' ? 'autopay' : 'recorded';
    }
    result.checks.push(check);
  }
  return result;
}

/** One of a bill's payments as forgetting its payee reads it: the row and the charge it holds. */
export interface PaymentWithCharge extends ReplacedPayment {
  id: number;
  /** Whether only the payee words found its charge when the matcher linked it (migration 0055). */
  by_payee_pattern?: unknown;
  /** What the charge says about who it paid; null when the charge is gone. */
  charge: PayeeTexts | null;
}

/** A payment forgetting the payee takes back, and the payment it gives back. */
export interface ForgottenPayment {
  id: number;
  transaction_id: number;
  /**
   * The payment the charge took the place of (shared/billPayments.ts paymentBehind): one made
   * outside the app, or autopay's, which comes back with its expense written again. Null: the
   * row goes.
   */
  behind: { kind: 'outside' | 'autopay'; amount: number; paid_date: string } | null;
}

/**
 * What POST /api/bills/:id/forget-payee takes back, in both runtimes: the payments the matcher
 * made (`matched`) because only the payee words found their charge (by_payee_pattern, set when it
 * linked them). A link the scan made and the person undid a second later had already let the Bills
 * page pay the bill's dates with the wrong payee's charges. The row records it, rather than this
 * reading the bill's name now: a bill renamed after its old name found its charges lost those
 * payments. A charge the person linked (`confirmed`) stays, and so does one the bill's name finds
 * now, which the matcher would link again by name. Each one taken back gives back the payment it
 * replaced (paymentBehind: one made outside the app, or autopay's with its expense), if any, and is
 * "Not this one" for the bill from then on.
 */
export function paymentsToForget(
  bill: { name: string },
  rows: readonly PaymentWithCharge[]
): ForgottenPayment[] {
  return rows
    .filter(
      (row): row is PaymentWithCharge & { transaction_id: number } =>
        row.kind === 'matched' &&
        row.transaction_id !== null &&
        (row.by_payee_pattern === 1 || row.by_payee_pattern === true) &&
        !(row.charge !== null && namesBillByWords(bill.name, row.charge))
    )
    .map((row) => ({
      id: row.id,
      transaction_id: row.transaction_id,
      behind: paymentBehind(row),
    }));
}
