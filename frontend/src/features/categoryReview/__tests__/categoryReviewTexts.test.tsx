/**
 * The review of an import's categories: the list, a payee opened from it, Go through, and what a
 * payee's line teaches the app. Each sentence in English, and no plain word left in the test language.
 * What a press does is held by the review's own tests. Invented names.
 */
import { createSignal } from 'solid-js'
import { describe, expect, it, vi } from 'vitest'
import {
  byId,
  draw,
  noPlainWordIsLeft,
  play,
  press,
  setTheStage,
  settle,
  stage,
  type,
  whatElseIsSaid,
  words,
} from '../../../__tests__/scenes'
import { CategoryReview } from '../CategoryReview'
import { createCategoryReview } from '../review'
import type { FilingReason } from '../../../../../shared/filing/decide'
import type { CategoryOffer, RowFiling } from '../../../../../shared/filing/planFiling'
import type { TeachFacts } from '../../../../../shared/filing/teach'
import type { Scene } from '../../../__tests__/scenes'

const CATEGORIES = [
  { id: 1, name: 'FOOD-A', type: 'expense' },
  { id: 2, name: 'SHOP-A', type: 'expense' },
  { id: 3, name: 'WAGE-A', type: 'income' },
  { id: 5, name: 'GAME-A', type: 'expense' },
  { id: 9, name: 'OTHER-A', type: 'expense' },
]
const inText: FilingReason = { by: 'keyword', keyword: 'zorb', own: false, rows: 0, right: 0 }
const offer = (id: number, reason: FilingReason = inText): CategoryOffer => ({
  category: { id, name: CATEGORIES.find((category) => category.id === id)!.name },
  reason,
})

let index = 0
const row = (payee: string, more: Partial<RowFiling> = {}): RowFiling => ({
  ...{ index: index++, type: 'expense', date: '2026-11-05', description: payee, amount: 12.5 },
  ...{ currency: 'EUR', account: 'BANK-A', payeeKey: `expense|${payee.toLowerCase()}`, payee },
  ...{ given: null, filed: null, offers: [], ready: false },
  ...more,
})
const times = (n: number, payee: string, more: Partial<RowFiling> = {}) =>
  Array.from({ length: n }, () => row(payee, more))

/** Draws the review as the preview holds it. */
const show = async (
  rows: RowFiling[],
  {
    first = false,
    width = 400,
    facts,
  }: { first?: boolean; width?: number; facts?: TeachFacts } = {}
) => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly told: (entries: unknown[]) => void) {}
      observe() {
        this.told([{ contentRect: { width } }])
      }
      disconnect() {}
    }
  )
  await draw(() => {
    const [given] = createSignal(rows)
    const review = createCategoryReview(given, () => facts)
    return (
      <CategoryReview
        review={review}
        categories={CATEGORIES}
        usual={first ? { expense: [], income: [] } : { expense: [CATEGORIES[1]!], income: [] }}
        first={first}
        end={{ label: 'IMPORT-A', disabled: false, run: () => {} }}
      />
    )
  })
}
const WIDE = { width: 1200 }

const ROWS = () => [
  ...times(2, 'ZORB-A', { offers: [offer(1)], ready: true }),
  row('PLUM-A', { offers: [offer(2)], ready: true }),
  row('QUIM-A', { offers: [offer(1), offer(2)] }),
  row('GAZO-A', { given: 'GIVEN-A' }),
  row('LONE-A', { description: 'LONE-A 0042 TEXT-A', amount: 1234.5, currency: 'USD' }),
  ...times(3, 'KNOW-A', { filed: offer(2), offers: [offer(2)] }),
  row('WAGE-CO-A', { type: 'income', payeeKey: 'income|wage-co-a' }),
]

/** Every reason there is, each on a payee of its own. */
const REASONS: [payee: string, reason: FilingReason][] = [
  ['WHY-1', { by: 'history', words: null, agreeing: 1, of: 1 } as FilingReason],
  ['WHY-2', { by: 'history', words: null, agreeing: 3, of: 12 } as FilingReason],
  ['WHY-3', { by: 'history', words: 'why', agreeing: 2, of: 2 } as FilingReason],
  ['WHY-4', { by: 'history', words: 'why', agreeing: 900, of: 1000 } as FilingReason],
  ['WHY-5', { by: 'keyword', keyword: '', own: false, rows: 0, right: 0 }],
  ['WHY-6', { by: 'keyword', keyword: '[hep]', own: true, rows: 0, right: 0 }],
  ['WHY-7', inText],
  ['WHY-8', { by: 'keyword', keyword: 'zorb', own: false, rows: 4, right: 3 }],
  ['WHY-9', { by: 'words', word: 'why' } as FilingReason],
  ['WHY-10', { by: 'remembered', match: 'word', text: 'zorb' } as FilingReason],
  ['WHY-11', { by: 'remembered', match: 'payee', text: 'zorb' } as FilingReason],
  ['WHY-12', { by: 'refund', rows: 1 }],
  ['WHY-13', { by: 'refund', rows: 3 }],
]

const known = (held: string[], more: Partial<TeachFacts['payees'][string]> = {}) => ({
  ...{ words: held, holds: held, under: {}, own: null },
  ...more,
})
const FACTS: TeachFacts = {
  payees: {
    'expense|vino-a plav': known(['vino'], { words: ['vino', 'plav', 'dugo'] }),
    'expense|vino-a rose': known(['vino']),
    'expense|vino-a bijelo': known(['vino']),
    'expense|čaj-a': known(['caj']),
    'expense|čaj-b': known(['caj']),
    'expense|sole-a': known([], { under: { '#5': 20 } }),
    'expense|once-a': known([], { under: { '#5': 1 } }),
    'expense|many-a': known([], { under: { '#5': 3, '#9': 2 } }),
  },
  words: {
    'expense|vino': {
      ...{ word: 'vino', direction: 'expense', remembered: false },
      under: { '#1': { rows: 6, texts: 3 } },
      catchAll: [
        { id: 9, name: 'OTHER-A', rows: 3, payees: {} },
        { id: 10, name: 'MISC-A', rows: 1, payees: {} },
      ],
    },
    'expense|caj': {
      ...{ word: 'caj', direction: 'expense', remembered: false, catchAll: [] },
      under: { '#1': { rows: 6, texts: 3 } },
    },
    'expense|plav': {
      ...{ word: 'plav', direction: 'expense', remembered: false, catchAll: [] },
      under: { '#1': { rows: 1, texts: 1 }, '#5': { rows: 1, texts: 1 } },
    },
    // One row to move, from one category.
    'expense|dugo': {
      ...{ word: 'dugo', direction: 'expense', remembered: false },
      under: { '#1': { rows: 1200, texts: 1 }, '#5': { rows: 1000, texts: 1 } },
      catchAll: [{ id: 9, name: 'OTHER-A', rows: 1, payees: {} }],
    },
  },
  silent: ['#9'],
}
const TAUGHT = () => ['VINO-A PLAV', 'VINO-A ROSE', 'VINO-A BIJELO'].map((payee) => row(payee))

const line = (payee: string) =>
  [...stage().querySelectorAll<HTMLElement>('li')].find((li) => li.textContent.includes(payee))!
const inLine = async (payee: string, id: string) => {
  line(payee).querySelector<HTMLElement>(`[data-test-id="category-${id}"]`)!.click()
  await settle()
}
const openPayee = async (payee: string) => {
  line(payee).querySelector<HTMLElement>('button')!.click()
  await settle()
}
/** Picks a category in what a payee opened to. */
const pickIn = async (name: string) => {
  ;[...document.querySelectorAll<HTMLElement>('[data-test-id="category-panel-option"]')]
    .find((option) => option.textContent.trim() === name)!
    .click()
  await settle()
}
/** Opens a payee, picks a category for it, and stays in it. */
const file = async (payee: string, category: string) => {
  await openPayee(payee)
  await pickIn(category)
}

const SCENES: Scene[] = (
  [
    ['the list', () => show(ROWS())],
    [
      'what the app filed, opened',
      async () => {
        await show(ROWS())
        await press('category-review-filed-toggle')
      },
    ],
    ['on a first import', () => show(ROWS(), { first: true })],
    ['on a first import with one payee', () => show([row('LONE-A')], { first: true })],
    [
      'every reason',
      () => show(REASONS.map(([payee, reason]) => row(payee, { offers: [offer(1, reason)] }))),
    ],
    [
      'more than fit',
      () =>
        show([
          ...Array.from({ length: 7 }, (_, i) =>
            row(`GROUP-${i}`, { offers: [offer(1)], ready: true })
          ),
          ...Array.from({ length: 23 }, (_, i) => row(`REST-${i}`)),
        ]),
    ],
    [
      'the likely ones filed together',
      async () => {
        await show(ROWS())
        await press('category-review-file-group')
      },
    ],
    [
      'nothing left',
      async () => {
        await show([
          row('PLUM-A', { offers: [offer(2)], ready: true }),
          row('ZORB-A', { offers: [offer(1)], ready: true }),
        ])
        await press('category-review-file-group')
      },
    ],
    [
      'one of the two taken back',
      async () => {
        await show([
          row('PLUM-A', { offers: [offer(2)], ready: true }),
          row('ZORB-A', { offers: [offer(1)], ready: true }),
        ])
        await press('category-review-file-group')
        await inLine('PLUM-A', 'review-undo')
      },
    ],
    [
      'a payee opened on a phone',
      async () => {
        await show([...times(8, 'ZORB-A', { offers: [offer(1)], ready: true }), row('PLUM-A')])
        await openPayee('ZORB-A')
      },
    ],
    [
      "a payee's income",
      async () => {
        await show(ROWS())
        await openPayee('WAGE-CO-A')
      },
    ],
    [
      "a payee's income, with the other categories shown",
      async () => {
        await show(ROWS())
        await openPayee('WAGE-CO-A')
        await press('category-panel-other-type')
      },
    ],
    [
      'no category picked',
      async () => {
        await show(ROWS(), WIDE)
        await openPayee('ZORB-A')
        await press('category-panel-none')
      },
    ],
    [
      'a new category typed',
      async () => {
        await show(ROWS(), WIDE)
        await type('[data-test-id="category-find"]', 'NEW-A')
      },
    ],
    [
      'a new category about to be named',
      async () => {
        await show(ROWS(), WIDE)
        await press('category-new')
      },
    ],
    [
      'going through',
      async () => {
        await show(ROWS())
        await press('category-review-go-through')
      },
    ],
    [
      'gone through, one skipped',
      async () => {
        await show([row('QUIM-A', { offers: [offer(1, REASONS[1]![1])] }), row('PLUM-A')])
        await press('category-review-go-through')
        await press('category-deck-skip')
        await press('category-deck-option')
      },
    ],
    [
      'gone through, all sorted',
      async () => {
        await show([row('QUIM-A'), row('PLUM-A')])
        await press('category-review-go-through')
        await press('category-deck-option')
        await press('category-deck-option')
      },
    ],
    [
      'a word offered',
      async () => {
        await show(TAUGHT(), { facts: FACTS, ...WIDE })
        await file('VINO-A PLAV', 'FOOD-A')
      },
    ],
    [
      'a word taught, two more filed',
      async () => {
        await show(TAUGHT(), { facts: FACTS, ...WIDE })
        await file('VINO-A PLAV', 'FOOD-A')
        await press('category-review-every')
      },
    ],
    [
      'a word taught, one more filed',
      async () => {
        await show(TAUGHT().slice(0, 2), { facts: FACTS, ...WIDE })
        await file('VINO-A PLAV', 'FOOD-A')
        await press('category-review-every')
      },
    ],
    [
      'a word taught, nobody else has it',
      async () => {
        await show([...TAUGHT().slice(0, 1), row('LONE-A')], { facts: FACTS, ...WIDE })
        await file('VINO-A PLAV', 'FOOD-A')
        await press('category-review-every')
      },
    ],
    [
      'a word taken back',
      async () => {
        await show(TAUGHT(), { facts: FACTS, ...WIDE })
        await file('VINO-A PLAV', 'FOOD-A')
        await press('category-review-every')
        await press('category-review-remembered-undo')
      },
    ],
    [
      'a word taught again on another payee',
      async () => {
        await show(TAUGHT(), { facts: FACTS, ...WIDE })
        await file('VINO-A PLAV', 'FOOD-A')
        await press('category-review-every')
        await file('VINO-A ROSE', 'FOOD-A')
        await press('category-next-word')
      },
    ],
    [
      'a word taught as its payee spells it',
      async () => {
        await show([row('ČAJ-A'), row('ČAJ-B')], { facts: FACTS, ...WIDE })
        await file('ČAJ-A', 'FOOD-A')
        await press('category-review-every')
      },
    ],
    [
      'a word of the panel pressed',
      async () => {
        await show(TAUGHT(), { facts: FACTS, ...WIDE })
        await file('VINO-A PLAV', 'FOOD-A')
        await press('category-next-word')
      },
    ],
    [
      'Always offered, for twenty rows and for one',
      async () => {
        await show([row('SOLE-A'), row('ONCE-A')], { facts: FACTS, ...WIDE })
        await file('SOLE-A', 'FOOD-A')
        await file('ONCE-A', 'SHOP-A')
      },
    ],
    [
      'Always pressed',
      async () => {
        await show([row('SOLE-A'), row('ONCE-A')], { facts: FACTS, ...WIDE })
        await file('SOLE-A', 'FOOD-A')
        await press('category-review-always')
      },
    ],
    [
      'Always taken back',
      async () => {
        await show([row('SOLE-A'), row('ONCE-A')], { facts: FACTS, ...WIDE })
        await file('SOLE-A', 'FOOD-A')
        await press('category-review-always')
        await press('category-review-always-on-undo')
      },
    ],
    [
      'Ask me pressed',
      async () => {
        await show([row('MANY-A'), row('ONCE-A')], { facts: FACTS, ...WIDE })
        await file('MANY-A', 'FOOD-A')
        await press('category-next-ask')
      },
    ],
    [
      'Ask me taken back',
      async () => {
        await show([row('MANY-A'), row('ONCE-A')], { facts: FACTS, ...WIDE })
        await file('MANY-A', 'FOOD-A')
        await press('category-next-ask')
        await press('category-review-ask-on-undo')
      },
    ],
  ] as [string, () => Promise<unknown>][]
).map(([name, act]) => [name, {}, act])

const THEIRS = [
  ...CATEGORIES.map(({ name }) => name),
  ...ROWS().map(({ payee }) => payee),
  ...TAUGHT().map(({ payee }) => payee),
  ...REASONS.map(([payee]) => payee).reverse(),
  ...['BANK-A', 'IMPORT-A', 'GIVEN-A', 'TEXT-A', 'NEW-A', 'MISC-A', 'SOLE-A', 'ONCE-A', 'MANY-A'],
  ...[
    'GROUP-',
    'REST-',
    'zorb',
    'why',
    'hep',
    'vino',
    'plav',
    'dugo',
    'USD',
    'ČAJ-A',
    'ČAJ-B',
    'čaj',
  ],
]

setTheStage({ now: new Date(2026, 10, 20, 12) })

describe('in English', () => {
  /** The sheet and Go through are drawn at the end of the page, outside the stage. */
  const all = () => words(document.body)

  it('the list', async () => {
    await play(SCENES, 'the list')
    expect(all()).toMatchInlineSnapshot(`
      [
        "Categories",
        "Needs a category",
        "About sorting",
        "6 payees, 7 rows",
        "Go through 6",
        "ZORB-A",
        "-€25.00",
        "2 rows · “zorb” in the text",
        "FOOD-A, change the category for ZORB-A",
        "FOOD-A",
        "PLUM-A",
        "-€12.50",
        "“zorb” in the text",
        "SHOP-A, change the category for PLUM-A",
        "SHOP-A",
        "File 2 payees",
        "QUIM-A",
        "-€12.50",
        "“zorb” in the text",
        "Category for QUIM-A",
        "FOOD-A",
        "SHOP-A",
        "Another category for QUIM-A",
        "Another category",
        "LONE-A",
        "-$1,234.50",
        "5 Nov 2026 · LONE-A 0042 TEXT-A",
        "Category for LONE-A",
        "SHOP-A",
        "Another category for LONE-A",
        "Another category",
        "GAZO-A",
        "-€12.50",
        "GIVEN-A on the sheet · 5 Nov 2026",
        "Category for GAZO-A",
        "Keep GIVEN-A",
        "SHOP-A",
        "Another category for GAZO-A",
        "Another category",
        "WAGE-CO-A",
        "+€12.50",
        "5 Nov 2026",
        "Category for WAGE-CO-A",
        "Choose a category for WAGE-CO-A",
        "Choose a category",
        "Filed",
        "1 payee, 3 rows",
      ]
    `)
  })

  it('what stands behind its (i)', async () => {
    await play(SCENES, 'the list')
    await press('category-review-info')
    expect(byId('category-review-info-panel').textContent).toMatchInlineSnapshot(
      `"A payee you leave open comes in without a category and waits in Transactions. Later imports learn from what you pick here."`
    )
  })

  it('what each other state says beside it', async () => {
    expect(await whatElseIsSaid(SCENES, all)).toMatchInlineSnapshot(`
      {
        "Always offered, for twenty rows and for one": [
          "Nothing left to sort",
          "IMPORT-A",
          "SOLE-A",
          "Undo SOLE-A",
          "Undo",
          "Always FOOD-A",
          "20 rows under GAME-A",
          "ONCE-A",
          "Undo ONCE-A",
          "Undo",
          "Always SHOP-A",
          "1 row under GAME-A",
          "ONCE-A",
          "ONCE-A",
          "BANK-A",
          "Find a category",
          "Find a category",
          "New category",
          "Category for ONCE-A",
          "GAME-A",
          "OTHER-A",
          "Income categories",
          "Next time",
          "Always SHOP-A",
          "1 row under GAME-A",
          "Ask me",
        ],
        "Always pressed": [
          "SOLE-A remembered: always FOOD-A",
          "1 payee, 1 row",
          "SOLE-A",
          "Undo SOLE-A",
          "Undo",
          "Always FOOD-A",
          "Undo always FOOD-A",
          "Undo",
          "ONCE-A",
          "Category for ONCE-A",
          "Another category for ONCE-A",
          "SOLE-A",
          "SOLE-A",
          "BANK-A",
          "Find a category",
          "Find a category",
          "New category",
          "Category for SOLE-A",
          "GAME-A",
          "OTHER-A",
          "Income categories",
          "Next time",
          "Always FOOD-A",
          "20 rows under GAME-A",
          "Ask me",
        ],
        "Always taken back": [
          "SOLE-A not remembered",
          "1 payee, 1 row",
          "SOLE-A",
          "Undo SOLE-A",
          "Undo",
          "Always FOOD-A",
          "20 rows under GAME-A",
          "ONCE-A",
          "Category for ONCE-A",
          "Another category for ONCE-A",
          "SOLE-A",
          "SOLE-A",
          "BANK-A",
          "Find a category",
          "Find a category",
          "New category",
          "Category for SOLE-A",
          "GAME-A",
          "OTHER-A",
          "Income categories",
          "Next time",
          "Always FOOD-A",
          "20 rows under GAME-A",
          "Ask me",
        ],
        "Ask me pressed": [
          "1 payee, 1 row",
          "MANY-A",
          "Undo MANY-A",
          "Undo",
          "Ask me next time",
          "Undo Ask me for MANY-A",
          "Undo",
          "ONCE-A",
          "Category for ONCE-A",
          "Another category for ONCE-A",
          "MANY-A",
          "MANY-A",
          "BANK-A",
          "Find a category",
          "Find a category",
          "New category",
          "Category for MANY-A",
          "GAME-A",
          "OTHER-A",
          "Income categories",
          "Next time",
          "Always FOOD-A",
          "5 earlier rows in 2 categories",
          "Ask me",
        ],
        "Ask me taken back": [
          "MANY-A not remembered",
          "1 payee, 1 row",
          "MANY-A",
          "Undo MANY-A",
          "Undo",
          "ONCE-A",
          "Category for ONCE-A",
          "Another category for ONCE-A",
          "MANY-A",
          "MANY-A",
          "BANK-A",
          "Find a category",
          "Find a category",
          "New category",
          "Category for MANY-A",
          "GAME-A",
          "OTHER-A",
          "Income categories",
          "Next time",
          "Always FOOD-A",
          "5 earlier rows in 2 categories",
          "Ask me",
        ],
        "a new category about to be named": [
          "BANK-A",
          "BANK-A",
          "Name of the new category",
          "Name of the new category",
          "New category",
          "Category for ZORB-A",
          "GAME-A",
          "OTHER-A",
          "No category",
          "Income categories",
        ],
        "a new category typed": [
          "BANK-A",
          "BANK-A",
          "Find a category",
          "Find a category",
          "Add “NEW-A”",
          "Category for ZORB-A",
        ],
        "a payee opened on a phone": [
          "2 payees, 9 rows",
          "Go through 2",
          "-€100.00",
          "8 rows · “zorb” in the text",
          "Category for ZORB-A",
          "Another category for ZORB-A",
          "Category for PLUM-A",
          "Another category for PLUM-A",
          "Close",
          "BANK-A",
          "BANK-A",
          "BANK-A",
          "BANK-A",
          "BANK-A",
          "BANK-A",
          "2 more",
          "Find a category",
          "Find a category",
          "New category",
          "Category for ZORB-A",
          "GAME-A",
          "OTHER-A",
          "No category",
          "Income categories",
        ],
        "a payee's income": [
          "Close",
          "BANK-A",
          "Find a category",
          "Find a category",
          "New category",
          "WAGE-A",
          "Expense categories",
        ],
        "a payee's income, with the other categories shown": [
          "Close",
          "BANK-A",
          "Find a category",
          "Find a category",
          "New category",
          "WAGE-A",
          "GAME-A",
          "OTHER-A",
        ],
        "a word of the panel pressed": [
          "2 payees, 2 rows",
          "Go through 2",
          "VINO-A PLAV",
          "Undo VINO-A PLAV",
          "Undo",
          "“dugo” remembered",
          "Undo “dugo”",
          "Undo",
          "VINO-A ROSE",
          "Category for VINO-A ROSE",
          "Another category for VINO-A ROSE",
          "VINO-A BIJELO",
          "Category for VINO-A BIJELO",
          "Another category for VINO-A BIJELO",
          "VINO-A PLAV",
          "VINO-A PLAV",
          "BANK-A",
          "Find a category",
          "Find a category",
          "New category",
          "Category for VINO-A PLAV",
          "GAME-A",
          "OTHER-A",
          "Income categories",
          "Next time",
          "Every “dugo”",
          "1,200 earlier rows, 1,000 elsewhere",
          "Every “vino”",
          "6 earlier rows, 0 elsewhere",
          "Every “plav”",
          "1 earlier row, 1 elsewhere",
          "Move 1 row from OTHER-A",
        ],
        "a word offered": [
          "2 payees, 2 rows",
          "Go through 2",
          "VINO-A PLAV",
          "Undo VINO-A PLAV",
          "Undo",
          "Every “vino”",
          "6 of 6 earlier rows",
          "VINO-A ROSE",
          "Category for VINO-A ROSE",
          "Another category for VINO-A ROSE",
          "VINO-A BIJELO",
          "Category for VINO-A BIJELO",
          "Another category for VINO-A BIJELO",
          "VINO-A PLAV",
          "VINO-A PLAV",
          "BANK-A",
          "Find a category",
          "Find a category",
          "New category",
          "Category for VINO-A PLAV",
          "GAME-A",
          "OTHER-A",
          "Income categories",
          "Next time",
          "Every “dugo”",
          "1,200 earlier rows, 1,000 elsewhere",
          "Every “vino”",
          "6 earlier rows, 0 elsewhere",
          "Every “plav”",
          "1 earlier row, 1 elsewhere",
        ],
        "a word taken back": [
          "“vino” not remembered",
          "2 payees, 2 rows",
          "Go through 2",
          "VINO-A PLAV",
          "Undo VINO-A PLAV",
          "Undo",
          "Every “vino”",
          "6 of 6 earlier rows",
          "VINO-A ROSE",
          "Category for VINO-A ROSE",
          "Another category for VINO-A ROSE",
          "VINO-A BIJELO",
          "Category for VINO-A BIJELO",
          "Another category for VINO-A BIJELO",
          "VINO-A PLAV",
          "VINO-A PLAV",
          "BANK-A",
          "Find a category",
          "Find a category",
          "New category",
          "Category for VINO-A PLAV",
          "GAME-A",
          "OTHER-A",
          "Income categories",
          "Next time",
          "Every “dugo”",
          "1,200 earlier rows, 1,000 elsewhere",
          "Every “vino”",
          "6 earlier rows, 0 elsewhere",
          "Every “plav”",
          "1 earlier row, 1 elsewhere",
        ],
        "a word taught again on another payee": [
          "“vino” remembered. 2 more payees filed",
          "Nothing left to sort",
          "IMPORT-A",
          "VINO-A PLAV",
          "Undo VINO-A PLAV",
          "Undo",
          "“vino” goes to FOOD-A with VINO-A ROSE",
          "VINO-A ROSE",
          "Undo VINO-A ROSE",
          "Undo",
          "“vino” remembered",
          "Undo “vino”",
          "Undo",
          "VINO-A BIJELO",
          "Undo VINO-A BIJELO",
          "Undo",
          "By “vino”",
          "VINO-A ROSE",
          "VINO-A ROSE",
          "BANK-A",
          "Find a category",
          "Find a category",
          "New category",
          "Category for VINO-A ROSE",
          "GAME-A",
          "OTHER-A",
          "Income categories",
          "Next time",
          "Every “vino”",
          "6 earlier rows, 0 elsewhere",
          "Move 4 rows from OTHER-A and MISC-A",
        ],
        "a word taught as its payee spells it": [
          "“čaj” remembered. 1 more payee filed",
          "Nothing left to sort",
          "IMPORT-A",
          "ČAJ-A",
          "Undo ČAJ-A",
          "Undo",
          "“čaj” remembered",
          "Undo “čaj”",
          "Undo",
          "ČAJ-B",
          "Undo ČAJ-B",
          "Undo",
          "By “čaj”",
          "ČAJ-A",
          "ČAJ-A",
          "BANK-A",
          "Find a category",
          "Find a category",
          "New category",
          "Category for ČAJ-A",
          "GAME-A",
          "OTHER-A",
          "Income categories",
          "Next time",
          "Every “čaj”",
          "6 earlier rows, 0 elsewhere",
        ],
        "a word taught, nobody else has it": [
          "“vino” remembered",
          "1 payee, 1 row",
          "VINO-A PLAV",
          "Undo VINO-A PLAV",
          "Undo",
          "“vino” remembered",
          "Undo “vino”",
          "Undo",
          "VINO-A PLAV",
          "VINO-A PLAV",
          "BANK-A",
          "Find a category",
          "Find a category",
          "New category",
          "Category for VINO-A PLAV",
          "GAME-A",
          "OTHER-A",
          "Income categories",
          "Next time",
          "Every “dugo”",
          "1,200 earlier rows, 1,000 elsewhere",
          "Every “vino”",
          "6 earlier rows, 0 elsewhere",
          "Every “plav”",
          "1 earlier row, 1 elsewhere",
          "Move 4 rows from OTHER-A and MISC-A",
        ],
        "a word taught, one more filed": [
          "“vino” remembered. 1 more payee filed",
          "Nothing left to sort",
          "IMPORT-A",
          "VINO-A PLAV",
          "Undo VINO-A PLAV",
          "Undo",
          "“vino” remembered",
          "Undo “vino”",
          "Undo",
          "VINO-A ROSE",
          "Undo VINO-A ROSE",
          "Undo",
          "By “vino”",
          "VINO-A PLAV",
          "VINO-A PLAV",
          "BANK-A",
          "Find a category",
          "Find a category",
          "New category",
          "Category for VINO-A PLAV",
          "GAME-A",
          "OTHER-A",
          "Income categories",
          "Next time",
          "Every “dugo”",
          "1,200 earlier rows, 1,000 elsewhere",
          "Every “vino”",
          "6 earlier rows, 0 elsewhere",
          "Every “plav”",
          "1 earlier row, 1 elsewhere",
          "Move 4 rows from OTHER-A and MISC-A",
        ],
        "a word taught, two more filed": [
          "“vino” remembered. 2 more payees filed",
          "Nothing left to sort",
          "IMPORT-A",
          "VINO-A PLAV",
          "Undo VINO-A PLAV",
          "Undo",
          "“vino” remembered",
          "Undo “vino”",
          "Undo",
          "VINO-A ROSE",
          "Undo VINO-A ROSE",
          "Undo",
          "By “vino”",
          "VINO-A BIJELO",
          "Undo VINO-A BIJELO",
          "Undo",
          "By “vino”",
          "VINO-A PLAV",
          "VINO-A PLAV",
          "BANK-A",
          "Find a category",
          "Find a category",
          "New category",
          "Category for VINO-A PLAV",
          "GAME-A",
          "OTHER-A",
          "Income categories",
          "Next time",
          "Every “dugo”",
          "1,200 earlier rows, 1,000 elsewhere",
          "Every “vino”",
          "6 earlier rows, 0 elsewhere",
          "Every “plav”",
          "1 earlier row, 1 elsewhere",
          "Move 4 rows from OTHER-A and MISC-A",
        ],
        "every reason": [
          "13 payees, 13 rows",
          "Go through 13",
          "WHY-1",
          "1 earlier row",
          "Category for WHY-1",
          "Another category for WHY-1",
          "WHY-2",
          "3 of 12 earlier rows",
          "Category for WHY-2",
          "Another category for WHY-2",
          "WHY-3",
          "“why”: 2 earlier rows",
          "Category for WHY-3",
          "Another category for WHY-3",
          "WHY-4",
          "“why”: 900 of 1,000 earlier rows",
          "Category for WHY-4",
          "Another category for WHY-4",
          "WHY-5",
          "Your import rules",
          "Category for WHY-5",
          "Another category for WHY-5",
          "WHY-6",
          "Your word “hep”",
          "Category for WHY-6",
          "Another category for WHY-6",
          "WHY-7",
          "Category for WHY-7",
          "Another category for WHY-7",
          "WHY-8",
          "“zorb”: 3 of 4 earlier rows",
          "Category for WHY-8",
          "Another category for WHY-8",
          "WHY-9",
          "“why” in earlier rows",
          "Category for WHY-9",
          "Another category for WHY-9",
          "WHY-10",
          "Your word “zorb”",
          "Category for WHY-10",
          "Another category for WHY-10",
          "WHY-11",
          "Your choice for this payee",
          "Category for WHY-11",
          "Another category for WHY-11",
          "WHY-12",
          "Refund: 1 purchase there",
          "Category for WHY-12",
          "Another category for WHY-12",
          "WHY-13",
          "Refund: 3 purchases there",
          "Category for WHY-13",
          "Another category for WHY-13",
        ],
        "going through": [
          "Go through",
          "1 of 6",
          "Close",
          "BANK-A",
          "BANK-A",
          "1",
          "Find a category",
          "Find a category",
          "New category",
          "GAME-A",
          "OTHER-A",
          "Income categories",
          "Back",
          "Skip",
        ],
        "gone through, all sorted": [
          "Nothing left to sort",
          "IMPORT-A",
          "Undo QUIM-A",
          "Undo",
          "Undo PLUM-A",
          "Undo",
          "Go through",
          "2 of 2",
          "Close",
          "Nothing left to sort",
          "IMPORT-A",
          "Back",
          "Show the list",
        ],
        "gone through, one skipped": [
          "1 payee, 1 row",
          "3 of 12 earlier rows",
          "Undo PLUM-A",
          "Undo",
          "Go through",
          "2 of 2",
          "Close",
          "1 payee skipped",
          "IMPORT-A",
          "Back",
          "Show the list",
        ],
        "more than fit": [
          "30 payees, 30 rows",
          "Go through 30",
          "GROUP-0",
          "FOOD-A, change the category for GROUP-0",
          "GROUP-1",
          "FOOD-A, change the category for GROUP-1",
          "GROUP-2",
          "FOOD-A, change the category for GROUP-2",
          "GROUP-3",
          "FOOD-A, change the category for GROUP-3",
          "GROUP-4",
          "FOOD-A, change the category for GROUP-4",
          "File 5 payees",
          "then 2 more",
          "REST-0",
          "Category for REST-0",
          "Another category for REST-0",
          "REST-1",
          "Category for REST-1",
          "Another category for REST-1",
          "REST-2",
          "Category for REST-2",
          "Another category for REST-2",
          "REST-3",
          "Category for REST-3",
          "Another category for REST-3",
          "REST-4",
          "Category for REST-4",
          "Another category for REST-4",
          "REST-5",
          "Category for REST-5",
          "Another category for REST-5",
          "REST-6",
          "Category for REST-6",
          "Another category for REST-6",
          "REST-7",
          "Category for REST-7",
          "Another category for REST-7",
          "REST-8",
          "Category for REST-8",
          "Another category for REST-8",
          "REST-9",
          "Category for REST-9",
          "Another category for REST-9",
          "REST-10",
          "Category for REST-10",
          "Another category for REST-10",
          "REST-11",
          "Category for REST-11",
          "Another category for REST-11",
          "REST-12",
          "Category for REST-12",
          "Another category for REST-12",
          "REST-13",
          "Category for REST-13",
          "Another category for REST-13",
          "REST-14",
          "Category for REST-14",
          "Another category for REST-14",
          "REST-15",
          "Category for REST-15",
          "Another category for REST-15",
          "REST-16",
          "Category for REST-16",
          "Another category for REST-16",
          "REST-17",
          "Category for REST-17",
          "Another category for REST-17",
          "REST-18",
          "Category for REST-18",
          "Another category for REST-18",
          "REST-19",
          "Category for REST-19",
          "Another category for REST-19",
          "Show 3 more",
        ],
        "no category picked": [
          "5 payees, 5 rows",
          "Go through 5",
          "No category",
          "Undo ZORB-A",
          "Undo",
          "File 1 payee",
          "BANK-A",
          "BANK-A",
          "Find a category",
          "Find a category",
          "New category",
          "Category for ZORB-A",
          "GAME-A",
          "OTHER-A",
          "No category",
          "Income categories",
        ],
        "nothing left": [
          "Nothing left to sort",
          "IMPORT-A",
          "Undo PLUM-A",
          "Undo",
          "Undo ZORB-A",
          "Undo",
          "Filed 2 payees together",
          "Undo 2 payees",
          "Undo all",
        ],
        "on a first import": [
          "6 payees to sort",
          "7 rows",
          "Choose a category for LONE-A",
        ],
        "on a first import with one payee": [
          "1 payee to sort",
          "1 row",
          "Choose a category for LONE-A",
        ],
        "one of the two taken back": [
          "1 payee, 1 row",
          "Category for PLUM-A",
          "Another category for PLUM-A",
          "Undo ZORB-A",
          "Undo",
          "Filed 1 payee together",
          "Undo 1 payee",
          "Undo all",
        ],
        "the likely ones filed together": [
          "4 payees, 4 rows",
          "Go through 4",
          "Undo ZORB-A",
          "Undo",
          "Undo PLUM-A",
          "Undo",
          "Filed 2 payees together",
          "Undo 2 payees",
          "Undo all",
        ],
        "what the app filed, opened": [
          "KNOW-A",
          "3 rows · “zorb” in the text",
        ],
      }
    `)
  })
})

noPlainWordIsLeft(SCENES, THEIRS)
