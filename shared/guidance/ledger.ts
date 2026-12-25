/**
 * The seven circles as Progress lists them: a status line over the list, and one row per circle
 * with the person's own figure (design.md section 1, circles part 2). Pure: the placement and the
 * facts come from circles.ts and facts.ts, and the money formatter is passed in, as the advice's
 * is, so the words are the same in both storage modes and in a test.
 *
 * **Rounding never shows a check as met early**:
 *
 * - A share of a target is floored while the check is not met, so it never reads 100%; a met one
 *   rounds.
 * - A gap is rounded up to the next whole unit, so "€0 to go" never shows beside a check not met.
 * - Months floor to one decimal ("2.9"); days floor to whole days, 30 to a month.
 * - Nothing marked as needed every month (a cushion of Infinity) has words of its own.
 */
import { formatFixed, formatList, formatPercent } from '../i18n/format';
import { DAYS_IN_A_MONTH } from '../orientation';
import { FIRST_CUSHION_MONTHS, SOLID_CUSHION_MONTHS, SORTED_SHARE, unreadOf } from './circles';
import { CIRCLE_LINES, CIRCLE_NAMES, LEDGER, PILLS } from './circles.messages';
import { QUESTIONS } from './questions.messages';
import type { Check, CheckId, CircleNumber, CirclePlace, Placement } from './circles';
import type { Debt, GuidanceFacts } from './facts';

export { CIRCLE_LINES, PILLS } from './circles.messages';

/** How the ledger writes an amount: whole units in the app's format ("€1,000"). */
export interface LedgerWords {
  money: (amount: number) => string;
}

/** The names of `LEDGER.here`, which says each circle's place in words. */
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh'] as const;

export type RowState = 'reached' | 'current' | 'later';

/** One circle's row. */
export interface LedgerRow {
  circle: CircleNumber;
  name: string;
  /** guidance.md 5.4's one-liner. */
  line: string;
  state: RowState;
  pill: string;
  /** The person's own figure; null where there is none to show yet. */
  key: string | null;
  detail: string | null;
  /** How far the ring is drawn, 0 to 1; null when the figure is not known. */
  measure: number | null;
  /** Circle 1 short of a year: the months on file, drawn as twelve segments. */
  months: number | null;
  /** The row link's name: the glyph is hidden, so this carries it. */
  label: string;
}

/** The lines over the rows. */
export interface LedgerStatus {
  /** "Circle 4 of 7"; "For now: 7 of 12 months" before a year is on file; "All seven reached". */
  meta: string;
  /** "You're in the fourth circle: Solid ground." */
  line: string;
  /** What stands between the person and the circle they are in, or why it is not known yet. */
  sub: string | null;
  /** Under the rows, until three months give averages: "Your figures appear once ...". */
  waiting: string | null;
}

/** Floored to one decimal: 2.96 is 2.9. */
export const flooredMonths = (months: number): number => Math.floor(months * 10) / 10;

/** The same, written: "2.9", and "3" for 3.0. */
export function monthsText(months: number): string {
  const floored = flooredMonths(months);
  return formatFixed(floored, Number.isInteger(floored) ? 0 : 1);
}

/** A share of a target in percent: floored and below 100 while not met, rounded once met. */
export function shareOf(value: number, target: number, met: boolean): number {
  if (!(target > 0)) return met ? 100 : 0;
  const share = (value / target) * 100;
  return met ? Math.round(share) : Math.max(0, Math.min(99, Math.floor(share)));
}

/**
 * What the catch-alls hold of the spending (`catchAlls`, facts.ts), for a line that would call it
 * sorted: "Other holds 41% of spending", in whole percent and never 0% while they hold any. Null
 * while none holds any.
 */
export function catchAllsHeld(
  facts: GuidanceFacts
): { count: number; said: { names: string; held: string } } | null {
  const held = facts.catchAlls.filter((one) => one.share > 0);
  if (held.length === 0) return null;
  const share = held.reduce((sum, one) => sum + one.share, 0);
  return {
    count: held.length,
    said: {
      names: formatList(held.map((one) => one.name)),
      held: formatPercent(Math.min(100, Math.max(1, Math.round(share)))),
    },
  };
}

/** A share that can pass its target many times over, as written: "2638%". */
const shareText = (percent: number): string => formatPercent(percent, { useGrouping: false });

/** A gap in whole units, rounded up, never below 1 while there is one. */
export function gapOf(target: number, value: number): number {
  return Math.max(1, Math.ceil(target - value));
}

/** A rate as written: "19.9%", "4%". */
export const rateText = (rate: number): string =>
  formatPercent(Math.round(rate * 100) / 100, { maximumFractionDigits: 2, useGrouping: false });

const checkOf = (place: CirclePlace, id: CheckId): Check | undefined =>
  place.checks.find((check) => check.id === id);

const stateOf = (place: CirclePlace, placement: Placement): RowState =>
  place.reached ? 'reached' : place.circle === placement.current ? 'current' : 'later';

/** The first debt at the line or above, as the debt check names it. */
export function firstExpensive(facts: GuidanceFacts): Debt | undefined {
  return facts.debts.find((debt) => debt.expensive === true);
}

/** What a debt is called: its own name, else what it is. */
export function debtName(debt: Debt): string {
  if (debt.name) return debt.name;
  if (debt.kind === 'loan') return LEDGER.aLoan;
  return debt.kind === 'card' ? LEDGER.aCard : LEDGER.anOverdraft;
}

/** For a figure that reads the accounts or the portfolio while that did not load. */
export const unreadKey = (facts: GuidanceFacts): string => LEDGER.unread(unreadOf(facts));

/** The cushion rows' figure when the cushion cannot be counted, or null when it can. */
function cushionUnknown(facts: GuidanceFacts): string | null {
  if (!facts.accountsKnown) return unreadKey(facts);
  if (facts.liquid === null) return LEDGER.noAccount;
  return null;
}

function clearPicture(facts: GuidanceFacts, place: CirclePlace, state: RowState) {
  const months = facts.monthsInYear;
  const sorted = checkOf(place, 'sorted');
  const share = facts.sortedShare;
  const said =
    share === null
      ? null
      : formatPercent(shareOf(share, 100, sorted?.met === true && share >= 100));
  // Spending under Other has a category but says nothing about what it is (review M1): the line
  // says how much Other holds instead of calling it sorted, and what the circle asks is its check's.
  const other = catchAllsHeld(facts);
  const sortedLine = (its: string): string => {
    if (other !== null) {
      return share !== null && share >= 100
        ? LEDGER.allButOther(other.count, other.said)
        : LEDGER.someButOther(other.count, { ...other.said, share: its });
    }
    // "Needed" is what a month costs elsewhere (review M9): this says what the circle asks.
    return state === 'current'
      ? LEDGER.sortedAsks({ share: its, asked: formatPercent(SORTED_SHARE) })
      : LEDGER.sorted({ share: its });
  };
  return {
    key: LEDGER.monthsOnFile({ n: Math.min(months, 12) }),
    detail: said === null ? null : sortedLine(said),
    measure: months < 12 ? months / 12 : share === null ? null : Math.min(1, share / SORTED_SHARE),
    months: months < 12 ? months : null,
  };
}

function payingYourWay(facts: GuidanceFacts, place: CirclePlace, words: LedgerWords) {
  const check = checkOf(place, 'own-income');
  const { ownIncome, spending, income } = facts;
  if (ownIncome === null || spending === null || !(spending > 0)) {
    return { key: null, detail: null, measure: null };
  }
  const viaInvested = check?.via === 'work-optional';
  const support = income !== null ? income - ownIncome : 0;
  const month = {
    cameIn: words.money(Math.round(income ?? ownIncome)),
    wentOut: words.money(Math.round(spending)),
  };
  let detail = LEDGER.inAndOut(month);
  if (viaInvested) detail = LEDGER.inAndOutInvested(month);
  else if (support >= 0.5) {
    detail = LEDGER.inAndOutSupport({ ...month, support: words.money(Math.round(support)) });
  } else if (check?.met === false && month.cameIn === month.wentOut) {
    // Two figures that read the same beside a check not met: the gap says it instead.
    detail = LEDGER.shortAMonth({ gap: words.money(gapOf(spending, ownIncome)) });
  }
  return {
    key: LEDGER.ownIncome({
      share: shareText(shareOf(Math.max(0, ownIncome), spending, ownIncome >= spending)),
    }),
    detail,
    measure: Math.max(0, Math.min(1, ownIncome / spending)),
  };
}

function breathingRoom(facts: GuidanceFacts, place: CirclePlace, words: LedgerWords) {
  const check = checkOf(place, 'first-cushion');
  const unknown = cushionUnknown(facts);
  if (unknown !== null && check?.met !== true) return { key: unknown, detail: null, measure: null };
  const months = facts.cushionMonths;
  if (months === null) return { key: null, detail: null, measure: null };
  if (months === Infinity) return { key: LEDGER.nothingNeeded, detail: null, measure: 1 };
  const key =
    months < 1
      ? LEDGER.daysOfEssentials(Math.floor(months * DAYS_IN_A_MONTH))
      : LEDGER.monthsOfEssentials(flooredMonths(months), { n: monthsText(months) });
  return {
    key,
    detail: reachDetail(facts, words, check?.met === false),
    measure: Math.max(0, Math.min(1, months / FIRST_CUSHION_MONTHS)),
  };
}

/**
 * "{liquid} you can reach, against {essentials} needed a month.", or the gap to a month while the
 * check is not met and the two would read the same.
 */
function reachDetail(facts: GuidanceFacts, words: LedgerWords, notMet: boolean): string | null {
  if (facts.liquid === null) return null;
  const spent = facts.unsure.all && facts.spending !== null;
  const of = spent ? 'spending' : 'essentials';
  const month = spent ? facts.spending : facts.essentials;
  if (month === null) return null;
  const reach = words.money(Math.round(facts.liquid));
  const against = words.money(Math.round(month));
  if (notMet && reach === against) {
    return LEDGER.shortOfAMonth(of, { gap: words.money(gapOf(month, facts.liquid)) });
  }
  return LEDGER.reach(of, { liquid: reach, month: against });
}

/**
 * Solid ground's debt sentence: the first debt at the line, or what the check waits on.
 * Met, it says nothing: the circle's line beside it already says "no debt at 10% or more".
 */
export function debtSentence(facts: GuidanceFacts, place: CirclePlace): string | null {
  const check = checkOf(place, 'no-expensive-debt');
  if (!check) return null;
  if (check.met === true) return null;
  if (check.unknown === 'unread') return LEDGER.debtUnread;
  const debt = firstExpensive(facts);
  if (!debt) return null;
  return debt.rate === null
    ? LEDGER.debtFirstNoRate({ debt: debtName(debt) })
    : LEDGER.debtFirst({ debt: debtName(debt), rate: rateText(debt.rate) });
}

function solidGround(facts: GuidanceFacts, place: CirclePlace, words: LedgerWords) {
  const check = checkOf(place, 'solid-cushion');
  const sentences: string[] = [];
  const debt = debtSentence(facts, place);
  if (debt) sentences.push(debt);
  if (facts.yearlyBills) {
    sentences.push(
      LEDGER.yearlyBills({ amount: words.money(Math.ceil(facts.yearlyBills.perMonth)) })
    );
  }
  const detail = sentences.length > 0 ? sentences.join(' ') : null;
  const unknown = cushionUnknown(facts);
  if (unknown !== null && check?.met !== true) return { key: unknown, detail, measure: null };
  const months = facts.cushionMonths;
  if (months === null || facts.essentials === null || facts.liquid === null) {
    return { key: null, detail, measure: null };
  }
  if (months === Infinity) return { key: LEDGER.nothingNeeded, detail, measure: 1 };
  // Where the cushion stands, not the gap to three months: Your next step and the check say that.
  const key =
    check?.met === true
      ? LEDGER.putBy(flooredMonths(months), { n: monthsText(months) })
      : LEDGER.putByOfThree({ n: monthsText(months) });
  return { key, detail, measure: Math.max(0, Math.min(1, months / SOLID_CUSHION_MONTHS)) };
}

/** "{value} of {target}: {pct}%", or the target alone at zero. */
function towards(check: Check | undefined, words: LedgerWords, atZero: (target: string) => string) {
  if (!check || check.target === null || check.value === null) return null;
  const target = words.money(Math.round(check.target));
  if (!(check.value > 0)) return { key: atZero(target), measure: 0 };
  const met = check.met === true;
  const value = words.money(Math.round(check.value));
  const share = shareText(shareOf(check.value, check.target, met));
  return {
    // Never "€60,000 of €60,000" short of the target: the gap says it.
    key:
      !met && value === target
        ? LEDGER.short({ gap: words.money(gapOf(check.target, check.value)), target, share })
        : LEDGER.some({ value, target, share }),
    measure: Math.max(0, Math.min(1, check.value / check.target)),
  };
}

function roomToChoose(facts: GuidanceFacts, place: CirclePlace, words: LedgerWords) {
  const check = checkOf(place, 'two-years');
  if (check?.unknown === 'unread') return { key: unreadKey(facts), detail: null, measure: null };
  const figure = towards(check, words, (target) => LEDGER.twoYears({ target }));
  return {
    key: figure?.key ?? null,
    detail: figure ? LEDGER.twoYearsCount : null,
    measure: figure?.measure ?? null,
  };
}

function workOptional(facts: GuidanceFacts, place: CirclePlace, words: LedgerWords) {
  const check = checkOf(place, 'work-optional');
  if (check?.unknown === 'unread') return { key: unreadKey(facts), detail: null, measure: null };
  const years = 100 / facts.withdrawalRatePct;
  const figure = towards(check, words, (target) =>
    LEDGER.years(flooredMonths(years), { n: monthsText(years), target })
  );
  return {
    key: figure?.key ?? null,
    detail: figure ? LEDGER.yearsCount({ rate: rateText(facts.withdrawalRatePct) }) : null,
    measure: figure?.measure ?? null,
  };
}

function moreThanEnough(
  facts: GuidanceFacts,
  place: CirclePlace,
  placement: Placement,
  words: LedgerWords
) {
  const check = checkOf(place, 'enough');
  if (facts.enoughPerYear === null) {
    return {
      key: LEDGER.ownNumber,
      detail:
        placement.current === 7 ? QUESTIONS.enough : LEDGER.askedLater({ circle: CIRCLE_NAMES[6] }),
      measure: null,
    };
  }
  if (check?.unknown === 'unread') return { key: unreadKey(facts), detail: null, measure: null };
  const figure = towards(check, words, (target) => LEDGER.ownNumberIs({ target }));
  return {
    key: figure?.key ?? null,
    detail: LEDGER.enoughYear({ amount: words.money(Math.round(facts.enoughPerYear)) }),
    measure: figure?.measure ?? null,
  };
}

/** The seven rows, in order. */
export function ledgerRows(
  placement: Placement,
  facts: GuidanceFacts,
  words: LedgerWords
): LedgerRow[] {
  return placement.circles.map((place) => {
    const state = stateOf(place, placement);
    const name = CIRCLE_NAMES[place.circle];
    const line = CIRCLE_LINES[place.circle];
    let figure: { key: string | null; detail: string | null; measure: number | null };
    let months: number | null = null;
    if (place.circle === 1) {
      const first = clearPicture(facts, place, state);
      figure = first;
      months = first.months;
    } else if (!facts.averaged) {
      // Before three months, rows 2 to 7 have no figures: one line under the rows says so.
      figure = { key: null, detail: null, measure: null };
    } else if (place.circle === 2) figure = payingYourWay(facts, place, words);
    else if (place.circle === 3) figure = breathingRoom(facts, place, words);
    else if (place.circle === 4) figure = solidGround(facts, place, words);
    else if (place.circle === 5) figure = roomToChoose(facts, place, words);
    else if (place.circle === 6) figure = workOptional(facts, place, words);
    else figure = moreThanEnough(facts, place, placement, words);
    const pill = PILLS[state];
    return {
      circle: place.circle,
      name,
      line,
      state,
      pill,
      key: figure.key,
      detail: figure.detail,
      measure: figure.measure,
      months,
      label:
        figure.key === null
          ? LEDGER.labelLine({ name, state: pill, line })
          : LEDGER.label({ name, state: pill, figure: figure.key }),
    };
  });
}

/** The phrase for the gap to a circle's first unmet required check (sub-line rule d). */
function gapPhrase(check: Check, facts: GuidanceFacts, words: LedgerWords): string | null {
  const { value, target } = check;
  const gap = (asked: number, there: number) => words.money(gapOf(asked, there));
  switch (check.id) {
    case 'sorted':
      return value === null
        ? null
        : LEDGER.toSort({
            share: formatPercent(shareOf(value, 100, false)),
            circle: CIRCLE_NAMES[1],
            asked: formatPercent(SORTED_SHARE),
          });
    case 'own-income':
      return value === null || target === null
        ? null
        : LEDGER.shortAMonth({ gap: gap(target, value) });
    case 'first-cushion':
      return facts.essentials === null || facts.liquid === null
        ? null
        : LEDGER.toAMonth({ gap: gap(FIRST_CUSHION_MONTHS * facts.essentials, facts.liquid) });
    case 'no-expensive-debt':
      return LEDGER.debtsFirst(facts.debts.filter((debt) => debt.expensive === true).length);
    case 'solid-cushion':
      return facts.essentials === null || facts.liquid === null
        ? null
        : LEDGER.toThreeMonths({
            gap: gap(SOLID_CUSHION_MONTHS * facts.essentials, facts.liquid),
          });
    case 'two-years':
      return value === null || target === null
        ? null
        : LEDGER.toTwoYears({ gap: gap(target, value) });
    case 'work-optional':
      return value === null || target === null
        ? null
        : LEDGER.toTarget({
            gap: gap(target, value),
            target: words.money(Math.round(target)),
            rate: rateText(facts.withdrawalRatePct),
          });
    case 'enough':
      return value === null || target === null
        ? null
        : LEDGER.toOwnNumber({
            gap: gap(target, value),
            target: words.money(Math.round(target)),
          });
    default:
      return null;
  }
}

/** Whether a check not known waits on the person's answer, rather than on an account. */
export function waitsOnAnswer(check: Check): boolean {
  return (
    check.unknown === 'not-on-file' &&
    (check.id === 'enough' || check.id === 'free-money' || check.id === 'yearly-bills')
  );
}

/** The divider's meta, the "You're in" line, the sub-line, and the line under the rows. */
export function ledgerStatus(
  placement: Placement,
  facts: GuidanceFacts,
  words: LedgerWords
): LedgerStatus {
  const current = placement.current;
  const months = facts.months.length;
  const waiting = facts.averaged
    ? null
    : // Finished months, this month left out, beside a year on file that counts it (review M10).
      LEDGER.waiting(months === 1 ? 'one' : months === 2 ? 'two' : 'none');
  if (current === null) {
    return {
      meta: LEDGER.allReached,
      line: LEDGER.allReachedLine,
      sub: null,
      waiting,
    };
  }
  const place = placement.circles[current - 1];
  const line = LEDGER.here(ORDINALS[current - 1], { circle: CIRCLE_NAMES[current] });
  const meta = facts.firm
    ? LEDGER.place({ n: current })
    : LEDGER.forNow({ n: Math.min(facts.monthsInYear, 12) });
  return { meta, line, sub: subLine(place, facts, words), waiting };
}

function subLine(place: CirclePlace, facts: GuidanceFacts, words: LedgerWords): string | null {
  if (!facts.firm) {
    return LEDGER.notFirm;
  }
  const required = place.checks.filter((check) => check.required);
  if (required.some((check) => check.unknown === 'unread')) {
    return LEDGER.checksUnread(unreadOf(facts));
  }
  const answers = required.filter(waitsOnAnswer).length;
  if (answers > 0) return LEDGER.answersAwaited(answers);
  if (required.some((check) => check.unknown === 'not-on-file') && facts.liquid === null) {
    return LEDGER.nothingInReach;
  }
  const first = required.find((check) => check.met === false);
  return first ? gapPhrase(first, facts, words) : null;
}
