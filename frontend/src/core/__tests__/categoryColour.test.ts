/**
 * How a category's or a tag's colour is drawn (categoryColour.ts): its own hue, as light and as muted as
 * every other's in the theme, whatever colour the person picked. A category nobody picked one for has
 * none, and neither has one that wears what the app gave it.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is walked from src/. */
import { readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CATEGORY_COLORS, GIVEN_CATEGORY_COLORS } from '../../../../shared/categoryColors'
import { DEFAULT_CATEGORY_COLOR } from '../../../../shared/categorySchema'
import { apart, contrast, paint, sourceFiles, SRC, THEMED } from '../../__tests__/themeCss'
import {
  clusterRecurringItems,
  shortenClusterName,
} from '../../features/billsRedesign/clusterRecurringItems'
import { categoryColour, ownColour, PLAIN_COLOUR, tagColour } from '../categoryColour'
import type { RecurringRecord } from '../../features/billsRedesign/clusterRecurringItems'

const PICKED = [
  '#ff0000',
  '#ffff00',
  '#00ff00',
  '#00ffff',
  '#0000ff',
  '#ff00ff',
  '#000000',
  '#ffffff',
  '#fa0',
]
const hue = (colour: string) => Number(/ ([\d.]+)\)$/.exec(colour)?.[1])

describe('a stored colour', () => {
  it('keeps its hue, with no more colour in it than the next', () => {
    expect(hue(categoryColour('#ff0000'))).toBeCloseTo(29, 0)
    expect(hue(categoryColour('#0000ff'))).toBeCloseTo(264, 0)
    for (const picked of PICKED) {
      const chroma = Number(/ ([\d.]+) [\d.]+\)$/.exec(categoryColour(picked))?.[1])
      expect(chroma, picked).toBeLessThanOrEqual(0.095)
    }
  })

  it('is one plain tone while nobody has picked one', () => {
    for (const none of [null, undefined, '', 'tomato', DEFAULT_CATEGORY_COLOR])
      expect(categoryColour(none)).toBe(PLAIN_COLOUR)
  })

  // A thin ring or a dot of it is all there is to see: 3:1, as for any drawing that means something.
  it.each(THEMED)('stands off a card and a dialog at 3:1 or more in $id', ({ tokens }) => {
    for (const drawn of [PLAIN_COLOUR, ...PICKED.map(categoryColour)]) {
      const here = new Map([...tokens, ['--drawn', drawn]])
      for (const ground of ['--card-bg', '--dialog-bg'])
        expect(contrast(here, '--drawn', ground), `${drawn} on ${ground}`).toBeGreaterThanOrEqual(3)
    }
  })

  // One raw dot in a list of muted ones is the loudest thing on the page.
  it('is never drawn as it was stored', () => {
    const raw = sourceFiles(/\.tsx$/).flatMap((file) =>
      [
        ...readFileSync(file, 'utf8').matchAll(
          /(?:style=\{\{ *(?:background|'background-color'|color)|'--cat-accent'): (?!(?:category|tag|own)Colour\()([^{}\n]*\.(?:color|category_color|categoryColor)\b)/g
        ),
      ].map(([, what]) => `${relative(SRC, file)}: ${what}`)
    )
    // The log's levels have colours of their own.
    expect(raw.filter((place) => !place.startsWith('components/LogViewer.tsx'))).toEqual([])
  })
})

describe('whose colour it is', () => {
  const read = (file: string) => readFileSync(join(SRC, '../..', file), 'utf8')
  /** Each place where the app writes a category's colour that nobody picked, and what it writes there. */
  const GIVEN = {
    'worker/src/profileData.ts': /\bcolor: '(#[0-9a-f]{6})'/gi,
    'worker/src/routes/budgets.ts': /\bcategory_color: '(#[0-9a-f]{6})'/gi,
    'worker/src/routes/imports.ts': /^ {2}'(#[0-9a-f]{6})',$/gim,
    'shared/peopleLedger.ts': /\bcolor: '(#[0-9a-f]{6})'/gi,
    'frontend/src/core/storage/idb.ts': /\bcolor: '(#[0-9a-f]{6})'/gi,
    'frontend/src/core/storage/handlers/importFlow.ts': /^ {2}'(#[0-9a-f]{6})',$/gim,
  }

  it.each(Object.entries(GIVEN))('%s gives none that counts as picked', (file, colour) => {
    const given = [...read(file).matchAll(colour)].map(([, hex]) => hex!)
    expect(given.length).toBeGreaterThan(0)
    expect(given.filter((hex) => ownColour(hex) !== null)).toEqual([])
  })

  it('each one to pick is a colour, and none of them is ever given', () => {
    for (const { name, color } of CATEGORY_COLORS) {
      expect(ownColour(color), name).not.toBeNull()
      expect(GIVEN_CATEGORY_COLORS.has(color), name).toBe(false)
    }
  })

  it.each(THEMED)('the ones to pick are told apart in $id', ({ tokens }) => {
    const drawn = CATEGORY_COLORS.map(({ name, color }) => ({
      name,
      at: paint(ownColour(color)!, tokens)!,
    }))
    for (const [i, one] of drawn.entries())
      for (const two of drawn.slice(i + 1))
        expect(apart(one.at, two.at), `${one.name} and ${two.name}`).toBeGreaterThanOrEqual(5.5)
  })

  it('a tag keeps the one it was made with', () => {
    expect(ownColour('#22c55e')).toBeNull()
    expect(hue(tagColour('#22c55e'))).toBeCloseTo(hue(tagColour('#22C55E')))
    expect(tagColour('#22c55e')).toMatch(/^oklch/)
    expect(tagColour(null)).toBe(PLAIN_COLOUR)
  })
})

describe('the groups on the wheel of bills', () => {
  const bill = (id: number, category: string, colour: string | null): RecurringRecord => ({
    id,
    name: `Example ${id}`,
    amount: 100 - id,
    due_date: '2027-01-15',
    category_id: id,
    category_name: category,
    category_color: colour,
    frequency: 'monthly',
    paid: false,
    autopay: false,
    profile_id: 1,
    is_active: 1,
  })

  it("wear their categories' colours, and the ones folded into Other wear none", () => {
    const names = ['Home', 'Power', 'Phone', 'Music', 'Water', 'News']
    const items = names.map((name, i) => bill(i + 1, name, i === 1 ? null : '#eb8d86'))
    const { clusters } = clusterRecurringItems(items, '2027-01-02')
    expect(clusters.map((c) => [c.name, c.color, c.folded])).toEqual([
      ['Home', '#eb8d86', false],
      ['Power', null, false],
      ['Phone', '#eb8d86', false],
      ['Music', '#eb8d86', false],
      ['Other', null, true],
    ])
  })

  it('keep a name of fourteen letters whole', () => {
    expect(shortenClusterName('Transportation')).toBe('Transportation')
    expect(shortenClusterName('Food & Groceries')).toBe('Food')
    expect(shortenClusterName('Entertainments!')).toBe('Entertainme.')
  })
})
