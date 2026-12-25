/**
 * The questions the benchmarks gate holds back (questions.ts): how a person lives, and the free money
 * of their country. A production build has none of them, so read them behind HELD_BACK_COPY alone.
 */
import { defineCopy, select } from '../i18n/copy';

const EN = {
  tenure: 'How do you live?',
  tenureHint: 'Renting and owning are compared with different figures.',
  // The UK's figures tell private and social renters apart. Elsewhere renting is one answer.
  lives: select({
    rent: 'Rent',
    rentPrivate: 'Rent privately',
    rentSocial: 'Rent social housing',
    mortgage: 'Own with a mortgage',
    outright: 'Own outright',
    family: 'Live with family',
  }),

  // For who lives in one of these four: the next step's title, its name among a circle's checks,
  // and the question itself.
  freeMoneyStep: select({
    DE: 'Check your employer pension top-up',
    HR: 'Check the 3rd pillar pension bonus',
    UK: 'Check your workplace pension',
    US: 'Check your employer retirement match',
  }),
  freeMoneyCheck: select({
    DE: 'Employer pension top-up',
    HR: '3rd pillar state bonus',
    UK: 'Workplace pension match',
    US: 'Employer retirement match',
  }),
  freeMoney: select({
    DE: 'Does your employer offer a company pension via salary conversion? Where it saves social contributions, employers add a 15% top-up to what you put in.',
    HR: 'Do you contribute to a voluntary 3rd pillar pension fund? Croatia adds a 15% state bonus each year on up to EUR 663.61 you put in (up to EUR 99.54 extra).',
    UK: 'Are you enrolled in your workplace pension? While you stay in, your employer adds at least 3% of your qualifying earnings on top of your pay.',
    US: 'Does your employer match your 401(k) or retirement plan contributions? Putting in enough for the full match is free money worth claiming before extra debt payoff.',
  }),

  yes: 'Yes',
  no: 'No',
  notSure: 'Not sure',
  // Germany.
  useIt: 'I use it',
  offeredNotUsed: 'Offered, not using it',
  notOffered: 'Not offered',
  // The UK.
  optedOut: 'I opted out',
  // The United States.
  allOfIt: 'Yes, all of it',
  someOfIt: 'Some of it',
  noMatch: 'No match',
} as const;

export type HeldBackQuestionMessages = typeof EN;
export const HELD_BACK_QUESTIONS = /* @__PURE__ */ defineCopy('i18n:held-back-questions', EN);
