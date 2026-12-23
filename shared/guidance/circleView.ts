/**
 * One circle, opened (design.md 1.8, circles part 2): what it checks, in the method's order, and the
 * person's numbers behind them. Pure, with the money formatter passed in, as the ledger's is.
 *
 * A check is met, not yet met, or not known yet; one not known says what it waits on. The words
 * use the person's own numbers only, rounded as the ledger rounds them (ledger.ts): a check not
 * met never reads as met.
 */
import { monthName } from '../orientation';
import { targetFromSpend } from '../retirement';
import { A_MONTH_COUNTS } from '../trackedMonths';
import {
  CIRCLE_NAMES,
  FULL_CUSHION_MONTHS,
  ROOM_TO_CHOOSE_YEARS,
  SOLID_CUSHION_MONTHS,
  SORTED_SHARE,
  unreadOf,
} from './circles';
import { catchAllShareLine, debtName, gapOf, rateText, shareOf } from './ledger';
import { freeMoneyQuestion } from './questions';
import type { FreeMoneyAnswer } from './answers';
import type { Check, CheckId, CircleNumber, CirclePlace } from './circles';
import { EXPENSIVE_DEBT_NOTE } from './facts';
import type { GuidanceFacts } from './facts';
import type { LedgerWords } from './ledger';
import type { NextStep } from './nextStep';
import type { ArticleId } from '../articles';

export type CheckState = 'met' | 'not-yet' | 'not-known';

export const CHECK_STATES: Readonly<Record<CheckState, string>> = {
  met: 'Met',
  'not-yet': 'Not yet',
  'not-known': 'Not known yet',
};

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

export const WAITING_ON_ANSWER = 'Waiting on your answer';
export const WAITING_ON_ACCOUNTS = "Your accounts didn't load";
export const WAITING_ON_PORTFOLIO = "Your portfolio didn't load";
/** The averages count finished months, this month left out (review M10). */
export const WAITING_ON_MONTHS = 'Known once 3 finished months are tracked';
export const WAITING_ON_WORK_OPTIONAL = 'Asked once you reach Work optional';
const NO_ACCOUNT = 'None of your accounts is a savings, cash or current account yet.';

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
    if (required === 1) return 'It needs this one.';
    return required === 2 ? 'It needs both of these.' : `It needs all ${required} of these.`;
  }
  return `It needs ${required} of these, and ${optional} more ${optional === 1 ? 'is' : 'are'} optional.`;
}

/** "August 2026" for "2026-08". */
const monthYear = (month: string): string => `${monthName(month)} ${month.slice(0, 4)}`;

/** How a free-money answer reads back, in the words of its chip. */
function freeMoneyAnswerText(region: string, answer: FreeMoneyAnswer): string | null {
  const option = freeMoneyQuestion(region)?.options.find((one) => one.answer === answer);
  return option ? `Your answer: ${option.label}.` : null;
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
    return debt.rate === null
      ? `${debtName(debt)} has no rate set, so it counts as 10% or more.`
      : `${debtName(debt)} is at 10% or more.`;
  }
  if (check.met === null) {
    if (here) return null;
    const card = facts.debts.find((one) => one.expensive === null);
    if (!card) return null;
    return card.since
      ? `${debtName(card)} has been here since ${monthYear(card.since.slice(0, 7))}, too short to show whether you carry its balance.`
      : `${debtName(card)} has too few entries to show whether you carry its balance.`;
  }
  if (facts.debts.length === 0) return 'No loans or cards on file.';
  return 'Your loans and cards are under 10% a year, or carry nothing.';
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
    return unreadOf(facts) === 'accounts' ? WAITING_ON_ACCOUNTS : WAITING_ON_PORTFOLIO;
  }
  if (check.id === 'enough' && current !== 7) return WAITING_ON_WORK_OPTIONAL;
  if (ASKED.has(check.id)) return WAITING_ON_ANSWER;
  return facts.averaged ? null : WAITING_ON_MONTHS;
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
  const gap = (target: number, value: number) => words.money(gapOf(target, value));
  /** " €1,580 to go." after what a check needs, while it is not met and no step here says it. */
  const toGo = (target: number, value: number) =>
    check.met === false && !here ? ` ${gap(target, value)} to go.` : '';
  const essentials = facts.essentials;
  const liquid = facts.liquid;
  switch (check.id) {
    case 'year-on-file':
      // The months on file are the key figure and Your numbers'.
      return {
        ...base,
        title: 'A year on file',
        // The twelve are the title's and the key figure's ("7 of 12 months on file"). It read "12
        // tracked months of the last 13" beside that twelve (review M8).
        detail: A_MONTH_COUNTS,
      };
    case 'sorted': {
      // The share sorted is Your numbers'.
      const share = facts.sortedShare;
      const short =
        share !== null && check.met === false && !here
          ? ` ${SORTED_SHARE - shareOf(share, 100, false)}% to go.`
          : '';
      return {
        ...base,
        title: 'Spending sorted',
        detail: `A category on ${SORTED_SHARE}% of your spending.${short}`,
      };
    }
    case 'own-income':
      return {
        ...base,
        title: 'Own income covers spending',
        // What came in and went out is Your numbers'; the gap is the step's while it is here.
        detail:
          check.via === 'work-optional'
            ? 'Your investments could cover what you spend, which counts as paying your way.'
            : check.met !== false || here || facts.income === null || facts.spending === null
              ? null
              : `${gap(facts.spending, facts.ownIncome ?? facts.income)} a month short of covering what you spend.`,
      };
    case 'first-cushion': {
      // A month of essentials is Your numbers' "Needed every month", and the days the key figure:
      // the row says only the gap, while no step here says it.
      let detail: string | null = null;
      if (facts.cushionMonths === Number.POSITIVE_INFINITY) {
        detail = null;
      } else if (facts.cushionMonths !== null && liquid !== null && essentials !== null) {
        detail = toGo(essentials, liquid).trim() || null;
      } else if (facts.accountsKnown && liquid === null) {
        detail = NO_ACCOUNT;
      }
      return {
        ...base,
        title: 'A month of essentials',
        detail,
        ...(here ? {} : { article: 'first-cushion' as const }),
      };
    }
    case 'free-money': {
      const question = freeMoneyQuestion(facts.region);
      return {
        ...base,
        title: question?.check ?? 'Free money',
        detail:
          facts.freeMoney === null ? null : freeMoneyAnswerText(facts.region, facts.freeMoney),
      };
    }
    case 'no-expensive-debt':
      return {
        ...base,
        title: 'No debt at 10% or more',
        detail: debtDetail(facts, check, here),
        // A debt step beside it says the same; the card's question does not.
        ...(here && check.met === false ? {} : { note: EXPENSIVE_DEBT_NOTE }),
      };
    case 'yearly-bills': {
      const bills = facts.yearlyBills;
      return {
        ...base,
        title: 'Yearly bills set aside',
        // While Your next step asks it here, the step says the same sentence.
        detail:
          !bills || here
            ? null
            : bills.count === 1
              ? `One yearly bill on Bills comes to ${money(bills.perYear)} a year: about ${words.money(Math.ceil(bills.perMonth))} a month.`
              : `${bills.count} yearly bills on Bills come to ${money(bills.perYear)} a year: about ${words.money(Math.ceil(bills.perMonth))} a month.`,
      };
    }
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
        const amount = money(target * essentials);
        const months = solid ? 'three months' : 'six months';
        const needs =
          check.met === true
            ? `${amount} is ${months}.`
            : `${amount} would be ${months}.${toGo(target * essentials, liquid)}`;
        detail = solid ? needs : `${needs} Six is where most guides stop.`;
      } else if (facts.accountsKnown && liquid === null) {
        detail = NO_ACCOUNT;
      }
      return {
        ...base,
        title: solid ? 'Three months of essentials' : 'Six months of essentials',
        detail,
      };
    }
    case 'two-years':
      return {
        ...base,
        title: 'Two years of spending set aside',
        // Its value and target are the key figure.
        detail: `Counts what you've invested, plus money in reach beyond six months of essentials.${
          check.value === null || check.target === null ? '' : toGo(check.target, check.value)
        }`,
      };
    case 'work-optional':
      return {
        ...base,
        title: 'Investments that could cover your spending',
        // Its value and target are the key figure, the rate Your numbers'.
        detail: `Enough invested that your yearly withdrawal covers what you spend.${
          check.value === null || check.target === null ? '' : toGo(check.target, check.value)
        }`,
      };
    case 'enough':
      return {
        ...base,
        title: 'Your own number',
        // Its value and target are the key figure and Your numbers'.
        detail:
          check.value === null || check.target === null
            ? null
            : toGo(check.target, check.value).trim() || null,
      };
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
    needed: check.required ? `Needed to reach ${name}` : null,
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
  const money = (amount: number) => words.money(Math.round(amount));
  const out: string[] = [];
  if (parts.savings > 0) out.push(`savings ${money(parts.savings)}`);
  if (parts.current > 0) {
    out.push(`current accounts at their lowest in the last 30 days ${money(parts.current)}`);
  }
  if (parts.cash > 0) out.push(`cash ${money(parts.cash)}`);
  if (out.length === 0) return undefined;
  // One part holds it all: its figure is the row's, so it is not said twice. Current accounts
  // still say how they are counted, which the row's figure alone does not.
  if (out.length === 1) {
    return parts.current > 0
      ? 'Your current accounts at their lowest in the last 30 days.'
      : undefined;
  }
  const text = out.join(', ');
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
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
    label: 'Spending without a category',
    value: n === 0 ? 'None' : n === 1 ? '1 entry' : `${n} entries`,
    note:
      first && last
        ? first === last
          ? `Only spending in ${monthYear(first)} counts here.`
          : `Only spending from ${monthYear(first)} to ${monthYear(last)} counts here.`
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
  const unknown = 'Not known yet';
  const first = facts.months[0];
  const last = facts.months[facts.months.length - 1];
  const lead =
    facts.averaged && first && last
      ? `Averages over ${monthYear(first)} to ${monthYear(last)}. Balances as of today.`
      : 'Averages appear once 3 finished months are tracked. Balances as of today.';
  const avg = (value: number | null) => (value === null ? unknown : money(value));
  const invested: NumberRow = {
    label: 'Invested',
    value:
      facts.accountsKnown && facts.holdingsKnown
        ? money(facts.invested)
        : `Couldn't read your ${unreadOf(facts)}`,
    note:
      extra.holdings !== null && extra.holdings > 0
        ? 'Holdings at what you paid for them.'
        : undefined,
  };
  switch (circle) {
    case 1: {
      // Other's share has a category and says nothing about what it is (review M1).
      const held = catchAllShareLine(facts);
      return {
        lead,
        rows: [
          {
            label: 'Months on file',
            value: `${Math.min(facts.monthsInYear, 12)} of 12`,
            article: 'one-month',
          },
          {
            label: 'Spending sorted',
            value:
              facts.sortedShare === null
                ? unknown
                : `${shareOf(facts.sortedShare, 100, facts.sortedShare >= 100)}%`,
            ...(held === null ? {} : { note: `${held}.` }),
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
          { label: 'Income a month', value: avg(facts.income) },
          {
            label: 'Own income a month',
            value: avg(facts.ownIncome),
            note:
              support >= 0.5
                ? `Without the ${money(support)} a month you marked as support.`
                : undefined,
          },
          { label: 'Spending a month', value: avg(facts.spending) },
        ],
      };
    }
    case 3:
    case 4: {
      const unsure =
        facts.unsure.categories > 0 && !extra.kindsAsked
          ? `${facts.unsure.categories} ${facts.unsure.categories === 1 ? 'category counts' : 'categories count'} as needed because nothing says otherwise. Choose what you need every month.`
          : undefined;
      const debts = facts.debts.filter((debt) => debt.owed > 0);
      return {
        lead,
        rows: [
          {
            label: 'Money you can reach',
            value: !facts.accountsKnown
              ? "Couldn't read your accounts"
              : facts.liquid === null
                ? 'No account to count yet'
                : money(facts.liquid),
            note: partsNote(facts, words),
          },
          { label: 'Needed every month', value: avg(facts.essentials), note: unsure },
          {
            label: 'Debts',
            value: !facts.accountsKnown
              ? "Couldn't read your accounts"
              : debts.length === 0
                ? 'None'
                : money(debts.reduce((sum, debt) => sum + debt.owed, 0)),
            note:
              debts.length === 0
                ? undefined
                : `${debts
                    .map(
                      (debt) =>
                        `${debtName(debt)} ${money(debt.owed)}${debt.rate === null ? '' : ` at ${rateText(debt.rate)}%`}`
                    )
                    .join(', ')}.`,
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
          { label: 'Money in reach beyond six months', value: avg(beyond) },
          {
            label: 'Two years of spending',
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
          { label: 'A year of spending', value: avg(facts.annualSpending) },
          {
            label: 'Withdrawal rate',
            value: `${rateText(facts.withdrawalRatePct)}%`,
            link: { hash: '#retirement', label: 'Change it on Retirement' },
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
            label: 'Your number',
            value:
              facts.enoughPerYear === null ? 'Not set' : `${money(facts.enoughPerYear)} a year`,
          },
          { label: 'Target', value: target === null ? 'Not set' : money(target) },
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
