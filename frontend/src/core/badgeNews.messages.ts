/** The message that says which badges were earned (achievements/badgeNews.ts), and its button. */
import { defineCopy, plural } from '../../../shared/i18n/copy'

const EN = {
  // The first time a profile's history is read: everything it earned at once. {badges} and {prints}
  // are the two counts here.
  badges: plural({ one: '{n} badge', other: '{n} badges' }),
  prints: plural({ one: '{n} print', other: '{n} prints' }),
  fromHistory: plural({
    one: '{n} badge earned from your history so far.',
    other: '{n} badges earned from your history so far.',
  }),
  andFirstPrint: '{badges} and your first print from your history so far.',
  andPrints: '{badges} and {prints} from your history so far.',

  // One badge.
  unlocked: 'Badge unlocked: {badge}.',
  unlockedFirstPrint: 'Badge unlocked: {badge}. Your first print is on Progress.',
  unlockedPrint: 'Badge unlocked: {badge}. A new print is on Progress.',

  // Earned while a sheet or setup was open, said together once it is shut.
  several: plural({ one: '{n} badge earned.', other: '{n} badges earned.' }),
  severalFirstPrint: plural({
    one: '{n} badge earned. Your first print is on Progress.',
    other: '{n} badges earned. Your first print is on Progress.',
  }),
  severalNewPrint: plural({
    one: '{n} badge earned. A new print is on Progress.',
    other: '{n} badges earned. A new print is on Progress.',
  }),

  seeBadges: 'See badges',
  seePrint: 'See my print',
  seePrints: 'See my prints',
} as const

export type BadgeNewsMessages = typeof EN
export const BADGE_NEWS = /* @__PURE__ */ defineCopy('i18n:badgeNews', EN)
