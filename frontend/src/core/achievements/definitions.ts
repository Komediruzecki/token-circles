/**
 * The badges and their bands. Data only: rules live in evaluate.ts, art in
 * components/badgeGlyphs.ts, the words in badges.messages.ts. `share` is the one line on the share
 * card.
 *
 * Four bands, so there is always one rung within reach and one far enough away to aim at.
 * Legacy is the top: it holds only things that take five years or a lifetime of entries, and
 * almost nobody will fill it, which is the point.
 */
import { BADGES } from './badges.messages'

export type Band = 'beginnings' | 'building' | 'mastery' | 'legacy'

export type AchievementId =
  | 'first-entry'
  | 'first-import'
  | 'first-budget'
  | 'named-everything'
  | 'goal-in-sight'
  | 'one-month'
  | 'a-quarter'
  | 'saver-x3'
  | 'held-the-line'
  | 'goal-reached'
  | 'half-a-year'
  | 'a-year'
  | 'saver-x6'
  | 'two-years'
  | 'own-the-stack'
  | 'three-years'
  | 'five-years'
  | 'ten-years'
  | 'twenty-years'
  | 'hundred-entries'
  | 'thousand-entries'
  | 'five-thousand-entries'
  | 'ten-thousand-entries'
  | 'twenty-thousand-entries'
  | 'the-comeback'
  | 'clean-sweep'
  | 'reconciled'
  | 'ahead-of-plan'
  | 'the-full-picture'
  | 'perfect-year'
  | 'under-budget-six'
  | 'rainy-day'
  | 'debt-free'
  | 'every-month'

export interface AchievementDef {
  id: AchievementId
  band: Band
  name: string
  /** How it is earned, as shown in the panel. */
  rule: string
  /** First-person line for the share card. */
  share: string
}

const band = (id: Band, rings: number) => ({
  rings,
  get label() {
    return BADGES.band(id)
  },
})

export const BANDS: Readonly<Record<Band, { readonly label: string; readonly rings: number }>> = {
  beginnings: band('beginnings', 1),
  building: band('building', 2),
  mastery: band('mastery', 3),
  legacy: band('legacy', 4),
}

/** Transaction counts that earn a volume badge, ascending. */
export const VOLUME_STEPS = [100, 1_000, 5_000, 10_000, 20_000] as const

/** A badge with its words, each read as it is asked for, in the language of the moment. */
const badge = (id: AchievementId, band: Band): AchievementDef => ({
  id,
  band,
  get name() {
    return BADGES.name(id)
  },
  get rule() {
    return BADGES.rule(id)
  },
  get share() {
    return BADGES.share(id)
  },
})

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  badge('first-entry', 'beginnings'),
  badge('first-import', 'beginnings'),
  badge('first-budget', 'beginnings'),
  badge('named-everything', 'beginnings'),
  badge('goal-in-sight', 'beginnings'),
  badge('hundred-entries', 'beginnings'),
  badge('one-month', 'building'),
  badge('a-quarter', 'building'),
  badge('saver-x3', 'building'),
  badge('held-the-line', 'building'),
  badge('goal-reached', 'building'),
  badge('the-comeback', 'building'),
  badge('clean-sweep', 'building'),
  badge('reconciled', 'building'),
  badge('ahead-of-plan', 'building'),
  badge('the-full-picture', 'building'),
  badge('thousand-entries', 'building'),
  badge('half-a-year', 'mastery'),
  badge('a-year', 'mastery'),
  badge('saver-x6', 'mastery'),
  badge('two-years', 'mastery'),
  badge('perfect-year', 'mastery'),
  badge('under-budget-six', 'mastery'),
  badge('rainy-day', 'mastery'),
  badge('debt-free', 'mastery'),
  badge('every-month', 'mastery'),
  badge('three-years', 'mastery'),
  badge('five-thousand-entries', 'mastery'),
  badge('ten-thousand-entries', 'mastery'),
  badge('own-the-stack', 'mastery'),
  badge('five-years', 'legacy'),
  badge('ten-years', 'legacy'),
  badge('twenty-years', 'legacy'),
  badge('twenty-thousand-entries', 'legacy'),
]

export const achievementById = (id: AchievementId): AchievementDef =>
  ACHIEVEMENTS.find((a) => a.id === id) as AchievementDef
