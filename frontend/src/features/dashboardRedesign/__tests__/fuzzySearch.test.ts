import { describe, expect, it } from 'vitest'
import {
  fuzzyScoreFields,
  highlightMatches,
  normalizeSearchText,
  rankFuzzyItems,
  scoreToken,
} from '../../../../../shared/fuzzySearch'

describe('fuzzySearch (shared zero-dependency matcher)', () => {
  it('folds diacritics and matches case-insensitively', () => {
    expect(normalizeSearchText('Gradska Tržnica — Marić Café')).toBe('gradska trznica — maric cafe')
    expect(scoreToken('trznica', 'Gradska Tržnica')).toBeGreaterThanOrEqual(0.85)
    expect(scoreToken('cafe', 'Café Bar')).toBeCloseTo(0.95, 2)
  })

  it('ranks exact > prefix > word-boundary > substring > subsequence > typo', () => {
    const exact = scoreToken('rent', 'Rent')
    const prefix = scoreToken('rent', 'Rental car')
    const wordBoundary = scoreToken('rent', 'Monthly rent')
    const substring = scoreToken('rent', 'Current account')
    const typo = scoreToken('elctricity', 'Electricity Bill')

    expect(exact).toBe(1)
    expect(prefix).toBeLessThan(exact)
    expect(wordBoundary).toBeLessThan(prefix)
    expect(substring).toBeLessThan(wordBoundary)
    expect(typo).toBeGreaterThan(0.4)
    expect(typo).toBeLessThan(substring)
  })

  it('supports 1-edit typo tolerance and multi-token AND matching across weighted fields', () => {
    const items = [
      { id: '1', title: 'Electricity Bill', category: 'Utilities', amount: '€180.00' },
      { id: '2', title: 'Spotify', category: 'Music', amount: '€11.99' },
      { id: '3', title: 'Gradska Tržnica', category: 'Groceries', amount: '€68.20' },
    ]

    const typoHits = rankFuzzyItems('elctricity', items, (it) => [
      { text: it.title, weight: 1.2 },
      { text: it.category },
    ])
    expect(typoHits.map((r) => r.item.id)).toEqual(['1'])

    // Dropped letter in partial prefix still matches long words.
    expect(scoreToken('elctr', 'Electricity Bill')).toBeGreaterThan(0.4)
    expect(scoreToken('grcer', 'Groceries')).toBeGreaterThan(0.4)

    const multiTokenHits = rankFuzzyItems('elec 180', items, (it) => [
      { text: it.title, weight: 1.2 },
      { text: it.amount },
    ])
    expect(multiTokenHits.map((r) => r.item.id)).toEqual(['1'])

    // Missing second token must reject (AND semantics).
    expect(fuzzyScoreFields('elec 999', [{ text: 'Electricity Bill' }, { text: '€180.00' }])).toBe(
      0
    )
  })

  it('matches acronyms/subsequences while rejecting ultra-sparse noise', () => {
    expect(scoreToken('eb', 'Electricity Bill')).toBeGreaterThan(0.5)
    expect(
      scoreToken(
        'xyz',
        'A very long unrelated transaction description with x and y and z far apart'
      )
    ).toBe(0)
  })

  it('highlights matched substrings while preserving original casing and diacritics', () => {
    const segs = highlightMatches('trznica', 'Gradska Tržnica')
    expect(segs.map((s) => s.text).join('')).toBe('Gradska Tržnica')
    expect(segs.some((s) => s.hit && s.text === 'Tržnica')).toBe(true)
  })
})
