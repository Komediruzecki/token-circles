/**
 * The badges' ids, in the order the badges are listed (definitions.ts ACHIEVEMENTS). In a module of
 * their own so the badge store's records (records.ts, in the entry chunk) can check and order the
 * records they keep without bringing every badge's name and words into the first screen: those
 * load with the badge rules (badgeRules.ts). achievementIds.test.ts keeps the two in step.
 */
import type { AchievementId } from './definitions'

/** The toast channel badges are said on: a new message there takes the last one's place. */
export const BADGE_CHANNEL = 'achievements'

export const ACHIEVEMENT_IDS: readonly AchievementId[] = [
  'first-entry',
  'first-import',
  'first-budget',
  'named-everything',
  'goal-in-sight',
  'hundred-entries',
  'one-month',
  'a-quarter',
  'saver-x3',
  'held-the-line',
  'goal-reached',
  'the-comeback',
  'clean-sweep',
  'reconciled',
  'ahead-of-plan',
  'the-full-picture',
  'thousand-entries',
  'half-a-year',
  'a-year',
  'saver-x6',
  'two-years',
  'perfect-year',
  'under-budget-six',
  'rainy-day',
  'debt-free',
  'every-month',
  'three-years',
  'five-thousand-entries',
  'ten-thousand-entries',
  'own-the-stack',
  'five-years',
  'ten-years',
  'twenty-years',
  'twenty-thousand-entries',
]
