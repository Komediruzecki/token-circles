/**
 * Your next step (design.md section 2.1, circles part 2): the one step the circles point to, on
 * Progress and on Dashboard. Pure, with the money and month formatters passed in.
 *
 * - **Less than a year on file**: Getting started's first step (shared/orientation.ts), and "Then:"
 *   its next two. The circles are not firm yet, so they name no step (`Placement.next` is null).
 * - **A year on file**: the current circle's first check not met, in the method's order, and
 *   "Then:" the next two not met, crossing into the circles further out.
 * - **Every circle reached**: says so, with a link to the circles.
 *
 * A check not known is asked or read again, never advised. The `why` uses the person's own numbers
 * only: a circle's How you compare, behind the benchmarks gate, carries the comparisons.
 */
import {
  CIRCLE_NAMES,
  FIRST_CUSHION_MONTHS,
  FULL_CUSHION_MONTHS,
  SOLID_CUSHION_MONTHS,
  SORTED_SHARE,
} from './circles';
import { debtName, gapOf, monthsText, rateText, shareOf } from './ledger';
import { ENOUGH_QUESTION, freeMoneyQuestion, YEARLY_BILLS_QUESTION } from './questions';
import { DAYS_IN_A_MONTH, importYearReason } from '../orientation';
import type { Check, CircleNumber, Placement } from './circles';
import { EXPENSIVE_DEBT_NOTE } from './facts';
import type { Debt, GuidanceFacts } from './facts';
import type { LedgerWords } from './ledger';
import type { QuestionId } from './questions';
import type { OrientationStep } from '../orientation';
import type { ArticleId } from '../articles';

export type NextStepWords = LedgerWords;

/** What the step's button does. */
export type StepAction =
  | { kind: 'open'; hash: string; label: string }
  | { kind: 'reload'; label: string }
  | { kind: 'question'; question: QuestionId }
  | { kind: 'circles'; hash: string; label: string };

/** How far along the step's figure is: months as twelve cells, or a bar to its target. */
export type StepMeter =
  | { kind: 'cells'; on: number; left: string; right: string }
  | { kind: 'bar'; share: number; left: string; right: string };

export interface NextStep {
  /** The check, the Getting started step, `circle-<n>` (circleStep), or `all-reached`. */
  id: string;
  /** The circle it serves, for its chip; null with every circle reached. */
  circle: CircleNumber | null;
  title: string;
  why: string;
  /**
   * The why inside its own circle's view, where Your numbers holds the inputs, the key figure says
   * where the circle stands and the checks say what they need: the step keeps what to do and the
   * gap, and drops the rest. Null for no line there.
   */
  whyHere: string | null;
  action: StepAction | null;
  meter: StepMeter | null;
  /** "After this: set a budget for Groceries and build a one-month cushion." */
  then: string | null;
  /**
   * Small print under the step. Under a debt step: that 10% is a rule of thumb.
   */
  fine: string | null;
  /** The article on about.tokencircles.com that answers the step's why (shared/articles.ts). */
  article?: ArticleId;
}

/** One step's words, before the circle and the "Then:" line are added. */
interface StepWords {
  title: string;
  /** How "Then:" names it: lowercase, short. */
  thenText: string;
  why: string;
  /** `NextStep.whyHere`; left out where it is `why` as it is. */
  whyHere?: string | null;
  action: StepAction | null;
  meter: StepMeter | null;
  fine: string | null;
  /** `NextStep.article`. */
  article?: ArticleId;
}

const open = (hash: string, page: string): StepAction => ({
  kind: 'open',
  hash,
  label: `Open ${page}`,
});

const RELOAD: StepAction = { kind: 'reload', label: 'Reload' };

/** In a circle's view, a year on file's step: "5 months to go." The check says how a month counts. */
const monthsToGo = (n: number): string => `${12 - n} ${12 - n === 1 ? 'month' : 'months'} to go.`;

/** "Set a budget" as "Then:" lists it. */
const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

/** The words that start what a step is about, after its head: "grow your cushion | to six months". */
const LINKS = new Set('to by for at on in into from with without of'.split(' '));

/** A step's head, the words before its first linking word, and the rest from that word on. */
function headOf(item: string): { head: string; rest: string } | null {
  const words = item.split(' ');
  const at = words.findIndex((word, i) => i > 0 && LINKS.has(word));
  if (at < 0) return null;
  return { head: words.slice(0, at).join(' '), rest: words.slice(at).join(' ') };
}

/**
 * "After this: a and b." / "After this: a, b and c." A step that shares its head with the one
 * before it says only the rest: "After this: grow your cushion to three months, then to six months."
 */
export function thenLine(items: readonly string[]): string | null {
  if (items.length === 0) return null;
  const clauses: string[] = [items[0]];
  for (let i = 1; i < items.length; i++) {
    const before = headOf(items[i - 1]);
    const here = headOf(items[i]);
    if (before && here && before.head === here.head) {
      clauses[clauses.length - 1] += `, then ${here.rest}`;
    } else {
      clauses.push(items[i]);
    }
  }
  const body =
    clauses.length === 1
      ? clauses[0]
      : `${clauses.slice(0, -1).join(', ')} and ${clauses[clauses.length - 1]}`;
  return `After this: ${body}.`;
}

/** A bar's share: below 1 while the check is not met, whatever the rounding. */
const barShare = (value: number, target: number, met: boolean): number =>
  target > 0 ? Math.max(0, Math.min(met ? 1 : 0.999, value / target)) : met ? 1 : 0;

function cushionMeter(facts: GuidanceFacts, target: number, met: boolean): StepMeter | null {
  const months = facts.cushionMonths;
  if (months === null || months === Infinity) return null;
  const left =
    months < 1
      ? `${Math.floor(months * DAYS_IN_A_MONTH)} days`
      : `${monthsText(months)} ${monthsText(months) === '1' ? 'month' : 'months'}`;
  return {
    kind: 'bar',
    share: barShare(months, target, met),
    left,
    right: `${target} ${target === 1 ? 'month' : 'months'}`,
  };
}

function moneyMeter(check: Check, words: LedgerWords): StepMeter | null {
  if (check.value === null || check.target === null) return null;
  return {
    kind: 'bar',
    share: barShare(check.value, check.target, check.met === true),
    left: words.money(Math.round(check.value)),
    right: words.money(Math.round(check.target)),
  };
}

const reloadStep = (what: string): StepWords => ({
  title: 'Reload your accounts',
  thenText: 'reload your accounts',
  why: `They didn't load, so ${what} is waiting.`,
  action: RELOAD,
  meter: null,
  fine: null,
});

const NO_ACCOUNT_STEP: StepWords = {
  title: 'Add your cash or savings accounts',
  thenText: 'add your cash or savings accounts',
  why: 'None of your accounts is a savings, cash or current account yet, so there is no cushion to count.',
  action: open('#accounts', 'Accounts'),
  meter: null,
  fine: null,
};

const NO_SPENDING_STEP: StepWords = {
  title: 'Import your main spending account',
  thenText: 'import your main spending account',
  why: "There's no spending on file yet, so Clear picture has nothing to sort. Import the statements of the account you pay from.",
  // Clear picture's view shows the sorted check under it.
  whyHere: "There's no spending on file yet, so there's nothing to sort.",
  action: open('#import', 'Import'),
  meter: null,
  fine: null,
};

/** "One yearly bill on Bills comes to €600 a year: about €50 a month." */
function yearlyWhy(facts: GuidanceFacts, words: LedgerWords): string {
  const bills = facts.yearlyBills!;
  const amount = words.money(Math.round(bills.perYear));
  const monthly = words.money(Math.ceil(bills.perMonth));
  return bills.count === 1
    ? `One yearly bill on Bills comes to ${amount} a year: about ${monthly} a month.`
    : `${bills.count} yearly bills on Bills come to ${amount} a year: about ${monthly} a month.`;
}

function debtStep(facts: GuidanceFacts, check: Check, words: NextStepWords): StepWords | null {
  if (check.unknown === 'unread') return reloadStep('the debt check');
  // Nothing is asked about a debt: the card question was dropped on 16 Nov 2026, and debtsOf counts
  // a card too new to say as carried, so the check is never left waiting on an answer.
  const debt: Debt | undefined = facts.debts.find((one) => one.expensive === true);
  if (!debt) return null;
  const name = debtName(debt);
  if (debt.kind === 'loan') {
    return {
      title: `Compare paying ${name} off faster`,
      thenText: `compare faster payoff options for ${name}`,
      why: `Costs ${rateText(debt.rate ?? 0)}% a year. Solid ground asks for no debt at 10% or more.`,
      // Its rate is on Your numbers' debts, and the circle's line asks for no debt at 10% or more.
      whyHere: null,
      action: open(debt.id === null ? '#loans' : `#loans/${debt.id}/compare`, 'Loans'),
      meter: null,
      fine: EXPENSIVE_DEBT_NOTE,
    };
  }
  const owed = words.money(Math.round(debt.owed));
  if (debt.rate === null) {
    return {
      title: `${name} carries ${owed}`,
      thenText: `add an interest rate for ${name}`,
      why: 'No interest rate is set yet, so this counts as debt at 10% or more. Add its rate in Accounts.',
      action: open('#accounts', 'Accounts'),
      meter: null,
      fine: EXPENSIVE_DEBT_NOTE,
    };
  }
  return {
    title: `${name} costs ${rateText(debt.rate)}% a year`,
    thenText: `review ${name} (${rateText(debt.rate)}% interest)`,
    why: `Balance of ${owed}. Solid ground asks for no debt at 10% or more.`,
    // What it carries is on Your numbers' debts; the title has the rate.
    whyHere: null,
    action: open('#accounts', 'Accounts'),
    meter: null,
    fine: EXPENSIVE_DEBT_NOTE,
  };
}

/** The words for a check that is not met, or not known. Null for one with nothing to say. */
function stepFor(
  check: Check,
  facts: GuidanceFacts,
  current: CircleNumber,
  words: NextStepWords
): StepWords | null {
  const met = check.met === true;
  switch (check.id) {
    case 'year-on-file': {
      // Getting started's words for the same step (shared/orientation.ts, `import-year`).
      const n = Math.min(facts.monthsInYear, 12);
      return {
        title: n === 0 ? 'Import a year of statements' : 'Import the rest of your year',
        thenText: n === 0 ? 'import a year of statements' : 'import the rest of your year',
        why: importYearReason(n),
        whyHere: monthsToGo(n),
        action: open('#import', 'Import'),
        meter: {
          kind: 'cells',
          on: Math.min(facts.monthsInYear, 12),
          left: `${Math.min(facts.monthsInYear, 12)} of 12 months on file`,
          right: 'A year',
        },
        fine: null,
        article: 'bank-year',
      };
    }
    case 'sorted': {
      // No spending on file leaves nothing to sort, and the check not known. The likely cause is
      // that the account the spending goes out of is not imported, so that is the step.
      if (check.unknown !== null || facts.sortedShare === null) return NO_SPENDING_STEP;
      const share = facts.sortedShare;
      return {
        title: 'Sort the entries without a category',
        thenText: 'sort the entries without a category',
        why: `${shareOf(share, 100, false)}% of your spending has a category; Clear picture needs ${SORTED_SHARE}%.`,
        whyHere: `Another ${SORTED_SHARE - shareOf(share, 100, false)}% of your spending to sort.`,
        action: open('#transactions?uncategorised=1', 'Transactions'),
        meter: {
          kind: 'bar',
          share: barShare(share, SORTED_SHARE, met),
          left: `${shareOf(share, 100, false)}% sorted`,
          right: `${SORTED_SHARE}%`,
        },
        fine: null,
      };
    }
    case 'own-income': {
      // Short on own income, with the accounts that might cover it unread: read them first.
      if (check.unknown === 'unread') return reloadStep('the income check');
      if (check.value === null || check.target === null) return null;
      const gap = words.money(gapOf(check.target, check.value));
      const support = facts.income !== null && facts.income - check.value >= 0.5;
      return {
        title: `Close the ${gap} a month gap`,
        thenText: `close the ${gap} a month gap`,
        // The averages' months are finished ones, this month left out (review M10).
        why: support
          ? `Over your last ${facts.months.length} finished months, ${gap} a month more went out than your own income brought in.`
          : `Over your last ${facts.months.length} finished months, ${gap} a month more went out than came in.`,
        // The title says the gap; Your numbers, what came in and went out.
        whyHere: support
          ? `Over your last ${facts.months.length} finished months, more went out than your own income brought in.`
          : `Over your last ${facts.months.length} finished months, more went out than came in.`,
        action: open('#budgets', 'Budgets'),
        meter: {
          kind: 'bar',
          share: barShare(Math.max(0, check.value), check.target, met),
          left: `${words.money(Math.round(Math.max(0, check.value)))} in`,
          right: `${words.money(Math.round(check.target))} out`,
        },
        fine: null,
      };
    }
    case 'first-cushion': {
      if (check.unknown === 'unread') return reloadStep('the cushion check');
      if (check.unknown === 'not-on-file') return NO_ACCOUNT_STEP;
      const days = Math.floor((facts.cushionMonths ?? 0) * DAYS_IN_A_MONTH);
      const what = facts.unsure.all ? 'what you spend' : 'what you need';
      return {
        title: 'Build a one-month cushion',
        thenText: 'build a one-month cushion',
        why:
          days === 0
            ? `The money you can reach doesn't cover a day of ${what}.`
            : `The money you can reach covers ${days} ${days === 1 ? 'day' : 'days'} of ${what}.`,
        // The days are the key figure over it; the gap is what to put by.
        whyHere:
          facts.liquid === null || facts.essentials === null
            ? undefined
            : `${words.money(gapOf(FIRST_CUSHION_MONTHS * facts.essentials, facts.liquid))} to go.`,
        action: open('#goals', 'Goals'),
        meter: cushionMeter(facts, FIRST_CUSHION_MONTHS, met),
        fine: null,
        article: 'first-cushion',
      };
    }
    case 'free-money': {
      const question = freeMoneyQuestion(facts.region);
      if (!question) return null;
      if (check.met === null) {
        return {
          title: question.title,
          thenText: lowerFirst(question.title),
          why: question.question,
          action: { kind: 'question', question: 'free-money' },
          meter: null,
          fine: null,
        };
      }
      const answer = facts.freeMoney;
      const why =
        answer === 'not-sure'
          ? 'You answered "Not sure." Check whether this pension top-up or match applies to you, then update your answer in Solid ground.'
          : answer === 'partly'
            ? 'You are only claiming part of this benefit. Contributing enough for the full top-up comes before extra debt payoff.'
            : 'You are not claiming this benefit yet. Putting in enough for the available top-up or match comes before extra debt payoff.';
      const whyHere =
        answer === 'not-sure'
          ? 'Check whether this pension top-up or match applies to you, then update your answer below.'
          : answer === 'partly'
            ? 'Contributing enough for the full top-up comes before extra debt payoff.'
            : 'Putting in enough for the available top-up or match comes before extra debt payoff.';
      return {
        title: question.title,
        thenText: lowerFirst(question.title),
        why,
        whyHere,
        action: { kind: 'circles', hash: '#progress/4', label: 'Open Solid ground' },
        meter: null,
        fine: null,
      };
    }
    case 'no-expensive-debt':
      return debtStep(facts, check, words);
    case 'yearly-bills': {
      if (!facts.yearlyBills) return null;
      if (check.met === null) {
        return {
          title: YEARLY_BILLS_QUESTION,
          thenText: 'confirm whether you save for yearly bills',
          why: yearlyWhy(facts, words),
          action: { kind: 'question', question: 'yearly-bills' },
          meter: null,
          fine: null,
        };
      }
      const monthly = words.money(Math.ceil(facts.yearlyBills.perMonth));
      return {
        title: `Set aside ${monthly} a month for yearly bills`,
        thenText: `set aside ${monthly} a month for yearly bills`,
        why: yearlyWhy(facts, words),
        action: open('#goals', 'Goals'),
        meter: null,
        fine: null,
      };
    }
    case 'solid-cushion':
    case 'full-cushion': {
      if (check.unknown === 'unread') return reloadStep('the cushion check');
      if (check.unknown === 'not-on-file') return NO_ACCOUNT_STEP;
      if (facts.liquid === null || facts.essentials === null) return null;
      const target = check.id === 'solid-cushion' ? SOLID_CUSHION_MONTHS : FULL_CUSHION_MONTHS;
      const gap = words.money(gapOf(target * facts.essentials, facts.liquid));
      return check.id === 'solid-cushion'
        ? {
            title: 'Grow your cushion to three months',
            thenText: 'grow your cushion to three months',
            why: `${gap} to go: ${words.money(Math.round(facts.liquid))} you can reach, against ${words.money(Math.round(facts.essentials))} needed a month.`,
            whyHere: `${gap} to go.`,
            action: open('#goals', 'Goals'),
            meter: cushionMeter(facts, target, met),
            fine: null,
          }
        : {
            title: 'Grow your cushion to six months',
            thenText: 'grow your cushion to six months',
            why: `${gap} to go. Six months is where most guides stop.`,
            action: open('#goals', 'Goals'),
            meter: cushionMeter(facts, target, met),
            fine: null,
          };
    }
    case 'two-years': {
      if (check.unknown === 'unread') return reloadStep('this check');
      if (check.value === null || check.target === null) return null;
      const gap = words.money(gapOf(check.target, check.value));
      const onePoint = facts.income !== null && facts.income > 0 ? facts.income / 100 : null;
      return {
        title: 'Lift your savings rate by 1%',
        thenText: 'lift your savings rate by 1%',
        why:
          onePoint === null
            ? `${gap} to two years of spending.`
            : `Adding 1% is ${words.money(Math.max(1, Math.ceil(onePoint)))} a month. ${gap} to two years of spending.`,
        action: open('#goals', 'Goals'),
        meter: moneyMeter(check, words),
        fine: null,
      };
    }
    case 'work-optional': {
      if (check.unknown === 'unread') return reloadStep('this check');
      if (check.value === null || check.target === null) return null;
      return {
        title: 'Check the withdrawal rate you plan with',
        thenText: 'check the withdrawal rate you plan with',
        why: `At ${rateText(facts.withdrawalRatePct)}% a year, ${words.money(Math.round(check.target))} would cover what you spend. You're at ${words.money(Math.round(check.value))}.`,
        // Both figures are the key figure; the rate is on Your numbers, with its link.
        whyHere: 'A lower rate needs more invested; a higher one, less.',
        action: open('#retirement', 'Retirement'),
        meter: moneyMeter(check, words),
        fine: null,
      };
    }
    case 'enough': {
      if (facts.enoughPerYear === null) {
        // Asked once Work optional is reached, as the ledger's row says; not listed before.
        if (current !== 7) return null;
        return {
          title: ENOUGH_QUESTION,
          thenText: 'set your long-term spending target',
          why: 'Work optional is reached. Your own number decides the last circle; there is no default.',
          action: { kind: 'question', question: 'enough' },
          meter: null,
          fine: null,
        };
      }
      if (check.unknown === 'unread') return reloadStep('this check');
      if (check.value === null || check.target === null) return null;
      const target = words.money(Math.round(check.target));
      return {
        title: `Your own number: ${target}`,
        thenText: `reach your own number, ${target}`,
        why: `You're at ${words.money(Math.round(check.value))}. At ${rateText(facts.withdrawalRatePct)}% a year, ${target} pays for a year of more than enough.`,
        whyHere: `${words.money(gapOf(check.target, check.value))} to go.`,
        action: open('#retirement', 'Retirement'),
        meter: moneyMeter(check, words),
        fine: null,
      };
    }
  }
}

/** The checks not met from the current circle out, in order, each with its circle. */
function unmetFrom(placement: Placement): { circle: CircleNumber; check: Check }[] {
  const out: { circle: CircleNumber; check: Check }[] = [];
  for (const place of placement.circles) {
    if (placement.current === null || place.circle < placement.current) continue;
    for (const check of place.checks) {
      if (check.met !== true) out.push({ circle: place.circle, check });
    }
  }
  return out;
}

export interface NextStepInput {
  placement: Placement;
  facts: GuidanceFacts;
  /** Getting started's steps: read while less than a year is on file. */
  orientation: readonly OrientationStep[] | null;
  words: NextStepWords;
}

const ALL_REACHED: NextStep = {
  id: 'all-reached',
  circle: null,
  title: "You've reached all seven circles.",
  why: 'Every check the circles hold is met, from a year on file to your own number.',
  whyHere: 'Every check the circles hold is met, from a year on file to your own number.',
  action: { kind: 'circles', hash: '#progress', label: 'See all seven circles' },
  meter: null,
  then: null,
  fine: null,
};

/**
 * The step when no check from the current circle out has one of its own (a check not known with no
 * words for it): open that circle, whose checks say which one is not known yet.
 */
function circleStep(circle: CircleNumber, placement: Placement): NextStep {
  const name = CIRCLE_NAMES[circle];
  const next = placement.next?.circle === circle ? placement.next.check : null;
  return {
    id: next ?? `circle-${circle}`,
    circle,
    title: `See what ${name} still needs`,
    why: `${name} has a check that what's on file can't settle yet. Its own view says which.`,
    whyHere: 'The checks below say which one is not known yet.',
    action: { kind: 'circles', hash: `#progress/${circle}`, label: `Open ${name}` },
    meter: null,
    then: null,
    fine: null,
  };
}

/** The step the circles point to now. */
export function nextStepOf({ placement, facts, orientation, words }: NextStepInput): NextStep {
  const current = placement.current;
  if (current === null) return ALL_REACHED;
  if (!facts.firm && orientation && orientation.length > 0) {
    const [first, ...rest] = orientation;
    return {
      id: first.id,
      circle: current,
      title: first.title,
      why: first.reason,
      // A year on file's check says how a month counts, and the key figure the months there are.
      whyHere:
        first.id === 'import-year' ? monthsToGo(Math.min(facts.monthsInYear, 12)) : first.reason,
      action: open(first.link.hash, first.link.label),
      meter:
        first.id === 'import-year'
          ? {
              kind: 'cells',
              on: Math.min(facts.monthsInYear, 12),
              left: `${Math.min(facts.monthsInYear, 12)} of 12 months on file`,
              right: 'A year',
            }
          : null,
      then: thenLine(rest.slice(0, 2).map((step) => lowerFirst(step.title))),
      fine: null,
      article: first.article,
    };
  }
  const steps = unmetFrom(placement)
    .map(({ circle, check }) => ({ circle, check, words: stepFor(check, facts, current, words) }))
    .filter(
      (step): step is { circle: CircleNumber; check: Check; words: StepWords } =>
        step.words !== null
    );
  const [first, ...rest] = steps;
  // A circle is still to reach, so never "all seven": with no step from it out, its view says what
  // it reads.
  if (!first) return circleStep(current, placement);
  // Checks that wait on the same thing (accounts that didn't load, an account to add) are one step.
  // The withdrawal rate is said from Work optional only, where it is the step itself: as a then,
  // three circles off, it followed a savings point as if it came next (review M15).
  const later: string[] = [];
  for (const step of rest) {
    if (step.check.id === 'work-optional') continue;
    const text = step.words.thenText;
    if (text !== first.words.thenText && !later.includes(text)) later.push(text);
    if (later.length === 2) break;
  }
  return {
    id: first.check.id,
    circle: first.circle,
    title: first.words.title,
    why: first.words.why,
    whyHere: first.words.whyHere === undefined ? first.words.why : first.words.whyHere,
    action: first.words.action,
    meter: first.words.meter,
    then: thenLine(later),
    fine: first.words.fine,
    article: first.words.article,
  };
}

/**
 * Your next step on Dashboard once Getting started is hidden (review M14). The card it replaces led
 * with Getting started's first step, and Hide brought the same step straight back; it leads with
 * the next one on that list while there is one. With one step left that is the step, and with a
 * year on file Getting started is not shown, so nothing is skipped.
 */
export function nextStepOnceHidden(input: NextStepInput): NextStep {
  const { facts, orientation } = input;
  if (facts.firm || !orientation || orientation.length < 2) return nextStepOf(input);
  return nextStepOf({ ...input, orientation: orientation.slice(1) });
}

/** The circle's name for the step's chip. */
export const stepCircleName = (step: NextStep): string | null =>
  step.circle === null ? null : CIRCLE_NAMES[step.circle];
