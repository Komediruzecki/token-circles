/**
 * One circle, opened (design.md 1.8, circles part 2): what it checks, in the method's order, and the
 * person's numbers behind them. Pure, with the money formatter passed in, as the ledger's is.
 *
 * A check is met, not yet met, or not known yet; one not known says what it waits on. The words
 * use the person's own numbers only, rounded as the ledger rounds them (ledger.ts): a check not
 * met never reads as met.
 */
import { formatDate } from '../dateFormat';
import { targetFromSpend } from '../retirement';
import { TRACKED_MONTH_MIN_TRANSACTIONS } from '../trackedMonths';
import {
  CIRCLE_NAMES,
  FULL_CUSHION_MONTHS,
  ROOM_TO_CHOOSE_YEARS,
  SOLID_CUSHION_MONTHS,
  SORTED_SHARE,
  unreadOf,
} from './circles';
import { formatPercent } from '../i18n/format';
import { LEDGER } from './circles.messages';
import { CIRCLE_VIEW } from './circleView.messages';
import { catchAllsHeld, debtName, gapOf, rateText, shareOf, unreadKey } from './ledger';
import { yearlyWhy } from './nextStep';
import { freeMoneyQuestion } from './questions';
import type { FreeMoneyAnswer } from './answers';
import type { Check, CheckId, CircleNumber, CirclePlace } from './circles';
import type { Debt, GuidanceFacts } from './facts';
import type { LedgerWords } from './ledger';
import type { NextStep } from './nextStep';
import type { ArticleId } from '../articles';

/** How many entries make a month count, as the year on file's check says it. */
export const aMonthCounts = (): string => CIRCLE_VIEW.aMonthCounts(TRACKED_MONTH_MIN_TRANSACTIONS);

export type CheckState = 'met' | 'not-yet' | 'not-known';

/** One check, as the circle view lists it. */
export interface CheckRow {
  id: CheckId;
  title: string;
  /** The person's numbers behind it; null where there are none to show. */
  detail: string | null;
  state: CheckState;
  /** For a check not known: what it waits on. */
  waiting: string | null;
  /** "Needed to reach {name}" for a required check. */
  needed: string | null;
  /**
   * The article that explains how the check counts (shared/articles.ts). Left out while Your next
   * step on the same view is about the check: the step links it there.
   */
  article?: ArticleId;
  /** Small print under it: where the check's line comes from. */
  note?: string;
}

/** The checks that wait on an answer, not on the person's data, while they are not known. */
const ASKED: ReadonlySet<CheckId> = new Set([
  'free-money',
  'no-expensive-debt',
  'yearly-bills',
  'enough',
]);

const stateOf = (check: Check): CheckState =>
  check.met === true ? 'met' : check.met === false ? 'not-yet' : 'not-known';

/**
 * How many of its checks a circle needs: "It needs 2 of these, and 3 more are optional.", or,
 * when it needs them all, "It needs this one." and "It needs both of these."
 */
export function checksLine(place: CirclePlace): string {
  const required = place.checks.filter((check) => check.required).length;
  const optional = place.checks.length - required;
  if (optional === 0) {
    if (required === 1) return CIRCLE_VIEW.needsOne;
    return required === 2 ? CIRCLE_VIEW.needsBoth : CIRCLE_VIEW.needsAll(required);
  }
  return CIRCLE_VIEW.needsSome(optional, { required });
}

/** "August 2026" for "2026-08". */
const monthYear = (month: string): string => formatDate(month, 'monthLong');

/** How a free-money answer reads back, in the words of its chip. */
function freeMoneyAnswerText(region: string, answer: FreeMoneyAnswer): string | null {
  const option = freeMoneyQuestion(region)?.options.find((one) => one.answer === answer);
  return option ? CIRCLE_VIEW.yourAnswer({ answer: option.label }) : null;
}

/**
 * The debt check's line. What each debt owes, and at what rate, is on Your numbers' debts, so the
 * line names the debt only; while Your next step is about this check, it says nothing.
 */
function debtDetail(facts: GuidanceFacts, check: Check, here: boolean): string | null {
  if (check.unknown === 'unread') return null;
  if (check.met === false) {
    if (here) return null;
    const debt = facts.debts.find((one) => one.expensive === true);
    if (!debt) return null;
    const named = { debt: debtName(debt) };
    return debt.rate === null ? CIRCLE_VIEW.debtNoRate(named) : CIRCLE_VIEW.debtOver(named);
  }
  if (check.met === null) {
    if (here) return null;
    const card = facts.debts.find((one) => one.expensive === null);
    if (!card) return null;
    const named = { debt: debtName(card) };
    return card.since
      ? CIRCLE_VIEW.cardNew({ ...named, month: monthYear(card.since.slice(0, 7)) })
      : CIRCLE_VIEW.cardFew(named);
  }
  return facts.debts.length === 0 ? CIRCLE_VIEW.noDebts : CIRCLE_VIEW.debtsUnder;
}

/**
 * What a check not known waits on: the accounts or the portfolio read again, an answer (the circle
 * with the own-number question asks it only once it is the current one), or three tracked months.
 */
function waitingOn(
  check: Check,
  facts: GuidanceFacts,
  current: CircleNumber | null
): string | null {
  if (stateOf(check) !== 'not-known') return null;
  if (check.unknown === 'unread') {
    return CIRCLE_VIEW.unread(unreadOf(facts));
  }
  if (check.id === 'enough' && current !== 7) {
    return CIRCLE_VIEW.askedLater({ circle: CIRCLE_NAMES[6] });
  }
  if (ASKED.has(check.id)) return CIRCLE_VIEW.answerAwaited;
  // The averages count finished months, this month left out (review M10).
  return facts.averaged ? null : CIRCLE_VIEW.monthsAwaited;
}

/**
 * The words for one check: what it needs, and the gap while it is not met. The person's inputs are
 * Your numbers', and where the circle stands is the key figure's, so a check does not say them
 * again; while Your next step on the same view is about this check (`here`), the step says the gap.
 */
function rowFor(
  check: Check,
  facts: GuidanceFacts,
  words: LedgerWords,
  current: CircleNumber | null,
  here: boolean
): CheckRow {
  const state = stateOf(check);
  const base = {
    id: check.id,
    state,
    waiting: waitingOn(check, facts, current),
    needed: null as string | null,
  };
  const money = (amount: number) => words.money(Math.round(amount));
  /** "€1,580", the gap, while the check is not met and no step here says it. */
  const gapHere = (target: number | null, value: number | null): { gap: string } | null =>
    target === null || value === null || check.met !== false || here
      ? null
      : { gap: words.money(gapOf(target, value)) };
  const essentials = facts.essentials;
  const liquid = facts.liquid;
  switch (check.id) {
    case 'year-on-file':
      // The months on file are the key figure and Your numbers'.
      return {
        ...base,
        title: CIRCLE_VIEW.yearOnFile,
        // The twelve are the title's and the key figure's ("7 of 12 months on file"). It read "12
        // tracked months of the last 13" beside that twelve (review M8).
        detail: aMonthCounts(),
      };
    case 'sorted': {
      // The share sorted is Your numbers'.
      const share = facts.sortedShare;
      const asked = formatPercent(SORTED_SHARE);
      return {
        ...base,
        title: CIRCLE_VIEW.sorted,
        detail:
          share !== null && check.met === false && !here
            ? CIRCLE_VIEW.sortedNeedsToGo({
                asked,
                share: formatPercent(SORTED_SHARE - shareOf(share, 100, false)),
              })
            : CIRCLE_VIEW.sortedNeeds({ asked }),
      };
    }
    case 'own-income': {
      const short = gapHere(facts.spending, facts.ownIncome ?? facts.income);
      return {
        ...base,
        title: CIRCLE_VIEW.ownIncome,
        // What came in and went out is Your numbers'; the gap is the step's while it is here.
        detail:
          check.via === 'work-optional'
            ? CIRCLE_VIEW.ownIncomeInvested
            : short === null || facts.income === null
              ? null
              : CIRCLE_VIEW.ownIncomeShort(short),
      };
    }
    case 'first-cushion': {
      // A month of essentials is Your numbers' "Needed every month", and the days the key figure:
      // the row says only the gap, while no step here says it.
      let detail: string | null = null;
      if (facts.cushionMonths === Number.POSITIVE_INFINITY) {
        detail = null;
      } else if (facts.cushionMonths !== null && liquid !== null && essentials !== null) {
        const short = gapHere(essentials, liquid);
        detail = short && CIRCLE_VIEW.toGo(short);
      } else if (facts.accountsKnown && liquid === null) {
        detail = CIRCLE_VIEW.noAccount;
      }
      return {
        ...base,
        title: CIRCLE_VIEW.oneMonth,
        detail,
        ...(here ? {} : { article: 'first-cushion' as const }),
      };
    }
    case 'free-money': {
      const question = freeMoneyQuestion(facts.region);
      return {
        ...base,
        title: question?.check ?? CIRCLE_VIEW.freeMoney,
        detail:
          facts.freeMoney === null ? null : freeMoneyAnswerText(facts.region, facts.freeMoney),
      };
    }
    case 'no-expensive-debt':
      return {
        ...base,
        title: CIRCLE_VIEW.noDebt,
        detail: debtDetail(facts, check, here),
        // A debt step beside it says the same; the card's question does not.
        ...(here && check.met === false ? {} : { note: LEDGER.rateNote }),
      };
    case 'yearly-bills':
      return {
        ...base,
        title: CIRCLE_VIEW.yearlyBills,
        // While Your next step asks it here, the step says the same sentence.
        detail: !facts.yearlyBills || here ? null : yearlyWhy(facts, words),
      };
    case 'solid-cushion':
    case 'full-cushion': {
      const solid = check.id === 'solid-cushion';
      const target = solid ? SOLID_CUSHION_MONTHS : FULL_CUSHION_MONTHS;
      // What it needs, in money: the months put by are the key figure, what you can reach and need
      // a month Your numbers'. The gap follows while no step here says it.
      let detail: string | null = null;
      if (facts.cushionMonths === Number.POSITIVE_INFINITY) {
        detail = null;
      } else if (facts.cushionMonths !== null && liquid !== null && essentials !== null) {
        const needs = { amount: money(target * essentials) };
        const short = gapHere(target * essentials, liquid);
        if (check.met === true) {
          detail = solid ? CIRCLE_VIEW.threeMonthsMet(needs) : CIRCLE_VIEW.sixMonthsMet(needs);
        } else if (short) {
          detail = solid
            ? CIRCLE_VIEW.threeMonthsToGo({ ...needs, ...short })
            : CIRCLE_VIEW.sixMonthsToGo({ ...needs, ...short });
        } else {
          detail = solid ? CIRCLE_VIEW.threeMonthsNeeds(needs) : CIRCLE_VIEW.sixMonthsNeeds(needs);
        }
      } else if (facts.accountsKnown && liquid === null) {
        detail = CIRCLE_VIEW.noAccount;
      }
      return {
        ...base,
        title: solid ? CIRCLE_VIEW.threeMonths : CIRCLE_VIEW.sixMonths,
        detail,
      };
    }
    case 'two-years': {
      const short = gapHere(check.target, check.value);
      return {
        ...base,
        title: CIRCLE_VIEW.twoYears,
        // Its value and target are the key figure.
        detail: short ? CIRCLE_VIEW.twoYearsToGo(short) : CIRCLE_VIEW.twoYearsNeeds,
      };
    }
    case 'work-optional': {
      const short = gapHere(check.target, check.value);
      return {
        ...base,
        title: CIRCLE_VIEW.invested,
        // Its value and target are the key figure, the rate Your numbers'.
        detail: short ? CIRCLE_VIEW.investedToGo(short) : CIRCLE_VIEW.investedNeeds,
      };
    }
    case 'enough': {
      const short = gapHere(check.target, check.value);
      return {
        ...base,
        title: CIRCLE_VIEW.ownNumber,
        // Its value and target are the key figure and Your numbers'.
        detail: short && CIRCLE_VIEW.toGo(short),
      };
    }
  }
}

/**
 * The check Your next step is about, when the step shows in `place`'s view: Getting
 * started's import step is the year on file's.
 */
export function stepCheck(step: NextStep, place: CirclePlace): CheckId | null {
  if (step.circle !== place.circle) return null;
  const id = step.id === 'import-year' ? 'year-on-file' : step.id;
  return place.checks.find((check) => check.id === id)?.id ?? null;
}

/**
 * The circle's checks, in the method's order. `current` is the circle being worked on; `step`, the
 * check Your next step on the same view is about (`stepCheck`), whose gap the step says.
 */
export function checkRows(
  place: CirclePlace,
  facts: GuidanceFacts,
  words: LedgerWords,
  current: CircleNumber | null,
  step: CheckId | null = null
): CheckRow[] {
  const name = CIRCLE_NAMES[place.circle];
  return place.checks.map((check) => ({
    ...rowFor(check, facts, words, current, check.id === step),
    needed: check.required ? CIRCLE_VIEW.neededFor({ circle: name }) : null,
  }));
}

/** One of the person's numbers. */
export interface NumberRow {
  label: string;
  value: string;
  /** Under it: what it is made of, or how it is counted. */
  note?: string;
  /** Where it is set, as a link under it. */
  link?: { hash: string; label: string };
  /** The article that explains it (shared/articles.ts), as a link under it. */
  article?: ArticleId;
}

export interface CircleNumbers {
  /** "Averages over August 2025 to July 2026. Balances as of today." */
  lead: string;
  rows: NumberRow[];
}

/** The note on money in reach: where it is. */
function partsNote(facts: GuidanceFacts, words: LedgerWords): string | undefined {
  const parts = facts.liquidParts;
  if (!parts) return undefined;
  const written = (amount: number) => words.money(Math.round(amount));
  const amounts = {
    savings: written(parts.savings),
    current: written(parts.current),
    cash: written(parts.cash),
  };
  const [savings, current, cash] = [parts.savings > 0, parts.current > 0, parts.cash > 0];
  if (savings && current && cash) return CIRCLE_VIEW.parts('all', amounts);
  if (savings && current) return CIRCLE_VIEW.parts('savingsCurrent', amounts);
  if (savings && cash) return CIRCLE_VIEW.parts('savingsCash', amounts);
  if (current && cash) return CIRCLE_VIEW.parts('currentCash', amounts);
  // One part holds it all: its figure is the row's, so it is not said twice. Current accounts
  // still say how they are counted, which the row's figure alone does not.
  return current ? CIRCLE_VIEW.onlyCurrent : undefined;
}

/**
 * Clear picture's count of spending without a category. It counts the expenses of the months it
 * reads, so it says so: Getting started, the day-7 mail and the Transactions filter count every
 * entry without one, income and older months too (shared/uncategorised.ts).
 */
function uncategorisedRow(facts: GuidanceFacts): NumberRow {
  const n = facts.uncategorisedEntries ?? 0;
  const first = facts.months[0];
  const last = facts.months[facts.months.length - 1];
  return {
    label: CIRCLE_VIEW.uncategorised,
    value: n === 0 ? CIRCLE_VIEW.none : CIRCLE_VIEW.entries(n),
    note:
      first && last
        ? first === last
          ? CIRCLE_VIEW.onlyIn({ month: monthYear(first) })
          : CIRCLE_VIEW.onlyFrom({ from: monthYear(first), to: monthYear(last) })
        : undefined,
  };
}

/** The person's numbers behind one circle's checks. */
export function circleNumbers(
  circle: CircleNumber,
  facts: GuidanceFacts,
  words: LedgerWords,
  extra: { holdings: number | null; kindsAsked: boolean }
): CircleNumbers {
  const money = (amount: number) => words.money(Math.round(amount));
  const unknown = CIRCLE_VIEW.notKnown;
  const first = facts.months[0];
  const last = facts.months[facts.months.length - 1];
  const lead =
    facts.averaged && first && last
      ? CIRCLE_VIEW.averages({ from: monthYear(first), to: monthYear(last) })
      : CIRCLE_VIEW.averagesLater;
  const avg = (value: number | null) => (value === null ? unknown : money(value));
  const invested: NumberRow = {
    label: CIRCLE_VIEW.put,
    value: facts.accountsKnown && facts.holdingsKnown ? money(facts.invested) : unreadKey(facts),
    note: extra.holdings !== null && extra.holdings > 0 ? CIRCLE_VIEW.putNote : undefined,
  };
  switch (circle) {
    case 1: {
      // Other's share has a category and says nothing about what it is (review M1).
      const other = catchAllsHeld(facts);
      return {
        lead,
        rows: [
          {
            label: CIRCLE_VIEW.months,
            value: CIRCLE_VIEW.monthsOf({ n: Math.min(facts.monthsInYear, 12) }),
            article: 'one-month',
          },
          {
            label: CIRCLE_VIEW.sorted,
            value:
              facts.sortedShare === null
                ? unknown
                : formatPercent(shareOf(facts.sortedShare, 100, facts.sortedShare >= 100)),
            ...(other === null ? {} : { note: LEDGER.other(other.count, other.said) }),
          },
          uncategorisedRow(facts),
        ],
      };
    }
    case 2: {
      const support =
        facts.income !== null && facts.ownIncome !== null ? facts.income - facts.ownIncome : 0;
      return {
        lead,
        rows: [
          { label: CIRCLE_VIEW.income, value: avg(facts.income) },
          {
            label: CIRCLE_VIEW.own,
            value: avg(facts.ownIncome),
            note: support >= 0.5 ? CIRCLE_VIEW.ownWithout({ amount: money(support) }) : undefined,
          },
          { label: CIRCLE_VIEW.spending, value: avg(facts.spending) },
        ],
      };
    }
    case 3:
    case 4: {
      const unsure =
        facts.unsure.categories > 0 && !extra.kindsAsked
          ? CIRCLE_VIEW.unsure(facts.unsure.categories)
          : undefined;
      const debts = facts.debts.filter((debt) => debt.owed > 0);
      const debtLine = (debt: Debt): string => {
        const owes = { debt: debtName(debt), owed: money(debt.owed) };
        return debt.rate === null
          ? CIRCLE_VIEW.debtIs(owes)
          : CIRCLE_VIEW.debtAt({ ...owes, rate: rateText(debt.rate) });
      };
      return {
        lead,
        rows: [
          {
            label: CIRCLE_VIEW.inReach,
            value: !facts.accountsKnown
              ? unreadKey(facts)
              : facts.liquid === null
                ? CIRCLE_VIEW.noAccountYet
                : money(facts.liquid),
            note: partsNote(facts, words),
          },
          { label: CIRCLE_VIEW.essentials, value: avg(facts.essentials), note: unsure },
          {
            label: CIRCLE_VIEW.debts,
            value: !facts.accountsKnown
              ? unreadKey(facts)
              : debts.length === 0
                ? CIRCLE_VIEW.none
                : money(debts.reduce((sum, debt) => sum + debt.owed, 0)),
            note:
              debts.length === 0
                ? undefined
                : CIRCLE_VIEW.debtsAre({ debts: debts.map(debtLine).join(', ') }),
          },
        ],
      };
    }
    case 5: {
      const beyond =
        facts.liquid !== null && facts.essentials !== null
          ? Math.max(0, facts.liquid - FULL_CUSHION_MONTHS * facts.essentials)
          : null;
      return {
        lead,
        rows: [
          invested,
          { label: CIRCLE_VIEW.beyond, value: avg(beyond) },
          {
            label: CIRCLE_VIEW.twoYearsOf,
            value:
              facts.annualSpending === null
                ? unknown
                : money(ROOM_TO_CHOOSE_YEARS * facts.annualSpending),
          },
        ],
      };
    }
    case 6:
      return {
        lead,
        rows: [
          invested,
          { label: CIRCLE_VIEW.aYearOf, value: avg(facts.annualSpending) },
          {
            label: CIRCLE_VIEW.withdrawal,
            value: rateText(facts.withdrawalRatePct),
            link: { hash: '#retirement', label: CIRCLE_VIEW.changeIt },
          },
        ],
      };
    case 7: {
      const target =
        facts.enoughPerYear === null
          ? null
          : targetFromSpend(facts.enoughPerYear / 12, facts.withdrawalRatePct);
      return {
        lead,
        rows: [
          invested,
          {
            label: CIRCLE_VIEW.yourNumber,
            value:
              facts.enoughPerYear === null
                ? CIRCLE_VIEW.notSet
                : CIRCLE_VIEW.aYear({ amount: money(facts.enoughPerYear) }),
          },
          {
            label: CIRCLE_VIEW.target,
            value: target === null ? CIRCLE_VIEW.notSet : money(target),
          },
        ],
      };
    }
  }
}

/** A question a circle's view asks (design.md 1.8, guidance.md 5.5). */
export type CircleQuestion =
  'support' | 'essentials' | 'yearly-bills' | 'free-money' | 'saved-elsewhere' | 'enough';

/**
 * The questions circle `circle`'s view asks, each where its answer is first needed: support in
 * Paying your way while there is income to tick; essentials in the cushion circles while some
 * spending counts as needed only because nothing says otherwise; yearly bills while Bills holds
 * one; free money while the gate is open
 * and the region has a scheme; savings held elsewhere in Room to choose; the own number once More
 * than enough is the circle being worked on.
 */
export function circleQuestions(
  circle: CircleNumber,
  facts: GuidanceFacts,
  at: { kindsAsked: boolean; current: CircleNumber | null; gate: boolean }
): CircleQuestion[] {
  const categories = facts.windowCategories ?? [];
  const essentials =
    facts.unsure.categories > 0 &&
    !at.kindsAsked &&
    categories.some((category) => category.type === 'expense');
  switch (circle) {
    case 1:
    case 6:
      return [];
    case 2:
      return categories.some((category) => category.type === 'income') ? ['support'] : [];
    case 3:
      return essentials ? ['essentials'] : [];
    case 4: {
      const out: CircleQuestion[] = [];
      if (at.gate && freeMoneyQuestion(facts.region)) out.push('free-money');
      if (facts.yearlyBills) out.push('yearly-bills');
      if (essentials) out.push('essentials');
      return out;
    }
    case 5:
      return ['saved-elsewhere'];
    case 7:
      return at.current === 7 ? ['enough'] : [];
  }
}

/**
 * The circles whose view has a How you compare part (guidance.md 3.3; cards.ts `circleCards`).
 * Here, not in cards.ts, so the view can tell without loading the benchmarks.
 */
export const CARD_CIRCLES: ReadonlySet<CircleNumber> = new Set<CircleNumber>([2, 3, 4, 5]);
