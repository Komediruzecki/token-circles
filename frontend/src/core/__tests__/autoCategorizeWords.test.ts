/**
 * Auto-map's merchant dictionary matches words, and an expense never takes an income category
 * (shared/autoCategorize.ts). It matched each pattern inside the squashed text, so 'rent' in
 * Current, Parent or Different gave Housing at 0.95, and the category's type only sorted them, so
 * an expense reading "Salary advance repayment" got Salary. Every description here is made up.
 */
import { describe, expect, it } from 'vitest'
import { suggestCategory } from '../../../../shared/autoCategorize'
import type { MatchCategory } from '../../../../shared/autoCategorize'

const CATEGORIES: MatchCategory[] = [
  { id: 1, name: 'Housing', color: null, type: 'expense' },
  { id: 2, name: 'Salary', color: null, type: 'income' },
  { id: 3, name: 'Dining', color: null, type: 'expense' },
  { id: 4, name: 'Shopping', color: null, type: 'expense' },
  { id: 5, name: 'Utilities', color: null, type: 'expense' },
]

const suggest = (description: string, type?: string) =>
  suggestCategory({ description, type }, CATEGORIES, [])?.category_name ?? null

describe('the merchant dictionary', () => {
  it.each([
    'TEST CURRENT ACCOUNT FEE',
    'TEST PARENT TEACHER ASSOC',
    'DIFFERENT TEST SHOP',
    'TORRENT TEST',
  ])('takes no pattern from inside a word: %s', (description) => {
    expect(suggest(description, 'expense')).not.toBe('Housing')
  })

  it('still finds a pattern at the start of a word, with digits or punctuation beside it', () => {
    expect(suggest('MONTHLY RENT TEST', 'expense')).toBe('Housing')
    expect(suggest('RENT2026 TEST', 'expense')).toBe('Housing')
    expect(suggest("TEST MCDONALD'S 0000", 'expense')).toBe('Dining')
    expect(suggest('H&M TEST STORE', 'expense')).toBe('Shopping')
    expect(suggest('ELECTRICITY TEST CO', 'expense')).toBe('Utilities')
  })
})

describe('a dictionary pattern', () => {
  it.each(['ZARAGOZA TEST HOTEL', 'TARGETED THERAPY TEST'])(
    'matches no longer word that starts with it: %s',
    (description) => {
      expect(suggest(description, 'expense')).not.toBe('Shopping')
    }
  )

  it('matches the whole word, its plural and its possessive', () => {
    expect(suggest('ZARA TEST STORE', 'expense')).toBe('Shopping')
    expect(suggest('TEST WENDYS 0000', 'expense')).toBe('Dining')
    expect(suggest("TEST WENDY'S 0000", 'expense')).toBe('Dining')
  })
})

describe('the type of the transaction', () => {
  it('keeps an expense out of an income category', () => {
    expect(suggest('SALARY ADVANCE REPAYMENT TEST', 'expense')).toBeNull()
  })

  it('lets income take an income category, and a spending one as money back', () => {
    expect(suggest('SALARY TEST EMPLOYER', 'income')).toBe('Salary')
    expect(suggest('TEST RESTAURANT REFUND', 'income')).toBe('Dining')
  })

  it('keeps a learned mapping to an income category off an expense', () => {
    const learned = [
      { id: 1, pattern: 'test employer', category_id: 2, confidence: 1, use_count: 3 },
    ]
    expect(
      suggestCategory(
        { description: 'TEST EMPLOYER CANTEEN', type: 'expense' },
        CATEGORIES,
        learned
      )
    ).toBeNull()
    expect(
      suggestCategory({ description: 'TEST EMPLOYER', type: 'income' }, CATEGORIES, learned)
        ?.category_name
    ).toBe('Salary')
  })
})

describe('a candidate the type rules out', () => {
  it('stops no later match the expense can take', () => {
    // 'salary' (0.95) is ruled out, so 'restaurant' (0.85) still wins.
    expect(suggest('SALARY DAY TEST RESTAURANT', 'expense')).toBe('Dining')
  })
})
