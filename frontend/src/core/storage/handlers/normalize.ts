/**
 * Response normalizers for the serverless (IndexedDB) handlers.
 *
 * The ApiClient validates every response against the schemas in src/schemas/models.ts.
 * Rows written by older seed/import code can miss now-required fields (categories without
 * icon/parent_id/created_at, transactions without beneficiary/payor/exchange_rate, budgets,
 * goals and loans without created_at, bills without last_paid_date/next_due_date) or hold
 * legacy enum values (account type 'checking', renamed to 'giro' in v4). Without these
 * defaults every list call on such data fails zod validation — which is exactly how demo
 * mode broke. Normalizing at the read boundary fixes existing installs; the demo seeder
 * writes complete rows for new ones.
 */

import { storedAccountType } from '../../../../../shared/accountSchema'

type Row = Record<string, unknown>

// v4 renamed account types (checking→giro, investment/retirement→ib); existing IndexedDB rows
// seeded by older builds may still hold the legacy values (LEGACY_ACCOUNT_TYPES, which
// storedAccountType and the account rules read the same way).

/**
 * Categories made through the local `POST /api/categories` before it wrote complete rows hold the
 * form's body as sent: no `tax_deductible`, and `icon: null` when the icon was left blank. Either
 * one failed CategorySchema, and one such row failed every `api.getCategories()` over its profile.
 *
 * A row from before categories had a kind has neither `kind` nor `essential`; it reads as the
 * Worker's NULLs do, so the app goes by its name (shared/guidance/kinds.ts).
 */
export function normalizeCategory<T>(cat: T): T {
  const row = cat as Row
  return {
    ...row,
    icon: row.icon ?? '',
    parent_id: row.parent_id ?? null,
    created_at: row.created_at ?? '',
    tax_deductible: row.tax_deductible ?? false,
    exclude_from_totals: Boolean(row.exclude_from_totals),
    holds_loans: Boolean(row.holds_loans),
    kind: row.kind ?? null,
    essential: row.essential ?? null,
  } as T
}

export function normalizeAccount<T>(acct: T): T {
  // A row stored before migration 0037 has no limit or rate: none, as the Worker answers. One
  // stored before 0075 counts in net worth, as the Worker's column default has it.
  const a: Row = {
    notes: '',
    credit_limit: null,
    credit_rate: null,
    in_net_worth: 1,
    ...(acct as Row),
  }
  // A type v4 renamed reads as the one that replaced it; any other is kept as it is, one this
  // build does not have included (the pages show it as a plain account).
  a.type = storedAccountType(a.type)
  return a as T
}

export function normalizeTransaction<T>(tx: T): T {
  const row = tx as Row
  return {
    beneficiary: '',
    payor: '',
    notes: '',
    amount_local: null,
    exchange_rate: 1,
    person_id: null,
    loan_role: null,
    created_at: '',
    updated_at: '',
    ...row,
  } as T
}

/*
 * Budgets, goals, loans and bills. A Worker row has every D1 column, holding a value, its default
 * or NULL, so their schemas require these keys. Rows the demo seed and the local handlers wrote
 * before they filled them in lack them, and zod rejects an absent key even where it accepts null.
 */

export function normalizeBudget<T>(budget: T): T {
  return { end_date: null, created_at: '', ...(budget as Row) } as T
}

export function normalizeSavingsGoal<T>(goal: T): T {
  const g = goal as Row
  // The Goals form sends `target_date`, and the Worker stores it as `deadline`. Local goals
  // created before the handler did the same hold the date under `target_date` only.
  return { current_amount: 0, deadline: g.target_date || null, created_at: '', ...g } as T
}

/**
 * A loan as the Worker answers it: every column there. The bank's terms (migration 0066) are empty
 * on a loan saved before them, and so are its net worth answer and property (migration 0075). An extra payment saved without a day has no `paid_on` here, where
 * the Worker's row has it empty: both read as none.
 */
export function normalizeLoan<T>(loan: T): T {
  return {
    created_at: '',
    repayment_type: null,
    residual_amount: null,
    interest_method: null,
    bank_rounding: null,
    payout_date: null,
    interest_only_months: null,
    // Migration 0075: a loan saved before it is not answered yet, and names no property.
    in_net_worth: null,
    property_account_id: null,
    ...(loan as Row),
  } as T
}

export function normalizeBill<T>(bill: T): T {
  return {
    category_id: null,
    last_paid_date: null,
    next_due_date: null,
    // The latest payment, kept so it can be undone: none until the bill is marked paid, as the
    // Worker's NULL columns (migration 0053) say.
    payment_transaction_id: null,
    payment_wrote_transaction: null,
    payment_previous_paid_date: null,
    // What the payments matcher reads (migration 0055): none until the bill learns or is given one.
    payee_pattern: null,
    amount_min: null,
    amount_max: null,
    // The last date autopay recorded (migration 0056): none until it records one.
    autopay_through: null,
    // The loan it pays (migration 0057): none for a bill that is not a loan payment.
    loan_id: null,
    // The day it was resumed after a pause (migration 0058): none until it is.
    resumed_on: null,
    ...(bill as Row),
    // Whether the saved payee words name no payee (migration 0068), answered as the Worker answers
    // it: true or false, whatever the record keeps.
    payee_words_inert:
      (bill as Row).payee_words_inert === 1 || (bill as Row).payee_words_inert === true,
  } as T
}
