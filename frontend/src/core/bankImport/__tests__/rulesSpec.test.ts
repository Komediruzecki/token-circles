import { describe, expect, it } from 'vitest'
import { matchCategory } from '../../../../../shared/bankImport/categoryRules'
import {
  BANK_IMPORT_RULES_SCHEMA,
  checkBankImportRulesSpec,
  defaultBankImportRulesSpec,
  exportBankImportRulesJson,
  formatCategoryRulesCsv,
  mergeBankImportRulesSpec,
  parseCategoryRulesCsv,
  resolveEffectiveRules,
  testBankImportRules,
} from '../../../../../shared/bankImport/rulesSpec'

describe('checkBankImportRulesSpec', () => {
  it('validates and normalizes a version-1 extend spec with personal category and transfer rules', () => {
    const checked = checkBankImportRulesSpec({
      $schema: BANK_IMPORT_RULES_SCHEMA,
      version: 1,
      mode: 'extend',
      baseGroup: 'Croatian',
      notes: '  Personal rules  ',
      categoryRules: [
        { category: ' Company ', keywords: [' Acme SaaS ', 'acme saas', 'ToolBox'] },
        { category: 'Transportation', formerly: ['Car (Gas)'], keywords: ['fuel depot'] },
      ],
      transferRules: {
        ownAccounts: ['Main Giro', ' main giro ', 'Savings'],
        keywords: ['top-up', 'Top-Up', 'internal move'],
        counterparts: { ' 1111 ': 'Main Giro', IBKR: 'Broker' },
      },
    })
    expect(checked.ok).toBe(true)
    if (!checked.ok) return
    expect(checked.value).toEqual({
      version: 1,
      mode: 'extend',
      baseGroup: 'croatian',
      notes: 'Personal rules',
      categoryRules: [
        { category: 'Company', keywords: ['Acme SaaS', 'ToolBox'] },
        { category: 'Transportation', formerly: ['Car (Gas)'], keywords: ['fuel depot'] },
      ],
      transferRules: {
        ownAccounts: ['Main Giro', 'Savings'],
        keywords: ['top-up', 'internal move'],
        counterparts: { '1111': 'Main Giro', ibkr: 'Broker' },
      },
    })
  })

  it('refuses invalid version, mode, baseGroup, empty keywords, and malformed counterparts', () => {
    expect(checkBankImportRulesSpec(null).ok).toBe(false)
    const bad = checkBankImportRulesSpec({
      version: 2,
      mode: 'overlay',
      baseGroup: 'mars',
      categoryRules: [{ category: '', keywords: [] }],
      transferRules: { counterparts: { '1111': '' } },
    })
    expect(bad.ok).toBe(false)
    if (bad.ok) return
    expect(Object.keys(bad.fields).sort()).toEqual([
      'baseGroup',
      'categoryRules.0.category',
      'categoryRules.0.keywords',
      'mode',
      'transferRules.counterparts',
      'version',
    ])
  })
})

describe('resolveEffectiveRules', () => {
  it('layers personal rules onto built-ins in extend mode without collapsing distinct Transportation formerly groups', () => {
    const spec = defaultBankImportRulesSpec('croatian')
    spec.categoryRules = [
      { category: 'Company', keywords: ['acme corp'] },
      { category: 'Transportation', formerly: ['Car (Gas)'], keywords: ['station north'] },
      // Override a built-in keyword to a personal category.
      { category: 'My Media', keywords: ['netflix'] },
    ]
    spec.transferRules = {
      ownAccounts: ['Main Giro'],
      keywords: ['internal wire'],
      counterparts: { '9999': 'Main Giro' },
    }

    const effective = resolveEffectiveRules(spec)
    expect(matchCategory('ACME CORP INVOICE', effective.categoryRules)).toBe('Company')
    // Legacy spaces keep Car (Gas) vs Transport apart even after extending Fuel.
    const legacySpace = ['Car (Gas)', 'Transport']
    expect(matchCategory('STATION NORTH 0000', effective.categoryRules, legacySpace)).toBe(
      'Car (Gas)'
    )
    expect(matchCategory('PARKING TEST 0000', effective.categoryRules, legacySpace)).toBe(
      'Transport'
    )
    // Personal keyword override beats built-in Subscriptions rule for "netflix".
    expect(matchCategory('NETFLIX MONTHLY', effective.categoryRules)).toBe('My Media')
    // Built-in keywords outside personal overrides stay active.
    expect(matchCategory('KONZUM TEST', effective.categoryRules)).toBe('Groceries')
    // Transfer keywords union defaults + personal additions.
    expect(effective.transferRules.keywords).toContain('top-up')
    expect(effective.transferRules.keywords).toContain('internal wire')
    expect(effective.transferRules.counterparts).toEqual({ '9999': 'Main Giro' })
  })

  it('uses only stored rules in replace mode', () => {
    const effective = resolveEffectiveRules({
      version: 1,
      mode: 'replace',
      baseGroup: 'croatian',
      categoryRules: [{ category: 'Custom', keywords: ['widget'] }],
      transferRules: { ownAccounts: [], keywords: ['custom move'], counterparts: {} },
    })
    expect(matchCategory('WIDGET SHOP', effective.categoryRules)).toBe('Custom')
    expect(matchCategory('KONZUM TEST', effective.categoryRules)).toBeNull()
    expect(effective.transferRules.keywords).toEqual(['custom move'])
  })
})

describe('mergeBankImportRulesSpec', () => {
  it('merges categories, re-homes moved keywords, and warns on short keywords', () => {
    const current = {
      ...defaultBankImportRulesSpec('croatian'),
      categoryRules: [
        { category: 'Company', keywords: ['acme', 'shared-tool'] },
        { category: 'Shopping', keywords: ['store-a'] },
      ],
      transferRules: {
        ownAccounts: ['Main'],
        keywords: ['top-up'],
        counterparts: { '1111': 'Main' },
      },
    }
    const incoming = {
      ...defaultBankImportRulesSpec('croatian'),
      categoryRules: [
        { category: 'Subscriptions', keywords: ['shared-tool', 'xyz'] },
        { category: 'Shopping', keywords: ['store-b'] },
      ],
      transferRules: {
        ownAccounts: ['Main', 'Savings'],
        keywords: ['top-up', 'wire'],
        counterparts: { '2222': 'Savings' },
      },
    }

    const { next, diff } = mergeBankImportRulesSpec(current, incoming, 'merge')
    expect(diff.addedCategories).toEqual(['Subscriptions'])
    expect(diff.updatedCategories.sort()).toEqual(['Company', 'Shopping'])
    expect(diff.addedKeywords).toBe(3)
    expect(diff.addedCounterparts).toBe(1)
    expect(diff.addedOwnAccounts).toBe(1)
    expect(diff.addedTransferKeywords).toBe(1)
    expect(diff.warnings.some((w) => w.includes('"xyz"'))).toBe(true)
    expect(next.categoryRules.find((r) => r.category === 'Company')?.keywords).toEqual(['acme'])
    expect(next.categoryRules.find((r) => r.category === 'Subscriptions')?.keywords).toEqual([
      'shared-tool',
      'xyz',
    ])
    expect(exportBankImportRulesJson(next).$schema).toBe(BANK_IMPORT_RULES_SCHEMA)
  })
})

describe('CSV import/export and rule testing', () => {
  it('round-trips category,keyword CSV including quoted values and semicolons', () => {
    const csv = formatCategoryRulesCsv([
      { category: 'Eating out', keywords: ['bistro, central', 'wolt'] },
      { category: 'Company', keywords: ['acme "pro"'] },
    ])
    const parsed = parseCategoryRulesCsv(csv)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.value).toEqual([
      { category: 'Eating out', keywords: ['bistro, central', 'wolt'] },
      { category: 'Company', keywords: ['acme "pro"'] },
    ])

    const semi = parseCategoryRulesCsv('# comment\ncategory;keyword\nTax;porez\nTax;davanje\n')
    expect(semi.ok).toBe(true)
    if (semi.ok) {
      expect(semi.value).toEqual([{ category: 'Tax', keywords: ['porez', 'davanje'] }])
    }
  })

  it('tests candidate rules before vs after and summarizes improvements', () => {
    const before = resolveEffectiveRules(defaultBankImportRulesSpec('croatian'))
    const candidateSpec = {
      ...defaultBankImportRulesSpec('croatian'),
      categoryRules: [
        { category: 'Company', keywords: ['acme cloud'] },
        { category: 'My Media', keywords: ['netflix'] },
      ],
    }
    const after = resolveEffectiveRules(candidateSpec)
    const report = testBankImportRules(
      [
        { description: 'ACME CLOUD INVOICE 001' },
        { description: 'NETFLIX SUBSCRIPTION' },
        { description: 'UNMAPPED LOCAL CAFE 999' },
      ],
      before.categoryRules,
      after.categoryRules
    )
    expect(report.summary).toEqual({
      total: 3,
      matchedBefore: 1,
      matchedAfter: 2,
      changed: 2,
      newlyMatched: 1,
      recategorized: 1,
      unmatchedAfter: 1,
      excludedAfter: 0,
      subAccountMoves: 0,
    })
    expect(report.results[0]).toMatchObject({
      before: 'Other',
      after: 'Company',
      changed: true,
      matchedKeywordAfter: 'acme cloud',
    })
    expect(report.results[1]).toMatchObject({
      before: 'Subscriptions',
      after: 'My Media',
      changed: true,
    })
  })
})
