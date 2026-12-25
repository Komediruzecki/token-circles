/**
 * The message that says which badges were earned, and where to see them. It comes with the badge rules
 * (badgeRules.ts), in their chunk: a badge is earned only once those are in, and the first screen does
 * without it.
 */
import { activeProfileId } from '../apiProfileScope'
import { setPage } from '../appStore'
import { BADGE_NEWS } from '../badgeNews.messages'
import { shelfOf } from '../prints/windows'
import { openPrints } from '../progressRoute'
import { addToast } from '../toastStore'
import { achievementById } from './definitions'
import { BADGE_CHANNEL } from './ids'
import type { UnlockRecord } from './records'

export interface EarnedBadges {
  readonly profileId: number
  readonly newly: readonly UnlockRecord[]
  /** The first evaluation of a profile: they come from what was already there. */
  readonly firstRun: boolean
}

/**
 * The badges a print comes with: a run of tracked months reaching 12, 24, 36, 60 or 120 completes
 * its first, second, third, fifth or tenth print that month (core/prints/windows.ts).
 */
const PRINT_BADGES = new Set<string>([
  'a-year',
  'two-years',
  'three-years',
  'five-years',
  'ten-years',
])

/** `together`: earned at several moments behind a sheet or setup, and said in one message. */
export function sayBadges(
  { profileId, newly, firstRun }: EarnedBadges,
  together: boolean,
  trackedMonths: readonly string[]
): void {
  const toast = (text: string, label: string, onClick: () => void) => {
    addToast(text, 'success', {
      channel: BADGE_CHANNEL,
      durationMs: 9000,
      action: { label, onClick },
      // News: it waits for an open sheet, and is not said on another profile.
      waits: () => activeProfileId() === profileId,
    })
  }
  const toBadges = () => {
    setPage('progress')
  }
  if (firstRun && newly.length > 1) {
    const prints = shelfOf(trackedMonths).prints.length
    if (prints === 0) {
      toast(`${newly.length} badges earned from your history so far.`, 'See badges', toBadges)
    } else if (prints === 1) {
      toast(
        `${newly.length} badges and your first print from your history so far.`,
        'See my print',
        openPrints
      )
    } else {
      toast(
        `${newly.length} badges and ${prints} prints from your history so far.`,
        'See my prints',
        openPrints
      )
    }
    return
  }
  if (together) {
    const n = newly.length
    if (newly.some((rec) => rec.id === 'a-year')) {
      toast(BADGE_NEWS.severalFirstPrint(n), 'See my print', openPrints)
    } else if (newly.some((rec) => PRINT_BADGES.has(rec.id))) {
      toast(BADGE_NEWS.severalNewPrint(n), 'See my print', openPrints)
    } else {
      toast(BADGE_NEWS.several(n), 'See badges', toBadges)
    }
    return
  }
  // Each toast replaces the one before it on the channel, so a print's badge goes last: its toast
  // is the one with somewhere to go. A year and A perfect year are often earned the same month.
  const printsLast = [
    ...newly.filter((rec) => !PRINT_BADGES.has(rec.id)),
    ...newly.filter((rec) => PRINT_BADGES.has(rec.id)),
  ]
  for (const rec of printsLast) {
    const { name } = achievementById(rec.id)
    if (rec.id === 'a-year') {
      toast(`Badge unlocked: ${name}. Your first print is on Progress.`, 'See my print', openPrints)
    } else if (PRINT_BADGES.has(rec.id)) {
      toast(`Badge unlocked: ${name}. A new print is on Progress.`, 'See my print', openPrints)
    } else {
      toast(`Badge unlocked: ${name}.`, 'See badges', toBadges)
    }
  }
}
