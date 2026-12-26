/**
 * The cash flow chart on Analytics (Flow & Heatmap): where a period's money came from and where it
 * went, for the days its figures count.
 *
 * Both runtimes answer `GET /api/analytics/cash-flow?from&to` with `cashFlowReply`: income and
 * spending by category, summed in cents, so the categories add up to the totals beside them and
 * those equal Income and Expenses in the page's figures (the same rows, the same filters).
 *
 * `cashFlowSides` turns a reply into the chart's two sides, and the two always hold the same total,
 * the larger of income and spending:
 *
 * - Spending above income: the left side gets "From savings", the difference.
 * - No income at all: "From savings" is the whole left side.
 * - Income above spending: the right side gets "Kept", the difference.
 *
 * It used to draw income as tall as spending in an overspent month, "Income €0" as a full bar in a
 * month with no income, and fixed a drawing 264 high whatever it held, so three sources with one
 * large one ran off its bottom. Small sources and categories now fold into one "N more" row.
 */

import { CASH_FLOW } from './cashFlow.messages';

/** The name both runtimes answer for the entries without a category. The page calls them its own way. */
export const UNCATEGORISED_NAME = 'Uncategorized';

/** A side with more items than this folds them, so it shows this many rows at most. */
export const FLOW_FOLD_ABOVE = 7;
/** An item under this share of the total folds, when at least two do. */
export const FLOW_SMALL_SHARE = 0.03;

/** One sum from a runtime's query: a type, a category's name (null for none) and its cents. */
export interface CashFlowGroup {
  type: 'income' | 'expense';
  name: string | null;
  cents: number;
}

export interface CashFlowCategory {
  name: string;
  amount: number;
  /** Entries with no category, or with one their profile no longer has. */
  uncategorised?: true;
}

export interface CashFlowReply {
  income: number;
  expense: number;
  incomeCategories: CashFlowCategory[];
  expenseCategories: CashFlowCategory[];
}

const toAmount = (cents: number) => cents / 100;
const toCentsExact = (amount: number) => Math.round(amount * 100);

/**
 * The reply from summed groups. Groups of one type and one name add up (two profiles of a
 * household each with Groceries are one Groceries); entries with no category are one
 * "Uncategorized", kept apart from a category someone named that. Largest first, then by name.
 */
export function cashFlowReply(groups: readonly CashFlowGroup[]): CashFlowReply {
  const sums = new Map<
    string,
    { type: CashFlowGroup['type']; name: string | null; cents: number }
  >();
  for (const g of groups) {
    const key = `${g.type}\u0000${g.name === null ? '\u0001' : g.name}`;
    const at = sums.get(key);
    if (at) at.cents += Math.round(g.cents);
    else sums.set(key, { type: g.type, name: g.name, cents: Math.round(g.cents) });
  }
  const side = (type: CashFlowGroup['type']) => {
    const rows = [...sums.values()]
      .filter((s) => s.type === type && s.cents > 0)
      .map((s) => ({ name: s.name ?? UNCATEGORISED_NAME, cents: s.cents, none: s.name === null }))
      .sort((a, b) => b.cents - a.cents || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    return {
      cents: rows.reduce((t, r) => t + r.cents, 0),
      list: rows.map((r): CashFlowCategory =>
        r.none
          ? { name: r.name, amount: toAmount(r.cents), uncategorised: true }
          : { name: r.name, amount: toAmount(r.cents) }
      ),
    };
  };
  const income = side('income');
  const expense = side('expense');
  return {
    income: toAmount(income.cents),
    expense: toAmount(expense.cents),
    incomeCategories: income.list,
    expenseCategories: expense.list,
  };
}

/**
 * Whether any category's sum has cents. The chart then writes cents on every amount, "€900.00"
 * beside "€96.40", and on none when all are whole: one card, one form. Asked of the categories and
 * not of the totals, since cents can cancel out there while the rows still show them.
 */
export function cashFlowHasCents(reply: CashFlowReply): boolean {
  return [...reply.incomeCategories, ...reply.expenseCategories].some(
    (c) => toCentsExact(c.amount) % 100 !== 0
  );
}

export type FlowItemKind = 'category' | 'uncategorised' | 'savings' | 'kept' | 'more';

export interface FlowItem {
  /** Stable within its side: the category's name, or the kind for the rows the chart adds. */
  key: string;
  kind: FlowItemKind;
  /** A category's own name, or what the page calls the row, in the language it is worked out in. */
  name: string;
  cents: number;
  amount: number;
  /** Of the side's total, 0 to 1. Both sides have the same total. */
  share: number;
  /** For "N more": the items it holds. */
  folded?: FlowItem[];
}

export interface FlowSides {
  incomeCents: number;
  expenseCents: number;
  /** The larger of the two: what each side adds up to. */
  totalCents: number;
  /** Where it came from: income by category, then From savings when spending is higher. */
  left: FlowItem[];
  /** Where it went: spending by category, then Kept when income is higher. */
  right: FlowItem[];
  noIncome: boolean;
}

export interface FlowSidesOptions {
  /** Show every source, with nothing folded. */
  openLeft?: boolean;
  /** Show every category, with nothing folded. */
  openRight?: boolean;
}

/** A side's categories, with the small ones and those past the row limit folded into one. */
function foldSide(items: FlowItem[], open: boolean, totalCents: number): FlowItem[] {
  if (open || items.length < 2) return items;
  let from = items.length > FLOW_FOLD_ABOVE ? FLOW_FOLD_ABOVE - 1 : items.length;
  const small = items.findIndex((i, at) => at > 0 && i.share < FLOW_SMALL_SHARE);
  if (small > 0) from = Math.min(from, small);
  if (items.length - from < 2) return items;
  const folded = items.slice(from);
  const cents = folded.reduce((t, i) => t + i.cents, 0);
  return [
    ...items.slice(0, from),
    {
      key: 'more',
      kind: 'more',
      name: CASH_FLOW.more({ n: String(folded.length) }),
      cents,
      amount: toAmount(cents),
      share: totalCents > 0 ? cents / totalCents : 0,
      folded,
    },
  ];
}

export function cashFlowSides(reply: CashFlowReply, options: FlowSidesOptions = {}): FlowSides {
  const item = (c: CashFlowCategory, totalCents: number): FlowItem => {
    const cents = toCentsExact(c.amount);
    return {
      key: c.uncategorised ? 'uncategorised' : `category:${c.name}`,
      kind: c.uncategorised ? 'uncategorised' : 'category',
      name: c.uncategorised ? CASH_FLOW.uncategorised : c.name,
      cents,
      amount: toAmount(cents),
      share: totalCents > 0 ? cents / totalCents : 0,
    };
  };
  const incomeCents = reply.incomeCategories.reduce((t, c) => t + toCentsExact(c.amount), 0);
  const expenseCents = reply.expenseCategories.reduce((t, c) => t + toCentsExact(c.amount), 0);
  const totalCents = Math.max(incomeCents, expenseCents);
  const extra = (kind: 'savings' | 'kept', cents: number): FlowItem => ({
    key: kind,
    kind,
    name: kind === 'savings' ? CASH_FLOW.fromSavings : CASH_FLOW.kept,
    cents,
    amount: toAmount(cents),
    share: totalCents > 0 ? cents / totalCents : 0,
  });
  const left = foldSide(
    reply.incomeCategories.map((c) => item(c, totalCents)),
    options.openLeft === true,
    totalCents
  );
  const right = foldSide(
    reply.expenseCategories.map((c) => item(c, totalCents)),
    options.openRight === true,
    totalCents
  );
  if (expenseCents > incomeCents) left.push(extra('savings', expenseCents - incomeCents));
  if (incomeCents > expenseCents) right.push(extra('kept', incomeCents - expenseCents));
  return { incomeCents, expenseCents, totalCents, left, right, noIncome: incomeCents === 0 };
}
