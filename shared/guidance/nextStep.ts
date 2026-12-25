/**
 * Your next step (design.md section 2.1, circles part 2): the one step the circles point to, on
 * Progress and on Dashboard. Pure, with the money and month formatters passed in.
 *
 * - **Less than a year on file**: Getting started's first step (shared/orientation.ts), and "Then:"
 *   its next two. The circles are not firm yet, so they name no step (`Placement.next` is null).
 * - **A year on file**: the current circle's first check not met, in the method's order, and
 *   "Then:" the next two not met, crossing into the circles further out. The optional free-money
 *   check is asked once; once answered, whatever the answer, it never holds the step back.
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
  unreadOf,
} from './circles';
import { LEDGER } from './circles.messages';
import { debtName, flooredMonths, gapOf, monthsText, rateText, shareOf } from './ledger';
import { NEXT_STEP } from './nextStep.messages';
import { freeMoneyQuestion } from './questions';
import { QUESTIONS } from './questions.messages';
import { formatList, formatPercent } from '../i18n/format';
import { DAYS_IN_A_MONTH, importYearReason } from '../orientation';
import { ORIENTATION } from '../orientation.messages';
import type { Check, CheckId, CircleNumber, Placement } from './circles';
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
  /** The steps in it alone, for the card that writes "After this:" in bold. */
  thenSteps: string | null;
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

type Page = Parameters<typeof NEXT_STEP.page>[0];

const open = (hash: string, page: Page): StepAction => ({
  kind: 'open',
  hash,
  label: NEXT_STEP.open({ page: NEXT_STEP.page(page) }),
});

/** In a circle's view, a year on file's step: "5 months to go." The check says how a month counts. */
const monthsToGo = (n: number): string => NEXT_STEP.monthsToGo(12 - n);

/** The months of a year there are, as twelve cells. */
const monthsMeter = (monthsInYear: number): StepMeter => {
  const n = Math.min(monthsInYear, 12);
  return { kind: 'cells', on: n, left: NEXT_STEP.monthsOnFile({ n }), right: NEXT_STEP.aYear };
};

/** "Set a budget" as "After this:" lists it. The titles it is given all start with what to do. */
const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

/** What comes after the step, whole and without its "After this:"; null for nothing. */
function thenLine(steps: readonly string[]): Pick<NextStep, 'then' | 'thenSteps'> {
  if (steps.length === 0) return { then: null, thenSteps: null };
  const thenSteps = formatList(steps);
  return { then: NEXT_STEP.then({ after: NEXT_STEP.after, steps: thenSteps }), thenSteps };
}

/** A bar's share: below 1 while the check is not met, whatever the rounding. */
const barShare = (value: number, target: number, met: boolean): number =>
  target > 0 ? Math.max(0, Math.min(met ? 1 : 0.999, value / target)) : met ? 1 : 0;

function cushionMeter(facts: GuidanceFacts, target: number, met: boolean): StepMeter | null {
  const months = facts.cushionMonths;
  if (months === null || months === Infinity) return null;
  const left =
    months < 1
      ? NEXT_STEP.days(Math.floor(months * DAYS_IN_A_MONTH))
      : NEXT_STEP.months(flooredMonths(months), { n: monthsText(months) });
  return {
    kind: 'bar',
    share: barShare(months, target, met),
    left,
    right: NEXT_STEP.months(target),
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

/** The step while `what` waits on the accounts or the portfolio to be read. */
function reloadStep(
  what: Parameters<typeof NEXT_STEP.accountsUnread>[0],
  facts: GuidanceFacts
): StepWords {
  const unread = unreadOf(facts);
  return {
    title: NEXT_STEP.reloadIt(unread),
    thenText: NEXT_STEP.reloadItThen(unread),
    why: unread === 'accounts' ? NEXT_STEP.accountsUnread(what) : NEXT_STEP.portfolioUnread(what),
    action: { kind: 'reload', label: NEXT_STEP.reload },
    meter: null,
    fine: null,
  };
}

const noAccountStep = (): StepWords => ({
  title: NEXT_STEP.addAccounts,
  thenText: NEXT_STEP.addAccountsThen,
  why: NEXT_STEP.addAccountsWhy,
  action: open('#accounts', 'accounts'),
  meter: null,
  fine: null,
});

const noSpendingStep = (): StepWords => ({
  title: NEXT_STEP.importSpending,
  thenText: NEXT_STEP.importSpendingThen,
  why: NEXT_STEP.importSpendingWhy({ circle: CIRCLE_NAMES[1] }),
  // Clear picture's view shows the sorted check under it.
  whyHere: NEXT_STEP.importSpendingHere,
  action: open('#import', 'import'),
  meter: null,
  fine: null,
});

/** "One yearly bill on Bills comes to €600 a year: about €50 a month." */
export function yearlyWhy(facts: GuidanceFacts, words: LedgerWords): string {
  const bills = facts.yearlyBills!;
  return NEXT_STEP.yearlyBillsWhy(bills.count, {
    amount: words.money(Math.round(bills.perYear)),
    monthly: words.money(Math.ceil(bills.perMonth)),
  });
}

function debtStep(facts: GuidanceFacts, check: Check, words: NextStepWords): StepWords | null {
  if (check.unknown === 'unread') return reloadStep('debt', facts);
  // Nothing is asked about a debt: the card question was dropped on 16 Nov 2026, and debtsOf counts
  // a card too new to say as carried, so the check is never left waiting on an answer.
  const debt: Debt | undefined = facts.debts.find((one) => one.expensive === true);
  if (!debt) return null;
  const named = { debt: debtName(debt) };
  const circle = CIRCLE_NAMES[4];
  if (debt.kind === 'loan') {
    return {
      title: NEXT_STEP.payOff(named),
      thenText: NEXT_STEP.payOffThen(named),
      why: NEXT_STEP.payOffWhy({ rate: rateText(debt.rate ?? 0), circle }),
      // Its rate is on Your numbers' debts, and the circle's line asks for no debt at 10% or more.
      whyHere: null,
      action: open(debt.id === null ? '#loans' : `#loans/${debt.id}/compare`, 'loans'),
      meter: null,
      fine: LEDGER.rateNote,
    };
  }
  const owed = words.money(Math.round(debt.owed));
  if (debt.rate === null) {
    return {
      title: NEXT_STEP.noRate({ ...named, owed }),
      thenText: NEXT_STEP.noRateThen(named),
      why: NEXT_STEP.noRateWhy({ page: NEXT_STEP.page('accounts') }),
      action: open('#accounts', 'accounts'),
      meter: null,
      fine: LEDGER.rateNote,
    };
  }
  const costs = { ...named, rate: rateText(debt.rate) };
  return {
    title: NEXT_STEP.rate(costs),
    thenText: NEXT_STEP.rateThen(costs),
    why: NEXT_STEP.rateWhy({ owed, circle }),
    // What it carries is on Your numbers' debts; the title has the rate.
    whyHere: null,
    action: open('#accounts', 'accounts'),
    meter: null,
    fine: LEDGER.rateNote,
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
        title: n === 0 ? ORIENTATION.importYear : ORIENTATION.importRest,
        thenText: n === 0 ? NEXT_STEP.importYearThen : NEXT_STEP.importRestThen,
        why: importYearReason(n),
        whyHere: monthsToGo(n),
        action: open('#import', 'import'),
        meter: monthsMeter(n),
        fine: null,
        article: 'bank-year',
      };
    }
    case 'sorted': {
      // No spending on file leaves nothing to sort, and the check not known. The likely cause is
      // that the account the spending goes out of is not imported, so that is the step.
      if (check.unknown !== null || facts.sortedShare === null) return noSpendingStep();
      const sorted = shareOf(facts.sortedShare, 100, false);
      const share = formatPercent(sorted);
      const asked = formatPercent(SORTED_SHARE);
      return {
        title: NEXT_STEP.sort,
        thenText: NEXT_STEP.sortThen,
        why: NEXT_STEP.sortWhy({ share, circle: CIRCLE_NAMES[1], asked }),
        whyHere: NEXT_STEP.sortHere({ share: formatPercent(SORTED_SHARE - sorted) }),
        action: open('#transactions?uncategorised=1', 'transactions'),
        meter: {
          kind: 'bar',
          share: barShare(facts.sortedShare, SORTED_SHARE, met),
          left: NEXT_STEP.sorted({ share }),
          right: asked,
        },
        fine: null,
      };
    }
    case 'own-income': {
      // Short on own income, with what might be invested to cover it unread: read that first.
      if (check.unknown === 'unread') return reloadStep('income', facts);
      if (check.value === null || check.target === null) return null;
      const gap = words.money(gapOf(check.target, check.value));
      const support = facts.income !== null && facts.income - check.value >= 0.5;
      // The averages' months are finished ones, this month left out (review M10).
      const n = facts.months.length;
      return {
        title: NEXT_STEP.closeGap({ gap }),
        thenText: NEXT_STEP.closeGapThen({ gap }),
        why: support ? NEXT_STEP.gapWhyOwn(n, { gap }) : NEXT_STEP.gapWhy(n, { gap }),
        // The title says the gap; Your numbers, what came in and went out.
        whyHere: support ? NEXT_STEP.gapHereOwn(n) : NEXT_STEP.gapHere(n),
        action: open('#budgets', 'budgets'),
        meter: {
          kind: 'bar',
          share: barShare(Math.max(0, check.value), check.target, met),
          left: NEXT_STEP.cameIn({ amount: words.money(Math.round(Math.max(0, check.value))) }),
          right: NEXT_STEP.wentOut({ amount: words.money(Math.round(check.target)) }),
        },
        fine: null,
      };
    }
    case 'first-cushion': {
      if (check.unknown === 'unread') return reloadStep('cushion', facts);
      if (check.unknown === 'not-on-file') return noAccountStep();
      const days = Math.floor((facts.cushionMonths ?? 0) * DAYS_IN_A_MONTH);
      const spending = facts.unsure.all;
      const covers = spending ? ORIENTATION.cushionOfSpending : ORIENTATION.cushionOfNeeds;
      return {
        // Getting started's words for the same step (shared/orientation.ts, `cushion`).
        title: ORIENTATION.cushion,
        thenText: NEXT_STEP.firstCushionThen,
        why: days === 0 ? ORIENTATION.cushionNone(spending ? 'spending' : 'needs') : covers(days),
        // The days are the key figure over it; the gap is what to put by.
        whyHere:
          facts.liquid === null || facts.essentials === null
            ? undefined
            : NEXT_STEP.toGo({
                gap: words.money(gapOf(FIRST_CUSHION_MONTHS * facts.essentials, facts.liquid)),
              }),
        action: open('#goals', 'goals'),
        meter: cushionMeter(facts, FIRST_CUSHION_MONTHS, met),
        fine: null,
        article: 'first-cushion',
      };
    }
    case 'free-money': {
      const question = freeMoneyQuestion(facts.region);
      // Optional check: ask once when unanswered; once answered, advance to the next step.
      if (!question || check.met !== null) return null;
      return {
        title: question.title,
        thenText: lowerFirst(question.title),
        why: question.question,
        action: { kind: 'question', question: 'free-money' },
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
          title: QUESTIONS.yearlyBills,
          thenText: NEXT_STEP.yearlyBillsThen,
          why: yearlyWhy(facts, words),
          action: { kind: 'question', question: 'yearly-bills' },
          meter: null,
          fine: null,
        };
      }
      const amount = words.money(Math.ceil(facts.yearlyBills.perMonth));
      return {
        title: NEXT_STEP.setAside({ amount }),
        thenText: NEXT_STEP.setAsideThen({ amount }),
        why: yearlyWhy(facts, words),
        action: open('#goals', 'goals'),
        meter: null,
        fine: null,
      };
    }
    case 'solid-cushion':
    case 'full-cushion': {
      if (check.unknown === 'unread') return reloadStep('cushion', facts);
      if (check.unknown === 'not-on-file') return noAccountStep();
      if (facts.liquid === null || facts.essentials === null) return null;
      const target = check.id === 'solid-cushion' ? SOLID_CUSHION_MONTHS : FULL_CUSHION_MONTHS;
      const gap = words.money(gapOf(target * facts.essentials, facts.liquid));
      return check.id === 'solid-cushion'
        ? {
            title: NEXT_STEP.solidCushion,
            thenText: NEXT_STEP.solidCushionThen,
            why: NEXT_STEP.solidCushionWhy({
              gap,
              liquid: words.money(Math.round(facts.liquid)),
              month: words.money(Math.round(facts.essentials)),
            }),
            whyHere: NEXT_STEP.toGo({ gap }),
            action: open('#goals', 'goals'),
            meter: cushionMeter(facts, target, met),
            fine: null,
          }
        : {
            title: NEXT_STEP.fullCushion,
            thenText: NEXT_STEP.fullCushionThen,
            why: NEXT_STEP.fullCushionWhy({ gap }),
            action: open('#goals', 'goals'),
            meter: cushionMeter(facts, target, met),
            fine: null,
          };
    }
    case 'two-years': {
      if (check.unknown === 'unread') return reloadStep('this', facts);
      if (check.value === null || check.target === null) return null;
      const gap = words.money(gapOf(check.target, check.value));
      const onePoint = facts.income !== null && facts.income > 0 ? facts.income / 100 : null;
      const more = onePoint === null ? null : words.money(Math.max(1, Math.ceil(onePoint)));
      return {
        title: more === null ? NEXT_STEP.saveMore : NEXT_STEP.keepMore({ amount: more }),
        thenText: more === null ? NEXT_STEP.saveMoreThen : NEXT_STEP.keepMoreThen({ amount: more }),
        why:
          more === null
            ? NEXT_STEP.toTwoYears({ gap })
            : NEXT_STEP.keepMoreWhy({ circle: CIRCLE_NAMES[5] }),
        whyHere: NEXT_STEP.toTwoYears({ gap }),
        action: open('#goals', 'goals'),
        meter: moneyMeter(check, words),
        fine: null,
      };
    }
    case 'work-optional': {
      if (check.unknown === 'unread') return reloadStep('this', facts);
      if (check.value === null || check.target === null) return null;
      return {
        title: NEXT_STEP.withdrawal,
        thenText: NEXT_STEP.withdrawalThen,
        why: NEXT_STEP.withdrawalWhy({
          rate: rateText(facts.withdrawalRatePct),
          target: words.money(Math.round(check.target)),
          value: words.money(Math.round(check.value)),
        }),
        // Both figures are the key figure; the rate is on Your numbers, with its link.
        whyHere: NEXT_STEP.withdrawalHere,
        action: open('#retirement', 'retirement'),
        meter: moneyMeter(check, words),
        fine: null,
      };
    }
    case 'enough': {
      if (facts.enoughPerYear === null) {
        // Asked once Work optional is reached, as the ledger's row says; not listed before.
        if (current !== 7) return null;
        return {
          title: QUESTIONS.enough,
          thenText: NEXT_STEP.enoughThen,
          why: NEXT_STEP.enoughWhy({ circle: CIRCLE_NAMES[6] }),
          action: { kind: 'question', question: 'enough' },
          meter: null,
          fine: null,
        };
      }
      if (check.unknown === 'unread') return reloadStep('this', facts);
      if (check.value === null || check.target === null) return null;
      const target = words.money(Math.round(check.target));
      return {
        title: NEXT_STEP.ownNumber({ target }),
        thenText: NEXT_STEP.ownNumberThen({ target }),
        why: NEXT_STEP.ownNumberWhy({
          value: words.money(Math.round(check.value)),
          rate: rateText(facts.withdrawalRatePct),
          target,
        }),
        whyHere: NEXT_STEP.toGo({ gap: words.money(gapOf(check.target, check.value)) }),
        action: open('#retirement', 'retirement'),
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

const allReached = (): NextStep => ({
  id: 'all-reached',
  circle: null,
  title: NEXT_STEP.allReached,
  why: NEXT_STEP.allReachedWhy,
  whyHere: NEXT_STEP.allReachedWhy,
  action: { kind: 'circles', hash: '#progress', label: NEXT_STEP.seeAll },
  meter: null,
  ...thenLine([]),
  fine: null,
});

/**
 * The step when no check from the current circle out has one of its own (a check not known with no
 * words for it): open that circle, whose checks say which one is not known yet.
 */
function circleStep(circle: CircleNumber, placement: Placement): NextStep {
  const named = { circle: CIRCLE_NAMES[circle] };
  const next = placement.next?.circle === circle ? placement.next.check : null;
  return {
    id: next ?? `circle-${circle}`,
    circle,
    title: NEXT_STEP.seeCircle(named),
    why: NEXT_STEP.seeCircleWhy(named),
    whyHere: NEXT_STEP.seeCircleHere,
    action: {
      kind: 'circles',
      hash: `#progress/${circle}`,
      label: NEXT_STEP.open({ page: named.circle }),
    },
    meter: null,
    ...thenLine([]),
    fine: null,
  };
}

/** The step the circles point to now. */
export function nextStepOf({ placement, facts, orientation, words }: NextStepInput): NextStep {
  const current = placement.current;
  if (current === null) return allReached();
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
      action: {
        kind: 'open',
        hash: first.link.hash,
        label: NEXT_STEP.open({ page: first.link.label }),
      },
      meter: first.id === 'import-year' ? monthsMeter(facts.monthsInYear) : null,
      ...thenLine(rest.slice(0, 2).map((step) => lowerFirst(step.title))),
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
  const later: { id: CheckId; text: string }[] = [];
  for (const { check, words: its } of rest) {
    if (check.id === 'work-optional') continue;
    const text = its.thenText;
    if (text !== first.words.thenText && !later.some((one) => one.text === text)) {
      later.push({ id: check.id, text });
    }
    if (later.length === 2) break;
  }
  // Three months of cushion, then six: one text, which says "grow your cushion" once.
  const cushions = later[0]?.id === 'solid-cushion' && later[1]?.id === 'full-cushion';
  return {
    id: first.check.id,
    circle: first.circle,
    title: first.words.title,
    why: first.words.why,
    whyHere: first.words.whyHere === undefined ? first.words.why : first.words.whyHere,
    action: first.words.action,
    meter: first.words.meter,
    ...thenLine(cushions ? [NEXT_STEP.cushionsThen] : later.map((one) => one.text)),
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
