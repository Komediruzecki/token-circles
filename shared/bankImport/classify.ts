/**
 * Bank statement import — shared classification.
 *
 * Adapters parse their bank-specific format into a `RawTxn` (a signed amount, as
 * seen from the target account, plus text) and run it through `buildTxn`, which
 * applies the shared transfer + category logic to produce a `CanonicalTxn`.
 * Keeping this here means every bank gets identical transfer/category semantics.
 */
import { classifyCategory } from '../categoryClassifier';
import { categorize, FALLBACK_CATEGORY } from './categoryRules';
import { isOwnKeyword } from './ownKeywords';
import { isTransfer, resolveCounterpart } from './transferRules';
import type { MatchFilter } from './categoryRules';
import type { CanonicalTxn, TransformContext } from './types';

export interface RawTxn {
  date: string;
  /** Signed amount from the target account's view: negative = out, positive = in. */
  amount: number;
  currency: string;
  description: string;
  /** Extra text (payee/counterparty) used for categorization + counterpart lookup. */
  counterparty?: string;
  beneficiary?: string;
  payor?: string;
  notes?: string;
  /** Force transfer regardless of keywords (e.g. Revolut Type = Topup/Transfer). */
  forceTransfer?: boolean;
  /**
   * A signature of the ORIGINAL statement row (full timestamps, balance, fee, …),
   * used for within-batch duplicate detection: the same transaction in two
   * overlapping statements matches, unlike by the coarse canonical row, whose
   * date is only yyyy-mm-dd. Two payments of one day can still share it where the
   * bank gives neither a time nor a balance (`uniqueLine`).
   */
  dedupKey?: string;
  /** No two bookings share this line (CanonicalTxn.uniqueLine). */
  uniqueLine?: boolean;
  /** The statement line the row was read from (CanonicalTxn.sourceLine). */
  sourceLine?: string[];
}

/** Scope the raw-row dedup signature to the statement's account. */
function dedupKeyOf(raw: RawTxn, ctx: TransformContext): string | undefined {
  return raw.dedupKey ? `${ctx.targetAccount}${raw.dedupKey}` : undefined;
}

export function buildTxn(raw: RawTxn, ctx: TransformContext): CanonicalTxn {
  const text = [raw.description, raw.counterparty].filter(Boolean).join(' ');
  const looksTransfer = raw.forceTransfer === true || isTransfer(text, ctx.transferRules);

  if (looksTransfer) {
    const counterpart = resolveCounterpart(text, ctx.transferRules);
    if (counterpart && counterpart.toLowerCase() !== ctx.targetAccount.toLowerCase()) {
      return transferTxn(raw, ctx, counterpart);
    }
    // Transfer suspected but the counterpart account is unknown. Import as signed
    // income/expense so the one account we do know stays balanced, and flag it in
    // notes for the user to reclassify.
    const note = [raw.notes, "Possible transfer: the other account wasn't found."]
      .filter(Boolean)
      .join(' | ');
    return incomeExpense(raw, ctx, note);
  }

  return incomeExpense(raw, ctx, raw.notes);
}

/**
 * A two-sided transfer between the target account and `counterpart`. Direction is taken
 * from the amount's sign as seen from the target account: negative → money leaves the
 * target (target = source), positive → money enters the target (target = destination).
 * The app's execute links means_of_payment → account_id (source) and the account-named
 * category → transfer_account_id (destination). Exported for adapters whose files name
 * the other account outright (YNAB's "Transfer : <account>" payee), so no rule guesses it.
 */
export function transferTxn(raw: RawTxn, ctx: TransformContext, counterpart: string): CanonicalTxn {
  const outbound = raw.amount < 0;
  return {
    date: raw.date,
    type: 'Transfer',
    meansOfPayment: outbound ? ctx.targetAccount : counterpart,
    category: outbound ? counterpart : ctx.targetAccount,
    amount: Math.abs(raw.amount),
    currency: raw.currency,
    description: raw.description,
    beneficiary: raw.beneficiary,
    payor: raw.payor,
    notes: raw.notes,
    dedupKey: dedupKeyOf(raw, ctx),
    uniqueLine: raw.uniqueLine,
    sourceLine: raw.sourceLine,
  };
}

const fold = (name: string): string => name.trim().toLowerCase();

/**
 * Whether `name` is a category only money coming in goes under: an income category of the space
 * with no expense category of that name, or, where the space has no category of that name, a name
 * the keyword guess reads as income (shared/categoryClassifier.ts). An import files an expense row
 * under the expense category of its name and makes one if there is none
 * (shared/importCategories.ts), so an expense given such a name made a spending twin of an income
 * category: every card payment the old 'plaća' keyword caught inside 'PLAĆANJE' went into an
 * expense category named Salary.
 *
 * Money coming in is not held to the same rule: an income row under a spending category is money
 * back, a refund kept with what it refunds (shared/importCategories.ts).
 */
export function isIncomeOnlyCategory(
  name: string,
  categories: TransformContext['categories'] = []
): boolean {
  const key = fold(name);
  if (!key) return false;
  const types = new Set(
    categories.filter((category) => fold(category.name) === key).map((category) => category.type)
  );
  if (types.has('income') || types.has('expense')) {
    return types.has('income') && !types.has('expense');
  }
  if (types.size > 0) return false;
  return classifyCategory(name) === 'income';
}

/**
 * What a keyword may give an expense: no category only income goes under, unless the person added
 * the keyword (ownKeywords.ts). An expense there can be right, such as company money, but only
 * they can say so. On a match it refuses, the next best rule applies, and with none the fallback.
 *
 * Only the guess is limited: a category a person picks, or a sheet gives, never passes through
 * here.
 */
export function expenseKeywordFilter(categories: TransformContext['categories']): MatchFilter {
  return (category, keyword) =>
    !isIncomeOnlyCategory(category, categories) || isOwnKeyword(keyword);
}

function incomeExpense(raw: RawTxn, ctx: TransformContext, notes?: string): CanonicalTxn {
  const type: CanonicalTxn['type'] = raw.amount < 0 ? 'Expense' : 'Income';
  const accept = type === 'Expense' ? expenseKeywordFilter(ctx.categories) : undefined;
  // '' when no rule matches, so the row's record can tell a rule's guess from the fallback.
  const categoryGuess = categorize([raw.description, raw.counterparty], ctx.categoryRules, {
    categoryNames: ctx.categoryNames,
    accept,
    fallback: '',
  });
  return {
    date: raw.date,
    type,
    meansOfPayment: ctx.targetAccount,
    category: categoryGuess || FALLBACK_CATEGORY,
    categoryGuess,
    amount: Math.abs(raw.amount),
    currency: raw.currency,
    description: raw.description,
    beneficiary: raw.beneficiary,
    payor: raw.payor,
    notes,
    dedupKey: dedupKeyOf(raw, ctx),
    uniqueLine: raw.uniqueLine,
    sourceLine: raw.sourceLine,
  };
}
