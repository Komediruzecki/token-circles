/**
 * The questions the circles ask once, each where its answer is first needed (guidance.md 5.5), as
 * the circle view, Your next step and Settings share them. Their words are in
 * questions.messages.ts. Every answer is kept in the answers record (answers.ts) and can be
 * changed in Settings, About this space.
 */
import type { FreeMoneyAnswer, TenureAnswer } from './answers';
import { HELD_BACK_QUESTIONS } from './heldBackQuestions.messages';
import { QUESTIONS } from './questions.messages';

/** The questions with chips. */
export type QuestionId = 'yearly-bills' | 'free-money' | 'enough';

/** An answer to choose, and what its chip says. */
export interface Choice<Answer> {
  readonly label: string;
  readonly answer: Answer;
}

/**
 * Each reads its label as its chip is drawn, so the lists below are made once: another language, or an
 * answer saved, changes what a chip says and makes no new one.
 */
const choice = /* @__NO_SIDE_EFFECTS__ */ <Answer>(
  answer: Answer,
  label: () => string
): Choice<Answer> => ({
  get label() {
    return label();
  },
  answer,
});

export const YEARLY_BILLS_OPTIONS: readonly Choice<boolean>[] = [
  choice(true, () => QUESTIONS.yes),
  choice(false, () => QUESTIONS.notYet),
];

export const SAVED_ELSEWHERE_OPTIONS: readonly Choice<boolean>[] = [
  choice(false, () => QUESTIONS.no),
  choice(true, () => QUESTIONS.yes),
];

/**
 * Whether this build carries the copy the benchmarks gate holds back
 * (frontend/src/core/guidanceGate.ts): the frontend's build defines __BENCHMARKS_SHOWN__ by the
 * gate's own test, so a production build compiles that copy out. Where nothing defines it (the
 * Worker, tests), the copy is there. HELD_BACK_QUESTIONS is read behind it alone.
 */
declare const __BENCHMARKS_SHOWN__: boolean | undefined;
const HELD_BACK_COPY = typeof __BENCHMARKS_SHOWN__ === 'undefined' || __BENCHMARKS_SHOWN__;

/** The housing card asks it while it has no answer (the benchmarks gate holds both back). */
export const tenureQuestion = (): string => (HELD_BACK_COPY ? HELD_BACK_QUESTIONS.tenure : '');
export const tenureHint = (): string => (HELD_BACK_COPY ? HELD_BACK_QUESTIONS.tenureHint : '');

const lives = /* @__NO_SIDE_EFFECTS__ */ (
  how: Parameters<typeof HELD_BACK_QUESTIONS.lives>[0],
  answer: TenureAnswer
): Choice<TenureAnswer> => choice(answer, () => HELD_BACK_QUESTIONS.lives(how));

const RENT = lives('rent', 'rentPrivate');
const RENT_PRIVATE = lives('rentPrivate', 'rentPrivate');
const RENT_SOCIAL = lives('rentSocial', 'rentSocial');
const OWN_OR_FAMILY = [
  lives('mortgage', 'mortgage'),
  lives('outright', 'outright'),
  lives('family', 'family'),
];

/**
 * The answers to "How do you live?" where `region` is compared with: the UK's figures tell private
 * and social renters apart, so only there is social housing a choice of its own (and wherever it is
 * the answer on file).
 */
export function tenureOptions(
  region: string,
  answered?: TenureAnswer
): readonly Choice<TenureAnswer>[] {
  if (!HELD_BACK_COPY) return [];
  const apart = region === 'UK' || answered === 'rentSocial';
  return [...(apart ? [RENT_PRIVATE, RENT_SOCIAL] : [RENT]), ...OWN_OR_FAMILY];
}

/** The free-money question for one region (guidance.md 5.5), and what its step is called. */
export interface FreeMoneyQuestion {
  /** The next step's title. */
  readonly title: string;
  /** The check's name in the circle view. */
  readonly check: string;
  readonly question: string;
  readonly options: readonly Choice<FreeMoneyAnswer>[];
}

type FreeMoneyRegion = 'DE' | 'HR' | 'UK' | 'US';

const asks = /* @__NO_SIDE_EFFECTS__ */ (
  region: FreeMoneyRegion,
  options: readonly Choice<FreeMoneyAnswer>[]
): FreeMoneyQuestion => ({
  get title() {
    return HELD_BACK_QUESTIONS.freeMoneyStep(region);
  },
  get check() {
    return HELD_BACK_QUESTIONS.freeMoneyCheck(region);
  },
  get question() {
    return HELD_BACK_QUESTIONS.freeMoney(region);
  },
  options: [...options, choice('not-sure', () => HELD_BACK_QUESTIONS.notSure)],
});

/** None where the build leaves the gate's copy out (HELD_BACK_COPY): no free money is asked there. */
const FREE_MONEY_QUESTIONS: Readonly<Partial<Record<FreeMoneyRegion, FreeMoneyQuestion>>> =
  !HELD_BACK_COPY
    ? {}
    : {
        DE: asks('DE', [
          choice('taken', () => HELD_BACK_QUESTIONS.useIt),
          choice('not-taken', () => HELD_BACK_QUESTIONS.offeredNotUsed),
          choice('not-offered', () => HELD_BACK_QUESTIONS.notOffered),
        ]),
        HR: asks('HR', [
          choice('taken', () => HELD_BACK_QUESTIONS.yes),
          choice('not-taken', () => HELD_BACK_QUESTIONS.no),
        ]),
        UK: asks('UK', [
          choice('taken', () => HELD_BACK_QUESTIONS.yes),
          choice('not-taken', () => HELD_BACK_QUESTIONS.optedOut),
        ]),
        US: asks('US', [
          choice('taken', () => HELD_BACK_QUESTIONS.allOfIt),
          choice('partly', () => HELD_BACK_QUESTIONS.someOfIt),
          choice('not-offered', () => HELD_BACK_QUESTIONS.noMatch),
        ]),
      };

/** The free-money question for `region`, or null where none is asked. */
export function freeMoneyQuestion(region: string): FreeMoneyQuestion | null {
  return region === 'DE' || region === 'HR' || region === 'UK' || region === 'US'
    ? (FREE_MONEY_QUESTIONS[region] ?? null)
    : null;
}
