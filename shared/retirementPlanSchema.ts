/**
 * The retirement plan (the planner's assumptions), as the Retirement page, the local-first router
 * and the Worker accept it on a save: `PUT /api/retirement/settings`, or `PATCH` for some of it.
 *
 * Reading a stored plan stays forgiving (`normalizeSettings` in ./retirementSettings.ts): a row an
 * older version wrote has to keep working. A save used to go through the same function, so what a
 * person typed was changed without a word on the way in:
 *
 * - A number outside its range was moved to the nearest end: a life expectancy of 30 was saved as
 *   40, inflation of -1 % as 0 %, a withdrawal rate of 0 % as 0.1 %.
 * - A lifestyle costing nothing was dropped, and a spending period whose end came before its start
 *   lost its end and became ongoing.
 * - A third decimal was rounded away, a share of the portfolio to a whole percent, and a blank name
 *   became "Lifestyle 2" or "Asset 3".
 * - A value it could not read at all was replaced by the default.
 *
 * Now a save checks every value against the same ranges and refuses what does not fit, at the
 * field, in words: a row's field is named `<list>.<index>.<field>`, as the form names it. A value
 * that fits is stored exactly as `normalizeSettings` would store it, so a plan read back and saved
 * unchanged always passes. A value left out (or null) takes its default, as it always has.
 */
import { isMonth, monthOrdinal } from './retirement';
import { RETIREMENT_PLAN_MESSAGES } from './retirement.messages';
import { normalizeSettings } from './retirementSettings';
import { asNumber } from './fieldReaders';
import type { Checked, FieldErrors } from './refusal';
import type { PlanChange, RetirementSettings } from './retirementSettings';

export { RETIREMENT_PLAN_MESSAGES } from './retirement.messages';

const M = RETIREMENT_PLAN_MESSAGES;

type Raw = Record<string, unknown>;

/** Left out, or sent as null: the field takes its default. */
const unset = (raw: unknown): boolean => raw === undefined || raw === null;

const asRaw = (value: unknown): Raw =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : {};

interface NumberRule {
  min: number;
  max: number;
  /** Whole numbers only. */
  whole?: boolean;
  /** Above `min`, not at it. */
  aboveMin?: boolean;
  /** What it is refused with, read when it is. */
  message: keyof typeof M;
}

/**
 * Whether `raw` fits `rule`: a number (or a string that is one) within the range, with at most two
 * decimal places, or a whole one. The words for why not, or null when it fits.
 */
function numberProblem(raw: unknown, rule: NumberRule): string | null {
  const value = asNumber(raw);
  if (value === null) return M[rule.message];
  if (value < rule.min || value > rule.max || (rule.aboveMin && value === rule.min)) {
    return M[rule.message];
  }
  if (rule.whole) return Number.isInteger(value) ? null : M[rule.message];
  return Math.round(value * 100) / 100 === value ? null : M.cents;
}

const RULES: Record<string, NumberRule> = {
  lifeExpectancyAge: { min: 40, max: 120, whole: true, message: 'lifeExpectancyAge' },
  netWorth: { min: -1e12, max: 1e12, message: 'netWorth' },
  monthlyContribution: { min: -1e9, max: 1e9, message: 'monthlyContribution' },
  monthlyIncome: { min: 0, max: 1e9, message: 'monthlyIncome' },
  monthlyExpenses: { min: 0, max: 1e9, message: 'monthlyExpenses' },
  annualRaisePct: { min: -50, max: 100, message: 'annualRaisePct' },
  annualReturnPct: { min: -50, max: 50, message: 'annualReturnPct' },
  annualInflationPct: { min: 0, max: 50, message: 'annualInflationPct' },
  safeWithdrawalRatePct: { min: 0.1, max: 20, message: 'safeWithdrawalRatePct' },
};

const STEP_AMOUNT: NumberRule = { min: 0, max: 1e9, message: 'stepAmount' };
const PERIOD_AMOUNT: NumberRule = { min: -1e9, max: 1e9, message: 'periodAmount' };
const ASSET_WEIGHT: NumberRule = { min: 0, max: 100, whole: true, message: 'assetWeight' };
const ASSET_RETURN: NumberRule = { min: -50, max: 50, message: 'assetReturn' };
const LIFESTYLE_SPEND: NumberRule = {
  min: 0,
  max: 1e9,
  aboveMin: true,
  message: 'lifestyleSpend',
};

/** A yes or no as the plan stores it: true or false, or the words. */
const isFlag = (raw: unknown): boolean =>
  typeof raw === 'boolean' || raw === 'true' || raw === 'false';

/** A month written `YYYY-MM`. */
const isMonthText = (raw: unknown): raw is string => typeof raw === 'string' && isMonth(raw);

/** A name: left out takes the default, but one sent must say something. */
const nameProblem = (raw: unknown, message: string): string | null =>
  unset(raw) || (typeof raw === 'string' && raw.trim() !== '') ? null : message;

/** Checks every row of the list `name`, or says it is not a list. */
function checkRows(
  body: Raw,
  name: string,
  fields: FieldErrors,
  row: (raw: Raw, mark: (field: string, message: string) => void) => void
): void {
  const raw = body[name];
  if (unset(raw)) return;
  if (!Array.isArray(raw)) {
    fields[name] = M.list;
    return;
  }
  raw.forEach((item, index) => {
    row(asRaw(item), (field, message) => {
      fields[`${name}.${index}.${field}`] = message;
    });
  });
}

/**
 * A plan to save: every value that is sent fits its range, or why not. The value is the plan as
 * `normalizeSettings` stores it, which for a plan that passes changes nothing a person typed: it
 * fills in what was left out, orders the pay steps and spending periods by month, and gives each
 * lifestyle an id of its own.
 */
export function checkRetirementPlan(body: unknown): Checked<RetirementSettings> {
  const plan = asRaw(body);
  const fields: FieldErrors = {};

  if (!unset(plan.mode) && plan.mode !== 'simple' && plan.mode !== 'advanced') {
    fields.mode = M.mode;
  }
  for (const flag of ['adjustForInflation', 'useAllocation']) {
    if (!unset(plan[flag]) && !isFlag(plan[flag])) fields[flag] = M.flag;
  }
  if (!unset(plan.birthMonth) && plan.birthMonth !== '' && !isMonthText(plan.birthMonth)) {
    fields.birthMonth = M.birthMonth;
  }
  for (const [field, rule] of Object.entries(RULES)) {
    if (unset(plan[field])) continue;
    const problem = numberProblem(plan[field], rule);
    if (problem) fields[field] = problem;
  }

  checkRows(plan, 'incomeSteps', fields, (step, mark) => {
    if (!isMonthText(step.fromMonth)) mark('fromMonth', M.stepMonth);
    const amount = unset(step.monthlyAmount)
      ? null
      : numberProblem(step.monthlyAmount, STEP_AMOUNT);
    if (amount) mark('monthlyAmount', amount);
  });

  checkRows(plan, 'expensePeriods', fields, (period, mark) => {
    const from = isMonthText(period.fromMonth) ? period.fromMonth : null;
    if (!from) mark('fromMonth', M.periodMonth);
    const to = period.toMonth;
    if (!unset(to) && to !== '') {
      if (!isMonthText(to)) mark('toMonth', M.periodEnd);
      else if (from && monthOrdinal(to) < monthOrdinal(from)) mark('toMonth', M.periodEnd);
    }
    const amount = unset(period.monthlyAmount)
      ? null
      : numberProblem(period.monthlyAmount, PERIOD_AMOUNT);
    if (amount) mark('monthlyAmount', amount);
  });

  checkRows(plan, 'allocation', fields, (slice, mark) => {
    const name = nameProblem(slice.label, M.assetName);
    if (name) mark('label', name);
    const weight = unset(slice.weightPct) ? null : numberProblem(slice.weightPct, ASSET_WEIGHT);
    if (weight) mark('weightPct', weight);
    const rate = unset(slice.annualReturnPct)
      ? null
      : numberProblem(slice.annualReturnPct, ASSET_RETURN);
    if (rate) mark('annualReturnPct', rate);
    if (!unset(slice.erodesWithInflation) && !isFlag(slice.erodesWithInflation)) {
      mark('erodesWithInflation', M.flag);
    }
  });

  checkRows(plan, 'lifestyles', fields, (lifestyle, mark) => {
    const name = nameProblem(lifestyle.label, M.lifestyleName);
    if (name) mark('label', name);
    const spend = numberProblem(lifestyle.monthlySpendToday, LIFESTYLE_SPEND);
    if (spend) mark('monthlySpendToday', spend);
  });

  return Object.keys(fields).length > 0
    ? { ok: false, fields }
    : { ok: true, value: normalizeSettings(plan) };
}

/**
 * A change to some of a plan's figures: `PATCH /api/retirement/settings`. Each figure it names is
 * checked as a whole plan checks it, and null puts it back to "not set", so it follows the person's
 * data again. What it does not name, or no plan has, is left out.
 */
export function checkPlanChange(body: unknown): Checked<PlanChange> {
  const checked = checkRetirementPlan(body);
  if (!checked.ok) return checked;
  const change: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(checked.value)) {
    const sent = asRaw(body)[field];
    if (sent !== undefined) change[field] = sent === null ? null : value;
  }
  return { ok: true, value: change as PlanChange };
}
