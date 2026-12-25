/** What a decision on the transfers to check did, and a search for more of them (transferReviews.ts). */
import { defineCopy, plural } from '../../../shared/i18n/copy'

const EN = {
  // {done} is one of the two after it, or both with a comma between them.
  did: '{done}.',
  linked: plural({ one: '{n} pair linked', other: '{n} pairs linked' }),
  opened: plural({
    one: '{n} pair opened for review',
    other: '{n} pairs opened for review',
  }),
  noneFound: 'No unlinked transfer pairs found.',

  linkedOne: 'Linked into one transfer.',
  linkedMany: plural({ other: 'Linked {n} pairs into transfers.' }),
  keptOne: 'Kept apart. Future imports will not propose this pair again.',
  keptMany: plural({ other: 'Kept {n} pairs apart.' }),
  dismissedOne: 'Dismissed.',
  dismissedMany: plural({ other: 'Dismissed {n} items.' }),
  nothing: 'Nothing changed.',
} as const

export type ReviewOutcomeMessages = typeof EN
export const REVIEW_OUTCOMES = /* @__PURE__ */ defineCopy('i18n:review-outcomes', EN)
