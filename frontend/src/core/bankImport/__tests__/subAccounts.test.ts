/**
 * The wording that marks a statement row as a move between a bank account and its own sub-account
 * (shared/bankImport/subAccounts.ts), and where a rule set adds to it
 * (shared/bankImport/rulesSpec.ts). Every name here is invented.
 */
import { describe, expect, it } from 'vitest'
import { getAdapter } from '../../../../../shared/bankImport/registry'
import {
  BANK_IMPORT_RULES_MESSAGES,
  checkBankImportRulesSpec,
  defaultBankImportRulesSpec,
  exportBankImportRulesJson,
  formatCategoryRulesCsv,
  importOptionsWithRules,
  keepUnsentPlannerRules,
  mergeBankImportRulesSpec,
  parseRulesCsv,
  plannerRulesOf,
  testBankImportRules,
} from '../../../../../shared/bankImport/rulesSpec'
import {
  BANKS_WITH_SUB_ACCOUNT_PHRASES,
  DEFAULT_SUB_ACCOUNT_PHRASES,
  readSubAccountPhrase,
  subAccountMatcher,
} from '../../../../../shared/bankImport/subAccounts'
import type { BankImportRulesSpec } from '../../../../../shared/bankImport/rulesSpec'
import type { BankId } from '../../../../../shared/bankImport/types'

const withParts = (parts: Partial<BankImportRulesSpec>): BankImportRulesSpec => ({
  ...defaultBankImportRulesSpec(),
  ...parts,
})

describe("each bank's own wording", () => {
  it('lives on its adapter, and only Revolut has some', () => {
    const banks: BankId[] = [
      'revolut',
      'erste',
      'pbz',
      'n26',
      'wise',
      'ing',
      'sparkasse',
      'dkb',
      'ynab',
    ]
    for (const bank of banks) {
      expect(getAdapter(bank)?.subAccountPhrases, bank).toBe(DEFAULT_SUB_ACCOUNT_PHRASES[bank])
    }
    expect(BANKS_WITH_SUB_ACCOUNT_PHRASES).toEqual(['revolut'])
    expect(DEFAULT_SUB_ACCOUNT_PHRASES.revolut).toEqual([
      'To <CCY>',
      'From <CCY>',
      'To pocket',
      'From pocket',
      'Pro to Personal',
      'Personal to Pro',
      'Transfer to Revolut Digital Assets',
      'Transfer from Revolut Digital Assets',
    ])
  })

  it('matches Revolut rows that move money between its own accounts', () => {
    const match = subAccountMatcher(DEFAULT_SUB_ACCOUNT_PHRASES.revolut)
    expect(match('To EUR Holiday')).toBe('To <CCY>')
    expect(match('From USD Savings')).toBe('From <CCY>')
    expect(match('To GBP')).toBe('To <CCY>')
    expect(match('to pocket')).toBe('To pocket')
    expect(match('  From   pocket  ')).toBe('From pocket')
    expect(match('Pro to Personal')).toBe('Pro to Personal')
    expect(match('Personal to Pro')).toBe('Personal to Pro')
    expect(match('Transfer from Revolut Digital Assets')).toBe(
      'Transfer from Revolut Digital Assets'
    )
  })

  it('leaves payments to people and shops alone', () => {
    const match = subAccountMatcher(DEFAULT_SUB_ACCOUNT_PHRASES.revolut)
    // No currency code; a word in capitals that is no currency; a code in lower case; a phrase
    // that is only the start of a longer word; a phrase in the middle of the text.
    for (const text of [
      'To Ana Primjer',
      'To XYZ Studio',
      'To eur friends',
      'To pockets of joy',
      'Card payment To pocket',
      'Prof to Personal',
      '',
    ]) {
      expect(match(text), text).toBeNull()
    }
    expect(match(null)).toBeNull()
    expect(match(42)).toBeNull()
  })

  it('reads a currency code followed by a word in capitals as a payee, not a pocket', () => {
    const match = subAccountMatcher(DEFAULT_SUB_ACCOUNT_PHRASES.revolut)
    // BOB, ALL and CAD are currencies too: what follows the code tells a payment from a move.
    for (const text of ['To BOB SMITH', 'To ALL STAR GYM', 'From CAD DESIGN LTD']) {
      expect(match(text), text).toBeNull()
    }
    // Revolut's own wording: the code ends the text, or a name not written in capitals follows.
    expect(match('To EUR Personal')).toBe('To <CCY>')
    expect(match('To EUR Holiday fund')).toBe('To <CCY>')
    expect(match('To USD')).toBe('To <CCY>')
    expect(match('From GBP')).toBe('From <CCY>')
    expect(match('To EUR 2027 trip')).toBe('To <CCY>')
  })

  it('leaves a pocket named in capitals to a phrase of the rule set', () => {
    expect(subAccountMatcher(DEFAULT_SUB_ACCOUNT_PHRASES.revolut)('To EUR SAVINGS')).toBeNull()
    // The rule set spells it out, so nothing after it is left to read.
    const rules = subAccountMatcher([
      'To EUR SAVINGS',
      'Round-up to <CCY> <name>',
      'Move <CCY> to <name>',
    ])
    expect(rules('To EUR SAVINGS')).toBe('To EUR SAVINGS')
    expect(rules('Round-up to EUR Holiday')).toBe('Round-up to <CCY> <name>')
    expect(rules('Round-up to EUR HOLIDAY')).toBeNull()
    // Where the phrase spells out the word after the code, that word decides, in any case.
    expect(rules('MOVE EUR TO HOLIDAY')).toBe('Move <CCY> to <name>')
  })
})

describe('a phrase a rule set gives', () => {
  it('is trimmed, with its spaces collapsed, and needs words of its own', () => {
    expect(readSubAccountPhrase('  Move   to <name>  ')).toBe('Move to <name>')
    expect(readSubAccountPhrase('Round-up to <CCY> <name>')).toBe('Round-up to <CCY> <name>')
    for (const bad of [
      '',
      '<name>',
      '<CCY> <name>',
      'To <account>',
      'To <name> <name> <name> now',
      'To > pocket',
      'x'.repeat(121),
      42,
      null,
    ]) {
      expect(readSubAccountPhrase(bad), String(bad)).toBeNull()
    }
  })

  it('matches a name of one or more words where <name> stands', () => {
    const match = subAccountMatcher(['Move to <name> now', 'Vault top-up'])
    expect(match('Move to Rainy Day Fund now')).toBe('Move to <name> now')
    expect(match('MOVE TO jar now and then')).toBe('Move to <name> now')
    expect(match('Move to now')).toBeNull()
    expect(match('Vault top-up 12')).toBe('Vault top-up')
    expect(match('Vault top-ups')).toBeNull()
  })

  it('is refused by its place in the list, and the list by its length', () => {
    const checked = checkBankImportRulesSpec({
      version: 1,
      subAccountPhrases: ['To jar', '<name>', 'Move to <wallet>'],
    })
    expect(checked.ok).toBe(false)
    if (checked.ok) return
    expect(checked.fields).toEqual({
      'subAccountPhrases.1': BANK_IMPORT_RULES_MESSAGES.subAccountPhrase,
      'subAccountPhrases.2': BANK_IMPORT_RULES_MESSAGES.subAccountPhrase,
    })
    const tooMany = checkBankImportRulesSpec({
      version: 1,
      subAccountPhrases: Array.from({ length: 101 }, (_, i) => `Move ${i} to jar`),
    })
    expect(tooMany.ok).toBe(false)
    if (!tooMany.ok) {
      expect(tooMany.fields).toEqual({
        subAccountPhrases: BANK_IMPORT_RULES_MESSAGES.subAccountPhrases,
      })
    }
    expect(checkBankImportRulesSpec({ version: 1, subAccountPhrases: 'To jar' }).ok).toBe(false)
  })

  it('is kept once whatever its case, exported, merged and kept across a rules-editor save', () => {
    const checked = checkBankImportRulesSpec({
      version: 1,
      subAccountPhrases: ['Move to <name>', 'move  to <NAME>', 'Vault top-up'],
    })
    expect(checked.ok).toBe(true)
    if (!checked.ok) return
    expect(checked.value.subAccountPhrases).toEqual(['Move to <name>', 'Vault top-up'])
    expect(plannerRulesOf(checked.value)).toEqual({
      subAccountPhrases: ['Move to <name>', 'Vault top-up'],
    })
    expect(exportBankImportRulesJson(checked.value)).toMatchObject({
      subAccountPhrases: ['Move to <name>', 'Vault top-up'],
    })

    const merged = mergeBankImportRulesSpec(
      checked.value,
      withParts({ subAccountPhrases: ['vault top-up', 'Jar sweep'] }),
      'merge'
    )
    expect(merged.next.subAccountPhrases).toEqual(['Move to <name>', 'Vault top-up', 'Jar sweep'])
    expect(merged.diff.subAccountPhrasesChanged).toBe(1)

    const replaced = mergeBankImportRulesSpec(
      checked.value,
      withParts({ subAccountPhrases: ['Jar sweep'] }),
      'replace'
    )
    expect(replaced.next.subAccountPhrases).toEqual(['Jar sweep'])
    expect(replaced.diff.subAccountPhrasesChanged).toBe(3)

    // A file with no phrases leaves them, with either strategy.
    for (const strategy of ['merge', 'replace'] as const) {
      expect(
        mergeBankImportRulesSpec(checked.value, defaultBankImportRulesSpec(), strategy).next
          .subAccountPhrases
      ).toEqual(['Move to <name>', 'Vault top-up'])
    }
    // The rules editor saves keyword rules only: the phrases stay.
    expect(
      keepUnsentPlannerRules(checked.value, defaultBankImportRulesSpec()).subAccountPhrases
    ).toEqual(['Move to <name>', 'Vault top-up'])
    expect(importOptionsWithRules(checked.value, {}).subAccountPhrases).toEqual([
      'Move to <name>',
      'Vault top-up',
    ])
  })
})

describe('the role excluded in a rule set', () => {
  it('is read, merged and passed to the import like the other roles', () => {
    const checked = checkBankImportRulesSpec({
      version: 1,
      nameRoles: { 'Business costs': 'Excluded', Brokerage: 'account' },
    })
    expect(checked.ok).toBe(true)
    if (!checked.ok) return
    expect(checked.value.nameRoles).toEqual({ 'Business costs': 'excluded', Brokerage: 'account' })
    expect(importOptionsWithRules(checked.value, {}).ruleRoles).toEqual({
      'Business costs': 'excluded',
      Brokerage: 'account',
    })
    const merged = mergeBankImportRulesSpec(
      checked.value,
      withParts({ nameRoles: { 'business costs': 'expense' } }),
      'merge'
    )
    expect(merged.next.nameRoles).toEqual({ 'business costs': 'expense', Brokerage: 'account' })
    expect(merged.diff.nameRolesChanged).toBe(1)
  })

  it('travels in the rules CSV, in a third column', () => {
    const parsed = parseRulesCsv(
      'category,keyword,role\nBusiness costs,cowork,excluded\nBusiness costs,,excluded\nTax,porez,\nHoliday,,account\n'
    )
    expect(parsed).toEqual({
      ok: true,
      value: {
        categoryRules: [
          { category: 'Business costs', keywords: ['cowork'] },
          { category: 'Tax', keywords: ['porez'] },
        ],
        nameRoles: { 'Business costs': 'excluded', Holiday: 'account' },
      },
    })
    // A file with two columns sends no roles, so the stored ones stay.
    expect(parseRulesCsv('category,keyword\nTax,porez\n')).toEqual({
      ok: true,
      value: { categoryRules: [{ category: 'Tax', keywords: ['porez'] }], nameRoles: null },
    })
    // A role-only file is a file.
    expect(parseRulesCsv('Business costs,,excluded')).toEqual({
      ok: true,
      value: { categoryRules: [], nameRoles: { 'Business costs': 'excluded' } },
    })
    expect(parseRulesCsv('Business costs,cowork,spending')).toEqual({
      ok: false,
      fields: { 'csv.1.role': BANK_IMPORT_RULES_MESSAGES.csvRole },
    })

    const csv = formatCategoryRulesCsv([{ category: 'Business costs', keywords: ['cowork'] }], {
      'Business costs': 'excluded',
      Holiday: 'account',
    })
    expect(csv).toBe('category,keyword,role\nBusiness costs,cowork,excluded\nHoliday,,account\n')
    const back = parseRulesCsv(csv)
    expect(back.ok && back.value.nameRoles).toEqual({
      'Business costs': 'excluded',
      Holiday: 'account',
    })
    // With no roles, the file is the two columns it always was.
    expect(formatCategoryRulesCsv([{ category: 'Tax', keywords: ['porez'] }])).toBe(
      'category,keyword\nTax,porez\n'
    )
  })
})

describe('testing rules against descriptions', () => {
  it('says which rows land in an excluded category and which read as sub-account moves', () => {
    const rules = [{ category: 'Business costs', keywords: ['cowork'] }]
    const report = testBankImportRules(
      [{ description: 'COWORK SPACE 10/2026' }, { description: 'To EUR Holiday' }],
      [],
      rules,
      undefined,
      {
        nameRoles: { 'business costs': 'excluded' },
        subAccountPhrases: DEFAULT_SUB_ACCOUNT_PHRASES.revolut,
      }
    )
    expect(report.results.map((r) => [r.after, r.excludedAfter, r.subAccountPhrase])).toEqual([
      ['Business costs', true, null],
      ['Other', false, 'To <CCY>'],
    ])
    expect(report.summary).toMatchObject({ excludedAfter: 1, subAccountMoves: 1 })
  })
})
