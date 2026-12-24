/**
 * A loan's payment history: the shapes both runtimes store and answer (worker migration 0070,
 * IndexedDB v26) and the shapes the matcher reads (match.ts). Pure types and constants.
 *
 * loan_payments
 *   One row per installment, extra payment, fee, interim interest, insurance premium or payout the
 *   person linked to a loan: the transaction that paid it (none when it was paid another way), the
 *   due date it pays, its role, the amount that counts, who found it and the run it was linked in.
 *   A transaction sits in loan_payments or bill_payments, never in both, and pays one loan. One
 *   charge can pay two installments in a row: two rows name it, one per due date.
 *
 * loan_match_decisions
 *   A transaction the person said is not this loan's ("Not this loan"): the matcher neither offers
 *   it nor asks about it again.
 *
 * Linking writes these rows only. It never changes a transaction's amount, type or category, so
 * taking a run back is a delete of that run's rows.
 */

/** What a linked payment is to the loan. */
export const LOAN_PAYMENT_ROLES = [
  'installment',
  'extra',
  'fee',
  'interim',
  'insurance',
  'payout',
] as const;
export type LoanPaymentRole = (typeof LOAN_PAYMENT_ROLES)[number];

/** Who found a linked payment: the matcher's proposal, or the person picking it. */
export const LOAN_PAYMENT_FINDERS = ['matcher', 'person'] as const;
export type LoanPaymentFinder = (typeof LOAN_PAYMENT_FINDERS)[number];

/** How far from a due date a payment to the loan's payee can pay it. */
export const PAYEE_WINDOW_DAYS = 15;
/** How late a payment to the loan's payee can be for an open due date before it. */
export const LATE_DAYS = 62;
/** Under this share of an installment a payment is none of it (a fee). */
export const INSTALLMENT_LEAST = 0.25;
/** Over this share of an installment a payment is more than it (an extra payment). */
export const INSTALLMENT_MOST = 1.5;
/** Kuna to the euro, the fixed conversion rate of 1 January 2023. */
export const KUNA_PER_EURO = 7.5345;

/** A loan_payments row as both runtimes store and answer it. */
export interface LoanPaymentRecord {
  id: number;
  profile_id: number;
  loan_id: number;
  /** Null when it was paid another way. */
  transaction_id: number | null;
  /** YYYY-MM-DD: the due date it pays, or the day an extra payment, fee or payout was due. */
  due_date: string;
  role: LoanPaymentRole;
  /** What counts toward the loan, in the base currency, to the cent. */
  amount: number;
  found_by: LoanPaymentFinder;
  run_id: string;
  created_at: string;
}

/** A loan_match_decisions row. */
export interface LoanMatchDecisionRecord {
  id: number;
  profile_id: number;
  loan_id: number;
  transaction_id: number;
  created_at: string;
}

/** A transaction as the matcher reads it. */
export interface HistoryCharge {
  id: number;
  /** YYYY-MM-DD, or a date with a time part: the first ten characters are its day. */
  date: string;
  type: string;
  description?: string | null;
  beneficiary?: string | null;
  payor?: string | null;
  amount: number;
  amount_local?: number | null;
  currency?: string | null;
  account_id?: number | null;
  category_id?: number | null;
}

/** A bill payment of the loan's own bill (bills.loan_id), as the matcher reads it. */
export interface HistoryBillPayment {
  id: number;
  occurrence: string;
  paid_date: string;
  transaction_id: number | null;
  amount: number;
}

/** A link already stored, of either table, placed on the loan's due dates. */
export interface LinkedPayment {
  /** 'loan' for a loan_payments row, 'bill' for a payment of the loan's bill. */
  source: 'loan' | 'bill';
  /** The row's id in its own table. */
  id: number;
  transaction_id: number | null;
  /** The plan's due date it pays: its own, or the nearest one when the plan's day moved since. */
  due_date: string;
  /** The date the row was linked for (a bill payment's occurrence), as stored. */
  stored_due_date: string;
  role: LoanPaymentRole;
  /**
   * What counts: the transaction's own amount as it stands now (an edit since shows), its share
   * when one charge pays two installments, and the stored amount when it was paid another way.
   */
  amount: number;
  /** The transaction as it stands now; null when it was paid another way. */
  charge: ProposedLink['charge'] | null;
  /** The loan_payments run it was linked in; null for a bill payment. */
  run_id: string | null;
  /** When its run was linked, as stored (UTC); null for a bill payment. */
  created_at: string | null;
  /**
   * An extra payment or a fee the plan does not have on its day (within PAYEE_WINDOW_DAYS), as a
   * question's `add_to_plan`: the review offers "Add to the plan" beside it until the plan has it.
   */
  add_to_plan: boolean;
}

/** A transaction the matcher offers for a due date or a role. */
export interface ProposedLink {
  transaction_id: number;
  due_date: string;
  role: LoanPaymentRole;
  /** What counts toward the loan: the charge's amount, or its share of one charge for two. */
  amount: number;
  /** The charge's own day, amount and text, for the review to show. */
  charge: {
    date: string;
    amount: number;
    text: string;
    type: string;
    account_id: number | null;
    /** Its category, for the review to name ("2 payments in Housing"). */
    category_id: number | null;
  };
}

/** One installment due so far, on the plan or before or after it. */
export interface DueInstallment {
  due_date: string;
  /** The loan's plan's month number (1 for the first payment); null for a month off the plan. */
  month: number | null;
  /** What the plan expects; null for a month off the plan. */
  expected: number | null;
  /** Before the profile's first transaction: the app holds no charge that could have paid it. */
  before_history: boolean;
}

/**
 * The tiers of the approved design (audit 6.0.1, section 6):
 *   A  the payee and the plan: ticked in the list.
 *   B  the payee and the day, another amount: asked, a run of three or more as one group.
 *   C  the plan only, or the payee as a transfer or from another account: asked, never ticked.
 *   D  the payee, and an amount that fits an extra payment, fee, interim interest, insurance or
 *      payout: offered in that role, with "Add it to the plan?" when the plan has none.
 */
export type MatchTier = 'A' | 'B' | 'C' | 'D';

/** What a question asks. */
export type QuestionKind =
  /** B: installments in a row at amounts the plan does not have. */
  | 'amount'
  /** B: two charges that add up to one installment. */
  | 'split'
  /** B: one charge for two installments in a row. */
  | 'double'
  /** B: a charge of the payee near a due date that fits nothing else. */
  | 'unplaced'
  /** C: the plan's amount and day, from another payee. */
  | 'schedule-only'
  /** C: the payee and the plan, kept as a transfer. */
  | 'transfer'
  /** C: the payee and the plan, from another account than the linked payments'. */
  | 'account'
  /** C: some of the payee's words and the plan: the bank's text changed. */
  | 'payee'
  /** C: in the category the linked payments share, near a due date. */
  | 'category'
  /** C: two or three charges that together are one installment. */
  | 'sum'
  /** D: an extra payment, fee, interim interest, insurance premium or payout. */
  | 'role';

/** A question for the person: one group, answered with one press. */
export interface MatchQuestion {
  /** Stable while the data stands: the kind, the first due date and the charges. */
  key: string;
  tier: Exclude<MatchTier, 'A'>;
  kind: QuestionKind;
  /** The answer it suggests: link these. */
  links: ProposedLink[];
  /** What was paid each month, when it is one amount; else null, and the range says it. */
  amount: number | null;
  amount_min: number;
  amount_max: number;
  /** The plan's amount, when it is one; null when it varies or the months are off the plan. */
  expected: number | null;
  /** The first and last due dates it covers, and how many. */
  from: string;
  to: string;
  months: number;
  /** The bank's texts of its charges. */
  texts: string[];
  /** D: the plan has no such payment, so the review offers to add it. */
  add_to_plan: boolean;
}

/** What GET /api/loans/:id/history answers. Reads only: nothing is written to propose it. */
export interface LoanHistoryProposal {
  loan_id: number;
  /** The person's date it was worked out on. */
  today: string;
  /** Every installment due so far, oldest first. */
  due: DueInstallment[];
  /** The plan's first installment after today; null once the plan has ended. */
  next: { due_date: string; expected: number } | null;
  /** What is linked already, in either table. */
  linked: LinkedPayment[];
  /** Tier A: ticked, linked with one press. */
  found: ProposedLink[];
  /** Tiers B, C and D: one question per group. */
  questions: MatchQuestion[];
  /** Due dates nothing pays and nothing is offered for, oldest first. */
  not_found: string[];
  counts: {
    /** Installments due so far. */
    due: number;
    /** Due installments paid by a stored link. */
    linked: number;
    /** Due installments a tier A link pays. */
    found: number;
    /** Due installments a question is about. */
    asked: number;
    /** Due installments nothing pays and nothing is offered for. */
    not_found: number;
  };
}
