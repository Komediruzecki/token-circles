/** Badges earned while a sheet or setup was open, said together once it is shut. */
import { defineCopy, plural } from '../../../shared/i18n/copy'

const EN = {
  several: plural({ one: '{n} badge unlocked.', other: '{n} badges unlocked.' }),
  severalFirstPrint: plural({
    one: '{n} badge unlocked. Your first print is on Progress.',
    other: '{n} badges unlocked. Your first print is on Progress.',
  }),
  severalNewPrint: plural({
    one: '{n} badge unlocked. A new print is on Progress.',
    other: '{n} badges unlocked. A new print is on Progress.',
  }),
} as const

export type BadgeNewsMessages = typeof EN
export const BADGE_NEWS = /* @__PURE__ */ defineCopy('i18n:badgeNews', EN)
