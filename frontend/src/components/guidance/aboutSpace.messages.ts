/**
 * Settings, About this space: the answers setup and the circles asked for (AboutThisSpace.tsx,
 * CircleAnswers.tsx), and the parts its questions share with setup and Progress (SpaceQuestions.tsx,
 * CircleQuestions.tsx).
 */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  // {how} is a sentence: "Compared with Germany, going by your base currency, EUR."
  skipped: 'You skipped this in setup. {how}',
  notAnswered: 'Not answered yet. {how}',
  didNotLoad: "Your answers didn't load.",

  // The chips of "Who does this space cover?".
  adults: 'Adults',
  children: 'Children',
  threeOrMore: '3 or more',

  removeAnswer: 'Remove answer',

  circles: 'What your circles asked',
  aboutCircles: 'About What your circles asked',
  circlesInfo: 'Remove an answer and its circle asks again.',
  circlesEmpty: 'Nothing yet. A circle asks when an answer would change one of its checks.',

  // How much of the income is support. {names} are categories: "Allowance and Gifts."
  noneOfIt: 'None of it.',
  supportCount: plural({ one: '{n} income category.', other: '{n} income categories.' }),
  supportNames: '{names}.',
  // "Paying your way" is the second circle.
  changeSupport: 'Change it in Paying your way',
  essentialsKept: 'Each choice is kept with its category on Categories.',
  openCategories: 'Open Categories',

  // Names of the two amount fields, for a screen reader. {currency} is a code, EUR.
  savedElsewhereAmount: 'Pension or investment savings outside Token Circles, in {currency}',
  enoughAmount: 'A year of more than enough, in {currency}',
  // An answer given before the base currency changed.
  otherCurrency:
    'You gave {amount}. Your circles count it again once you save it in {currency}, your base currency now.',
} as const

export type AboutSpaceMessages = typeof EN
export const SPACE = /* @__PURE__ */ defineCopy('i18n:about-space', EN)
