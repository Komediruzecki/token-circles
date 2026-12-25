/**
 * Where a person lives, who a space covers, and which country's figures it is compared with
 * (regionWords.ts). The benchmarks gate holds them back and a production build has none of them, so
 * read them behind HELD_BACK_COPY alone.
 */
import { defineCopy, select } from '../../../../shared/i18n/copy'

const EN = {
  region: 'Where do you live?',
  regionWhy: 'We compare your numbers with official statistics for that place.',
  household: 'Who does this space cover?',
  // Over the two questions, in setup.
  lead: 'Both are optional. They pick the official figures we compare your numbers with.',
  // The heading over a circle's cards of official figures.
  compare: 'How you compare',

  // The answers to "Where do you live?".
  lives: select({
    DE: 'Germany',
    HR: 'Croatia',
    EU27: 'Another EU country',
    UK: 'United Kingdom',
    US: 'United States',
    elsewhere: 'Somewhere else',
  }),

  // The answers to "Who does this space cover?", said back. 3 stands for three or more.
  adults: select({ '1': '1 adult', '2': '2 adults', '3': '3 or more adults' }),
  children: select({
    '0': 'no children',
    '1': '1 child',
    '2': '2 children',
    '3': '3 or more children',
  }),
  covers: '{adults}, {children}.',
  childrenOpen: '{adults}. Children not answered yet.',
  adultsOpen: select({
    '0': 'Adults not answered yet. No children.',
    '1': 'Adults not answered yet. 1 child.',
    '2': 'Adults not answered yet. 2 children.',
    '3': 'Adults not answered yet. 3 or more children.',
  }),
  neither: 'Not answered yet.',

  // After "Compared with", in the three below.
  figuresOf: select({
    DE: 'Germany',
    HR: 'Croatia',
    EU27: 'the EU average',
    UK: 'the United Kingdom',
    US: 'the United States',
  }),
  fromAnswer: 'Compared with {place}, from your answer.',
  // {bank} is a bank's name.
  fromBank: 'Compared with {place}, going by your {bank} statements.',
  // {currency} is a code, EUR.
  fromCurrency: 'Compared with {place}, going by your base currency, {currency}.',
  elsewhere:
    'Compared with the EU average. Token Circles has figures for Germany, Croatia, the EU, the United Kingdom and the United States.',
  unknown: 'Compared with the EU average, as nothing yet says where you live.',
} as const

export type RegionWordsMessages = typeof EN
export const REGION_WORDS = /* @__PURE__ */ defineCopy('i18n:region-words', EN)
