/**
 * The seven circles where they are shown: Progress with the sheet of each circle, and Your next
 * step there and on Dashboard. What the circles themselves say, the checks, the figures and the
 * steps, is in shared/guidance, each file beside what works it out.
 */
import { defineCopy, plural, select } from '../../../shared/i18n/copy'

const EN = {
  workingOut: 'Working it out from your numbers.',
  // The drawing of all seven, as a screen reader names it. {line} says where the person is.
  circles: 'Your seven circles.',
  circlesAt: 'Your seven circles. {line}',
  pager: 'Your seven circles',
  reached: plural({ one: '{n} of 7 reached', other: '{n} of 7 reached' }),
  howCirclesWork: 'How circles work',

  // Your next step.
  nextStep: 'Your next step',
  aboutStep: 'About this step',
  stepDetails: 'Step details',
  enoughLabel: 'A year of more than enough, in {currency}',
  forProfile: 'For {name} only',
  // After an article's title, for a screen reader.
  opens: select({
    article: '(article, opens in a new tab)',
    lesson: '(lesson, opens in a new tab)',
  }),

  // One circle, in its sheet.
  aboutPace: 'About this pace',
  pace: 'The pace is what you kept over your last 12 finished months, {amount} a month, if all of it goes here.',
  checks: 'Checks',
  numbers: 'Your numbers',
  changeRegion: 'Change',
  aMonth: '{amount} a month',
  ownerAnswers: 'Only the profile owner can answer this question.',
  ownerChanges: 'The owner shares this profile as View only, so its answers are theirs to change.',
} as const

export type GuidanceMessages = typeof EN
export const GUIDANCE = /* @__PURE__ */ defineCopy('i18n:guidance', EN)
