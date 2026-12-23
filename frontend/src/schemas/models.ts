// Import the Zod JIT-disable config BEFORE this module's schema definitions:
// the JIT capability probe (a CSP unsafe-eval violation) fires at schema-
// DEFINITION time, so it must be configured first — and a module's imports
// always evaluate before its body, making this chunk-order-independent.
import '../core/zodConfig'
import { z } from 'zod'
import { storedAccountType } from '../../../shared/accountSchema'

export const ProfileSchema = z.object({
  id: z.number(),
  name: z.string(),
  created_at: z.string(),
  household_id: z.number().nullable().optional(),
  visibility: z.string().optional(),
  is_owner: z
    .boolean()
    .or(z.number().transform((n) => !!n))
    .optional(),
  household_name: z.string().nullable().optional(),
  currency: z.string().nullable().optional(),
})

export const CategorySchema = z.object({
  id: z.number(),
  name: z.string(),
  color: z.string(),
  icon: z.string(),
  // 'account' is used by the importer for Means-of-Payment / transfer-target rows; accept it so
  // the whole /categories list never fails validation on a single odd type.
  type: z.enum(['income', 'expense', 'transfer', 'account']),
  parent_id: z.number().nullable(),
  tax_deductible: z.boolean().or(z.number().transform((n) => !!n)),
  // When true, transactions in this category stay out of income/expense totals and charts by
  // default while leaving account balances untouched (migration 0042).
  exclude_from_totals: z
    .boolean()
    .or(z.number().transform((n) => !!n))
    .optional()
    .default(false),
  // When true, rows in this category are tracked in Who owes whom (migration 0050).
  holds_loans: z
    .boolean()
    .or(z.number().transform((n) => !!n))
    .optional()
    .default(false),
  // What the category holds (shared/guidance/kinds.ts). A plain string, not an enum of the kinds:
  // a kind a later build adds must not fail the whole list here, as an account type once did.
  // Code that goes by kinds reads them through `effectiveKind`, which ignores one it lacks.
  kind: z.string().nullable().optional(),
  // 1 or 0 in D1 once the person says whether it is needed every month; null while the kind decides.
  essential: z
    .boolean()
    .or(z.number().transform((n) => !!n))
    .nullable()
    .optional(),
  created_at: z.string(),
  profile_id: z.number(),
  parent_name: z.string().nullable().optional(),
})

export const AccountSchema = z.object({
  id: z.number(),
  name: z.string(),
  bank_name: z.string().optional().nullable(),
  // Any string: one type this build does not have (a later build's, or one an API client stored)
  // failed the whole list. It is kept as it is and shows as a plain account (core/accountTypes.ts);
  // a type v4 renamed reads as the one that replaced it.
  type: z.string().transform(storedAccountType),
  currency: z.string(),
  balance: z.number(),
  notes: z.string().optional().nullable(),
  profile_id: z.number(),
  starting_balance: z.number().optional().nullable(),
  starting_date: z.string().optional().nullable(),
  // A credit card's limit or a Giro account's overdraft, and the yearly rate on money owed
  // (migration 0037). Null for none given; a local row from before them has neither key.
  credit_limit: z.number().optional().nullable(),
  credit_rate: z.number().optional().nullable(),
})

export const TransactionSchema = z.object({
  id: z.number(),
  description: z.string(),
  amount: z.number(),
  date: z.string(),
  beneficiary: z.string(),
  payor: z.string(),
  category_id: z.number().nullable(),
  currency: z.string(),
  amount_local: z.number().nullable(),
  exchange_rate: z.number(),
  // Backend also supports 'deduction' (see backend validators); accept it so the
  // transactions list doesn't hard-fail zod parsing on such rows. Currency is a
  // free-form TEXT column (imports/restores can hold any code), hence z.string().
  type: z.enum(['income', 'expense', 'transfer', 'deduction']),
  notes: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
  profile_id: z.number(),
  account_id: z.number().nullable().optional(),
  transfer_account_id: z.number().nullable().optional(),
  category_name: z.string().optional().nullable(),
  category_color: z.string().optional().nullable(),
  reconciled: z
    .boolean()
    .or(z.number().transform((n) => !!n))
    .optional(),
  means_of_payment: z.string().optional().nullable(),
  tags: z.array(z.object({ id: z.number(), name: z.string(), color: z.string() })).optional(),
  receipt_id: z.number().nullable().optional(),
  receipt_name: z.string().optional().nullable(),
  transfer_group_id: z.string().nullable().optional(),
  transfer_role: z.string().nullable().optional(),
  source_count: z.number().optional(),
  // The lines joined to a payment the person added (shared/joinedLines.ts).
  joined_lines: z
    .array(
      z.object({
        source_id: z.number(),
        date: z.string(),
        description: z.string(),
        amount: z.number(),
        currency: z.string(),
        label: z.enum(['Bank line', 'Sheet row']),
      })
    )
    .optional(),
  transfer_date: z.string().nullable().optional(),
  import_id: z.string().nullable().optional(),
  person_id: z.number().nullable().optional(),
  person_name: z.string().nullable().optional(),
  loan_role: z.enum(['lent', 'borrowed', 'repaid']).nullable().optional(),
  // A forgive row ("Forgive the rest" on a person) names the person whose loan it closes.
  forgives_person_id: z.number().nullable().optional(),
  category_holds_loans: z
    .boolean()
    .or(z.number().transform((n) => !!n))
    .optional(),
})

export const BudgetSchema = z.object({
  id: z.number(),
  category_id: z.number(),
  amount: z.number(),
  period: z.enum(['monthly', 'weekly', 'yearly']),
  start_date: z.string(),
  end_date: z.string().nullable(),
  created_at: z.string(),
  profile_id: z.number(),
  // Rollover fields must be listed here or Zod strips them from every fetched budget
  // (ApiClient.request returns schema.parse(rawData)). The worker persists
  // rollover_enabled as 0/1, so accept a coercible boolean.
  rollover_enabled: z
    .boolean()
    .or(z.number().transform((n) => !!n))
    .optional(),
  rollover_amount: z.number().optional().default(0),
  rollover_used: z.number().optional().default(0),
})

export const SavingsGoalSchema = z.object({
  id: z.number(),
  name: z.string(),
  target_amount: z.number(),
  current_amount: z.number(),
  deadline: z.string().nullable(),
  notes: z.string().optional().nullable(),
  created_at: z.string(),
  profile_id: z.number(),
})

export const LoanSchema = z.object({
  id: z.number(),
  name: z.string(),
  principal: z.number(),
  interest_rate: z.number(),
  start_date: z.string(),
  term_months: z.number(),
  created_at: z.string(),
  profile_id: z.number(),
  // Only the single-loan route carries these; the list route omits them, so both are optional
  // and a plain z.object would otherwise strip them on the way through.
  rate_periods: z
    .array(
      z.object({
        rate: z.number(),
        start_month: z.number(),
        end_month: z.number().nullable(),
      })
    )
    .optional(),
  prepayments: z.array(z.object({ month: z.number(), amount: z.number() })).optional(),
})

export const BillSchema = z.object({
  id: z.number(),
  name: z.string(),
  amount: z.number(),
  due_date: z.string(),
  category_id: z.number().nullable(),
  recurring: z.boolean().or(z.number().transform((n) => !!n)),
  last_paid_date: z.string().nullable(),
  next_due_date: z.string().nullable(),
  profile_id: z.number(),
  // Both runtimes list these; the circles read them for the yearly bills (shared/guidance/facts.ts).
  // Optional, so a row from before them still parses, and listed so z.object keeps them.
  frequency: z.string().nullable().optional(),
  is_active: z.number().or(z.boolean()).nullable().optional(),
  type: z.string().nullable().optional(),
  // What the payments matcher reads (shared/billMatcher.ts): the payee's words, and the range an
  // amount that varies stays in.
  payee_pattern: z.string().nullable().optional(),
  // The saved words name no payee on the profile's rows (shared/payeeWords.ts): read as none.
  payee_words_inert: z.boolean().or(z.number()).optional(),
  amount_min: z.number().nullable().optional(),
  amount_max: z.number().nullable().optional(),
  // The last due date autopay recorded (shared/billAutopay.ts), or none.
  autopay_through: z.string().nullable().optional(),
  // The day a paused bill was resumed (shared/billMissed.ts), or none.
  resumed_on: z.string().nullable().optional(),
  // The loan a loan payment pays (migration 0057), or none.
  loan_id: z.number().nullable().optional(),
  // A date gone by with no payment, or one the import hasn't reached (shared/billMissed.ts).
  missed_payment: z
    .object({
      state: z.enum(['missed', 'waiting']),
      occurrence: z.string(),
      misses: z.number(),
      since: z.string().nullable(),
      imports: z.boolean(),
    })
    .nullable()
    .optional(),
})

export const SettingsSchema = z.record(z.string(), z.unknown())

// Helper for generic fallback: z.any() but typecasted to generic
export const GenericSchema = z.any()
