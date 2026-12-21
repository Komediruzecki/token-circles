/**
 * Bounded keywords and the expense type guard (shared/bankImport/categoryRules.ts, classify.ts).
 *
 * A plain keyword is a case-insensitive substring, so the Salary keyword 'plaća' matched inside
 * 'PLAĆANJE', the start of every PBZ card payment, and a card payment with no keyword of its own
 * went in as an expense under Salary. Square brackets bound a keyword to a whole word, or to the
 * start or the end of one; the built-in keywords that were traps hold them, and a saved rule set
 * that still holds one of them plain reads it bounded too. An expense row takes no rule whose
 * category only income goes under. Every description here is made up.
 */
import { describe, expect, it } from 'vitest'
import {
  BOUNDED_BUILT_IN_KEYWORDS,
  DEFAULT_CATEGORY_RULES,
  DEFAULT_CATEGORY_RULES_WORLDWIDE,
  keywordKey,
  matchCategory,
  matchedKeyword,
  readKeyword,
} from '../../../../../shared/bankImport/categoryRules'
import { buildTxn, isIncomeOnlyCategory } from '../../../../../shared/bankImport/classify'
import {
  checkBankImportRulesSpec,
  collectRuleWarnings,
  formatCategoryRulesCsv,
  parseRulesCsv,
  resolveEffectiveRules,
} from '../../../../../shared/bankImport/rulesSpec'
import { keywordsOf } from '../rulesCheck'
import type { RawTxn } from '../../../../../shared/bankImport/classify'
import type { CategoryRuleSet, TransformContext } from '../../../../../shared/bankImport/types'

/** The Salary rule as the built-in Croatian rules had it up to 6.0.0, as saved rule sets hold it. */
const OLD_SALARY_RULE = {
  category: 'Salary',
  formerly: ['Salary Eur'],
  keywords: [
    'isplata plaće',
    'isplata place',
    'isplata potpore',
    'neto plaća',
    'neto placa',
    'naknada za prijevoz',
    'naknada za bolovanje',
    'plaća',
    'salary',
    'payroll',
  ],
}

const ctx = (over: Partial<TransformContext> = {}): TransformContext => ({
  targetAccount: 'Test Giro',
  categoryRules: DEFAULT_CATEGORY_RULES,
  transferRules: { ownAccounts: [], keywords: [], counterparts: {} },
  knownAccounts: [],
  ...over,
})

const raw = (description: string, amount: number): RawTxn => ({
  date: '2026-11-03',
  amount,
  currency: 'EUR',
  description,
  counterparty: description,
})

describe('a bounded keyword', () => {
  const rules: CategoryRuleSet = [
    { category: 'Whole', keywords: ['[plaća]'] },
    { category: 'Start', keywords: ['[esso'] },
    { category: 'End', keywords: ['spar]'] },
  ]

  it('in [brackets] matches only the whole word, letters with diacritics included', () => {
    expect(matchCategory('NETO PLAĆA 11/2026', rules)).toBe('Whole')
    expect(matchCategory('plaća', rules)).toBe('Whole')
    expect(matchCategory('POS PLAĆANJE TEST SHOP', rules)).toBeNull()
    expect(matchCategory('ISPLAĆA', rules)).toBeNull()
    // Only a letter extends a word: punctuation and digits end one, as card descriptors glue a
    // store number or a date to the name (SPAR1234, ZET0042).
    expect(matchCategory('PLAĆA-11/2026', rules)).toBe('Whole')
    expect(matchCategory('PLAĆA2026', rules)).toBe('Whole')
    expect(matchCategory('2026PLAĆA', rules)).toBe('Whole')
  })

  it('with only a leading bracket must start a word, with only a trailing one must end it', () => {
    expect(matchCategory('ESSO STATION 0000', rules)).toBe('Start')
    expect(matchCategory('ESSOTANK 0000', rules)).toBe('Start')
    expect(matchCategory('TEST ESPRESSO BAR', rules)).toBeNull()
    expect(matchCategory('INTERSPAR TEST', rules)).toBe('End')
    expect(matchCategory('SPAR 0000 TEST', rules)).toBe('End')
    expect(matchCategory('SPARKASSE TEST', rules)).toBeNull()
  })

  it('counts as long as its text, so a longer plain keyword still wins', () => {
    const longer: CategoryRuleSet = [
      { category: 'Salary', keywords: ['[plaća]'] },
      { category: 'Pay corrections', keywords: ['plaća st'] },
    ]
    expect(matchCategory('PLAĆA STORNO', longer)).toBe('Pay corrections')
    expect(matchedKeyword('NETO PLAĆA', longer[0]!)).toBe('[plaća]')
  })

  it('is read as a plain keyword when the brackets hold nothing', () => {
    expect(readKeyword('[]')).toEqual({ text: '[]', wordStart: false, wordEnd: false })
    expect(readKeyword('[')).toEqual({ text: '[', wordStart: false, wordEnd: false })
    expect(readKeyword(' [ Plaća ] ')).toEqual({ text: 'plaća', wordStart: true, wordEnd: true })
    expect(matchCategory('A [] B', [{ category: 'Literal', keywords: ['[]'] }])).toBe('Literal')
  })
})

describe('a plain keyword', () => {
  it('still matches inside a longer word, as every saved keyword always has', () => {
    const saved: CategoryRuleSet = [
      { category: 'Insurance', keywords: ['osiguranj'] },
      { category: 'Bank Fees', keywords: ['naknad'] },
      { category: 'Pets', keywords: ['pet'] },
    ]
    expect(matchCategory('POLICA OSIGURANJA 0000', saved)).toBe('Insurance')
    expect(matchCategory('NAKNADE ZA VOĐENJE', saved)).toBe('Bank Fees')
    expect(matchCategory('CARPET TEST STORE', saved)).toBe('Pets')
  })

  it('that a built-in rule bounds since 6.0.1 reads bounded in a saved set too', () => {
    const saved: CategoryRuleSet = [OLD_SALARY_RULE]
    expect(matchCategory('POS PLAĆANJE TEST SHOP', saved)).toBeNull()
    expect(matchCategory('PLAĆA 11/2026 TEST EMPLOYER', saved)).toBe('Salary')
    expect(matchCategory('ISPLATA PLAĆE TEST EMPLOYER', saved)).toBe('Salary')
    expect(readKeyword('Plaća')).toEqual({ text: 'plaća', wordStart: true, wordEnd: true })
    expect(keywordKey('plaća')).toBe(keywordKey('[plaća]'))
    // Only the keyword exactly: a longer one holding it stays plain.
    expect(readKeyword('neto plaća').wordStart).toBe(false)
    expect(matchCategory('SPARKASSE TEST', [{ category: 'Groceries', keywords: ['spar'] }])).toBe(
      null
    )
    expect(matchCategory('INTERSPAR TEST', [{ category: 'Groceries', keywords: ['spar'] }])).toBe(
      'Groceries'
    )
  })
})

describe('the built-in rules', () => {
  const builtIn = [...DEFAULT_CATEGORY_RULES, ...DEFAULT_CATEGORY_RULES_WORLDWIDE].flatMap(
    (rule) => rule.keywords
  )

  it('hold every keyword BOUNDED_BUILT_IN_KEYWORDS lists, and bound no other', () => {
    const bounded = builtIn.filter((kw) => {
      const pattern = readKeyword(kw)
      return pattern.wordStart || pattern.wordEnd
    })
    // Each bounded built-in keyword is written with its brackets, so the list reads it alike.
    for (const kw of bounded) expect(BOUNDED_BUILT_IN_KEYWORDS).toContain(kw)
    for (const kw of BOUNDED_BUILT_IN_KEYWORDS) {
      if (kw === '[placa]') continue // new in 6.0.1 beside '[plaća]', for exports without diacritics
      expect(builtIn).toContain(kw)
    }
  })

  // The traps the 6.0.1 audit found, each a made-up line with the word that held a keyword.
  it.each([
    ['POS PLAĆANJE TEST SHOP 0000', null],
    ['POS PLACANJE TEST SHOP 0000', null],
    ['SPARKASSE TEST UEBERTRAG', null],
    ['EMMEZETA TEST 0000', null],
    ['TURISTIČKA AGENCIJA TEST', null],
    ['SHAKE BAR TEST', null],
    ['HUBER TEST MIETE', null],
    ['SHEPHERD TEST LTD', null],
    ['INTERSPAR TEST 0000', 'Groceries'],
    ['SPAR 0000 TEST', 'Groceries'],
    ['ZET TEST TICKET', 'Transportation'],
    ['HAK TEST CLANARINA', 'Transportation'],
    ['ENC TEST BOX', 'Transportation'],
    ['HEP ELEKTRA TEST', 'Utilities'],
    ['UBER *TRIP TEST', 'Transportation'],
    ['UBERTRIP TEST', 'Transportation'],
    ['SPAR1234 TEST', 'Groceries'],
    ['ZET0042 TEST', 'Transportation'],
    ['HEP1 TEST', 'Utilities'],
    ['UPLATA PLAĆE TEST EMPLOYER', 'Salary'],
    ['DIO PLAĆU TEST', 'Salary'],
    // 'place' without its diacritic is an English word (MARKET PLACE): only 'isplata place' has it.
    ['UPLATA PLACE TEST EMPLOYER', null],
    ['TEST MARKET PLACE 0000', null],
    ['NAKNADA ZA NEZAPOSLENE TEST', 'Salary'],
    ['DOPUNSKO OSIGURANJE TEST', 'Healthcare'],
    ['METRO CASH AND CARRY TEST', 'Groceries'],
    ['TOMMY HILFIGER TEST', 'Shopping'],
    ['TOMMY TEST 0000', 'Groceries'],
    ['DISNEYLAND TEST', 'Entertainment'],
    ['NETO PLAĆA TEST EMPLOYER', 'Salary'],
    ['PLACA 11/2026 TEST EMPLOYER', 'Salary'],
  ])('Croatian: %s gets %s', (text, category) => {
    expect(matchCategory(text, DEFAULT_CATEGORY_RULES)).toBe(category)
  })

  it.each([
    ['TEST ESPRESSO BAR', null],
    ['TEST ACCESSORIES STORE', null],
    ['GARIBALDI TEST LTD', null],
    ['ALDI SUED TEST', 'Groceries'],
    ['ESSO TEST STATION', 'Transportation'],
    ['TEST HOSPITALITY GROUP', null],
    ['TEST HOSPITAL', 'Healthcare'],
    ['TEST HOSPITALS TRUST', 'Healthcare'],
    ['OTHERWISE TEST', null],
    ['WISE TEST PAYMENT', 'Transfers'],
    ['REVOLUTION TEST BAR', null],
    ['REVOLUT**0000*', 'Transfers'],
    ['HUBER TEST', null],
    ['REVOLUT1234 TEST', 'Transfers'],
    ['UBERTRIP TEST', 'Transportation'],
    ['METRO CASH AND CARRY TEST', 'Groceries'],
    ['STOLLEN TEST BAKERY', null],
    ['TEST TOLL ROAD', 'Transportation'],
    ['BOOTSTRAP TEST LTD', null],
    ['BOOTS UK TEST', 'Healthcare'],
    ['INTERNET BANKING CARD FEE TEST', 'Bank Fees'],
    ['ACCIDENTAL DAMAGE TEST', null],
    ['TEST DENTAL CARE', 'Healthcare'],
  ])('Worldwide: %s gets %s', (text, category) => {
    expect(matchCategory(text, DEFAULT_CATEGORY_RULES_WORLDWIDE)).toBe(category)
  })
})

describe('an expense row', () => {
  it('"POS PLAĆANJE <unknown merchant>" goes in as an expense with the fallback category', () => {
    const txn = buildTxn(raw('POS PLAĆANJE TEST SHOP 0000', -12.5), ctx())
    expect(txn).toMatchObject({ type: 'Expense', category: 'Other', amount: 12.5 })
  })

  it('never takes a category only income goes under, with a saved set holding the old Salary rule', () => {
    // A saved 'replace' set: the old Salary rule, with plain 'plaća', and nothing else. A word of
    // it that does match an expense is refused too, as Salary is income-only.
    const categories = [{ name: 'Salary', type: 'income' }]
    for (const text of ['POS PLAĆANJE TEST SHOP 0000', 'STORNO ISPLATA PLAĆE', 'STORNO PLAĆA']) {
      expect(
        buildTxn(raw(text, -12.5), ctx({ categoryRules: [OLD_SALARY_RULE], categories })),
        text
      ).toMatchObject({ type: 'Expense', category: 'Other' })
    }
  })

  it("a saved built-in word stays the app's in a rule the person renamed or cut to that word", () => {
    const categories = [{ name: 'My pay', type: 'income' }]
    for (const keywords of [OLD_SALARY_RULE.keywords, ['plaća']]) {
      for (const text of ['POS PLAĆANJE TEST SHOP 0000', 'STORNO PLAĆA']) {
        expect(
          buildTxn(
            raw(text, -12.5),
            ctx({ categoryRules: [{ category: 'My pay', keywords }], categories })
          ),
          `${text} with ${keywords.length} keywords`
        ).toMatchObject({ type: 'Expense', category: 'Other' })
      }
    }
  })

  it('goes under an income category by a word the person added, next to the built-in ones too', () => {
    const categories = [{ name: 'Salary', type: 'income' }]
    const saved = { ...OLD_SALARY_RULE, keywords: [...OLD_SALARY_RULE.keywords, 'test shop'] }
    const filed = (text: string) =>
      buildTxn(raw(text, -12.5), ctx({ categoryRules: [saved], categories })).category
    expect(filed('POS PLAĆANJE TEST SHOP 0000')).toBe('Salary')
    expect(filed('POS PLAĆANJE TEST KIOSK 0000')).toBe('Other')
  })

  it('on a wrong-type longest match goes on to the next best rule of its own type', () => {
    const saved: CategoryRuleSet = [
      { category: 'Salary', keywords: ['isplata plaće'] },
      { category: 'Shopping', keywords: ['test shop'] },
    ]
    const txn = buildTxn(
      raw('STORNO ISPLATA PLAĆE TEST SHOP 0000', -12.5),
      ctx({ categoryRules: saved, categories: [{ name: 'Salary', type: 'income' }] })
    )
    expect(txn).toMatchObject({ type: 'Expense', category: 'Shopping' })
  })

  it('a reversed salary payment, money out in salary words, takes no Salary either', () => {
    const txn = buildTxn(raw('STORNO ISPLATA PLAĆE TEST EMPLOYER', -1000), ctx())
    expect(txn).toMatchObject({ type: 'Expense', category: 'Other' })
  })

  it('takes a category the space holds as spending, whatever its name reads as', () => {
    // A business that pays salaries keeps an expense category named Salary.
    const rules: CategoryRuleSet = [{ category: 'Salary', keywords: ['test payroll run'] }]
    expect(
      buildTxn(
        raw('TEST PAYROLL RUN 11/2026', -3000),
        ctx({ categoryRules: rules, categories: [{ name: 'Salary', type: 'expense' }] })
      )
    ).toMatchObject({ type: 'Expense', category: 'Salary' })
  })
})

describe('an income row', () => {
  it('an insurance refund stays under the category the insurance is spent under', () => {
    // Croatian rules file insurance under Utilities; money back from it is Utilities' too.
    const txn = buildTxn(raw('POVRAT OSIGURANJA TEST 0000', 30), ctx())
    expect(txn).toMatchObject({ type: 'Income', category: 'Utilities' })
  })

  it('"ISPLATA PLAĆE" goes in as income under Salary', () => {
    const txn = buildTxn(
      raw('ISPLATA PLAĆE TEST EMPLOYER', 1500),
      ctx({ categories: [{ name: 'Salary', type: 'income' }] })
    )
    expect(txn).toMatchObject({ type: 'Income', category: 'Salary', amount: 1500 })
  })

  it("from a merchant with a keyword keeps the merchant's category: a refund", () => {
    const categories = [{ name: 'Groceries', type: 'expense' }]
    expect(buildTxn(raw('POVRAT KONZUM TEST 0000', 12.4), ctx({ categories }))).toMatchObject({
      type: 'Income',
      category: 'Groceries',
    })
  })
})

describe('isIncomeOnlyCategory', () => {
  it("reads the space's types first, and the name only where the space has no such category", () => {
    expect(isIncomeOnlyCategory('Salary', [{ name: 'salary', type: 'income' }])).toBe(true)
    expect(isIncomeOnlyCategory('Salary', [{ name: 'Salary', type: 'expense' }])).toBe(false)
    expect(
      isIncomeOnlyCategory('Salary', [
        { name: 'Salary', type: 'income' },
        { name: 'Salary', type: 'expense' },
      ])
    ).toBe(false)
    expect(isIncomeOnlyCategory('Salary', [{ name: 'Salary', type: 'transfer' }])).toBe(false)
    expect(isIncomeOnlyCategory('Salary')).toBe(true)
    expect(isIncomeOnlyCategory('Income')).toBe(true)
    expect(isIncomeOnlyCategory('Groceries')).toBe(false)
    expect(isIncomeOnlyCategory('Other')).toBe(false)
  })
})

describe('rule files with bounded keywords', () => {
  it('round-trip through JSON, CSV and the editor', () => {
    const checked = checkBankImportRulesSpec({
      mode: 'replace',
      categoryRules: [{ category: 'Salary', keywords: ['[plaća]', 'spar]', '[esso'] }],
    })
    expect(checked.ok).toBe(true)
    if (!checked.ok) return
    expect(checked.value.categoryRules[0]!.keywords).toEqual(['[plaća]', 'spar]', '[esso'])
    const csv = formatCategoryRulesCsv(checked.value.categoryRules)
    const parsed = parseRulesCsv(csv)
    expect(parsed.ok && parsed.value.categoryRules[0]!.keywords).toEqual([
      '[plaća]',
      'spar]',
      '[esso',
    ])
    expect(keywordsOf(checked.value.categoryRules[0]!.keywords.join(', '))).toEqual([
      '[plaća]',
      'spar]',
      '[esso',
    ])
  })

  it('a saved plain built-in keyword overrides its bounded built-in form in extend mode', () => {
    // A personal rule that moves 'spar' elsewhere takes the built-in 'spar]' with it.
    const effective = resolveEffectiveRules({
      version: 1,
      mode: 'extend',
      baseGroup: 'croatian',
      categoryRules: [{ category: 'Shopping', keywords: ['spar'] }],
      transferRules: { ownAccounts: [], keywords: [], counterparts: {} },
    })
    const groceries = effective.categoryRules.find((rule) => rule.category === 'Groceries')
    expect(groceries?.keywords).not.toContain('spar]')
    expect(matchCategory('INTERSPAR TEST', effective.categoryRules)).toBe('Shopping')
  })

  it('warn about a short keyword only when it is not a whole word', () => {
    const warnings = collectRuleWarnings([{ category: 'Transport', keywords: ['[zet]', 'bus'] }])
    expect(warnings.some((w) => w.includes('"bus"'))).toBe(true)
    expect(warnings.some((w) => w.includes('[zet]'))).toBe(false)
  })
})
