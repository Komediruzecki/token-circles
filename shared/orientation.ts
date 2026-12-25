/**
 * Getting started: the next steps a person's own data says are worth taking. Each rule reads a
 * few counts the app already has in both storage modes (OrientationFacts) and either applies or
 * does not. The steps that apply come back in rule order, and the first NEXT_STEPS_SHOWN are the
 * ones shown, on the setup wizard's last step and on Dashboard.
 *
 * Every step says why in the person's own counts, months and days, never in amounts, and links to
 * the page where it is done. Rules carry stable ids, so a rule added later goes in its place in
 * RULES without moving the others: a first print goes at the end.
 */
import { SUBSCRIPTION_SCAN_HASH } from './billsRoute';
import { addCalendarMonths } from './calendarMonths';
import { monthName as nameOfMonth } from './dateFormat';
import { FIRST_CUSHION_MONTHS } from './guidance/circles';
import { formatPercent } from './i18n/format';
import { BANK_IMPORT_HASH } from './importRoute';
import { ORIENTATION } from './orientation.messages';
import { TRACKED_MONTH_MIN_TRANSACTIONS, YEAR_ON_FILE_MONTHS } from './trackedMonths';
import type { ArticleId } from './articles';

export type OrientationStepId =
  | 'import-year'
  | 'review-subscriptions'
  | 'sort-uncategorised'
  | 'budget-top-category'
  | 'heavy-month'
  | 'cushion'
  | 'loan-payoff';

/** What the rules read. The counts are the profile's own; months are 'YYYY-MM'. */
export interface OrientationFacts {
  /** YYYY-MM-DD. The last full month is the one before it. */
  today: string;
  /** Tracked months in the year window that ends this month (trackedMonthsInYearWindow). */
  trackedMonthsInYear: number;
  /** Subscriptions the scan proposes that are not bills yet, low-confidence guesses aside. */
  subscriptionsSpotted: number;
  /**
   * Of those, the ones the scan would add as bills, not subscriptions: regular payments like the
   * rent. The step says "regular payments" while there is one.
   */
  billsSpotted: number;
  /** Entries on file that take a category: everything but transfers. */
  entries: number;
  /** Of those, how many have none. */
  uncategorised: number;
  /**
   * The category spent on most in the last full month with no budget and no bill behind it, a
   * catch-all such as Other left out; `notCounting` names the catch-all when it spent more.
   */
  topUnbudgeted: { categoryId: number; name: string; notCounting?: string } | null;
  /** The last full month, when it spent more than it earned. */
  heavyMonth: string | null;
  /** Loans on file. */
  loans: number;
  /**
   * The money the person can reach, in months of what they need every month, or of what they
   * spend (`cushionAgainst`), as shared/guidance/facts.ts `cushionOf` reads it. Null while either
   * is unknown: fewer than three tracked months, or no savings, cash or current account on file.
   */
  cushionMonths: number | null;
  /**
   * What those months are of: what the person needs, or what they spend while nothing says any of
   * it is needed (`Cushion.against`). The step says which.
   */
  cushionAgainst: 'needs' | 'spending';
}

/** One step. Its texts are read when they are asked for, in the language of that moment. */
export interface OrientationStep {
  id: OrientationStepId;
  title: string;
  /** Why this step, in the person's own counts and months. */
  reason: string;
  /** Where the step is done: a hash route, and the page's name. */
  link: { hash: string; label: string };
  /** The article on about.tokencircles.com that answers the step's why (shared/articles.ts). */
  article?: ArticleId;
}

/** How many steps are shown at once. */
export const NEXT_STEPS_SHOWN = 3;

/** A month of cushion in days, as the cushion step counts them. */
export const DAYS_IN_A_MONTH = 30;

/** 'September' for '2026-09', the same in every time zone. */
export const monthName = (month: string): string => nameOfMonth(month, 'long');

/** The last full month before `today` (YYYY-MM-DD), as 'YYYY-MM'. */
export function lastFullMonth(today: string): string {
  return addCalendarMonths(`${today.slice(0, 7)}-01`, -1).slice(0, 7);
}

/**
 * The share of entries without a category, as the whole percent the step shows. The step applies
 * above 10, read from this same number, so its reason never says "10%" for a share that counts as
 * more than one in ten.
 */
const unsortedPercent = (uncategorised: number, entries: number): number =>
  entries > 0 ? Math.round((uncategorised * 100) / entries) : 0;

/** The step of a rule that applies: its texts as what reads them, so they follow the language. */
interface StepWords {
  title: () => string;
  reason: () => string;
  hash: string;
  page: Parameters<typeof ORIENTATION.page>[0];
  article?: ArticleId;
}

interface Rule {
  id: OrientationStepId;
  /** The step when the rule applies to these facts, or null. */
  step: (facts: OrientationFacts) => StepWords | null;
}

/**
 * The import-year step's reason, which Your next step gives too (guidance/nextStep.ts): "3 of 12
 * months tracked. A month counts once it holds 3 entries."
 */
export function importYearReason(trackedMonthsInYear: number): string {
  return ORIENTATION.importReason({
    // It stops at the twelve a year needs, as monthsTrackedOfAYear does (trackedMonths.ts).
    n: Math.min(trackedMonthsInYear, YEAR_ON_FILE_MONTHS),
    of: YEAR_ON_FILE_MONTHS,
    entries: TRACKED_MONTH_MIN_TRANSACTIONS,
  });
}

const RULES: Rule[] = [
  {
    id: 'import-year',
    // A year on file (shared/trackedMonths.ts), counted of the twelve it needs as every surface
    // counts it (review M8). "Of 12" keeps it apart from the badges' and the streak's months in a
    // row. The link opens the Bank Imports tab, where a statement from a bank the app knows is
    // read as it is (review M4).
    step: ({ trackedMonthsInYear: n }) => {
      if (n >= YEAR_ON_FILE_MONTHS) return null;
      return {
        title: () => (n === 0 ? ORIENTATION.importYear : ORIENTATION.importRest),
        reason: () => importYearReason(n),
        hash: BANK_IMPORT_HASH,
        page: 'import',
        article: 'bank-year',
      };
    },
  },
  {
    id: 'review-subscriptions',
    step: ({ subscriptionsSpotted: n, billsSpotted }) => {
      if (n <= 0) return null;
      return {
        // "Subscriptions" only when every find is one; a rent or a co-pay is a regular payment.
        title: () =>
          billsSpotted > 0 ? ORIENTATION.reviewRegular(n) : ORIENTATION.reviewSubscriptions(n),
        reason: () => ORIENTATION.reviewReason(n),
        hash: SUBSCRIPTION_SCAN_HASH,
        page: 'bills',
      };
    },
  },
  {
    id: 'sort-uncategorised',
    step: ({ uncategorised: n, entries }) => {
      const share = unsortedPercent(n, entries);
      if (share <= 10) return null;
      return {
        title: () => ORIENTATION.sort(n),
        reason: () => ORIENTATION.sortReason({ share: formatPercent(share) }),
        hash: '#transactions?uncategorised=1',
        page: 'transactions',
      };
    },
  },
  {
    id: 'budget-top-category',
    step: ({ topUnbudgeted, today }) => {
      if (topUnbudgeted === null) return null;
      const { name, notCounting: leftOut } = topUnbudgeted;
      const month = () => monthName(lastFullMonth(today));
      return {
        title: () => ORIENTATION.budget({ category: name }),
        reason: () =>
          leftOut === undefined
            ? ORIENTATION.budgetReason({ month: month() })
            : ORIENTATION.budgetReasonBut({ leftOut, month: month() }),
        hash: '#budgets',
        page: 'budgets',
      };
    },
  },
  {
    id: 'heavy-month',
    step: ({ heavyMonth }) => {
      if (heavyMonth === null) return null;
      return {
        title: () => ORIENTATION.heavyMonth({ month: monthName(heavyMonth) }),
        reason: () => ORIENTATION.heavyMonthReason({ month: monthName(heavyMonth) }),
        // Analytics shows a year at a time; Transactions shows the month.
        hash: `#transactions?period=${heavyMonth}`,
        page: 'transactions',
        article: 'one-month',
      };
    },
  },
  {
    id: 'cushion',
    // Breathing room, the third circle (shared/guidance/circles.ts): a month of what is needed every
    // month, in money the person can reach. The days are whole ones, so the step never says 30.
    // While nothing says what is needed, all of what is spent counts, and the step says so.
    step: ({ cushionMonths, cushionAgainst }) => {
      if (cushionMonths === null || cushionMonths >= FIRST_CUSHION_MONTHS) return null;
      const days = Math.floor(cushionMonths * DAYS_IN_A_MONTH);
      return {
        title: () => ORIENTATION.cushion,
        reason: () => {
          if (days === 0) return ORIENTATION.cushionNone(cushionAgainst);
          return cushionAgainst === 'spending'
            ? ORIENTATION.cushionOfSpending(days)
            : ORIENTATION.cushionOfNeeds(days);
        },
        hash: '#goals',
        page: 'goals',
        article: 'first-cushion',
      };
    },
  },
  {
    id: 'loan-payoff',
    step: ({ loans }) => {
      if (loans <= 0) return null;
      return {
        title: () => ORIENTATION.loans(loans),
        reason: () => ORIENTATION.loansReason(loans),
        hash: '#loans',
        page: 'loans',
      };
    },
  },
];

/** The rule ids, in the order their steps are listed. */
export const ORIENTATION_RULES: readonly OrientationStepId[] = RULES.map((rule) => rule.id);

/** Every step whose rule applies, in rule order. */
export function orientationSteps(facts: OrientationFacts): OrientationStep[] {
  const steps: OrientationStep[] = [];
  for (const rule of RULES) {
    const step = rule.step(facts);
    if (step === null) continue;
    steps.push({
      id: rule.id,
      get title() {
        return step.title();
      },
      get reason() {
        return step.reason();
      },
      link: {
        hash: step.hash,
        get label() {
          return ORIENTATION.page(step.page);
        },
      },
      article: step.article,
    });
  }
  return steps;
}

/** The steps shown: the first NEXT_STEPS_SHOWN that apply. */
export function nextSteps(facts: OrientationFacts): OrientationStep[] {
  return orientationSteps(facts).slice(0, NEXT_STEPS_SHOWN);
}
