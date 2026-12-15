/**
 * The parts a rule set gives a sheet import (nameRoles, accountTypes, handling): read, refused,
 * exported, merged and kept the same way on the Worker and in local-first. Names are invented.
 */
import { describe, expect, it } from 'vitest'
import {
  checkBankImportRulesSpec,
  defaultBankImportRulesSpec,
  exportBankImportRulesJson,
  importOptionsWithRules,
  keepUnsentPlannerRules,
  MAX_NAME_ROLES,
  mergeBankImportRulesSpec,
  plannerRulesOf,
} from '../../../../../shared/bankImport/rulesSpec'
import type { BankImportRulesSpec } from '../../../../../shared/bankImport/rulesSpec'

const withParts = (parts: Partial<BankImportRulesSpec>): BankImportRulesSpec => ({
  ...defaultBankImportRulesSpec(),
  ...parts,
})

describe('checkBankImportRulesSpec with the sheet parts', () => {
  it('loads a rule file from before the parts exactly as before', () => {
    const checked = checkBankImportRulesSpec({ version: 1, mode: 'extend', baseGroup: 'worldwide' })
    expect(checked.ok).toBe(true)
    if (!checked.ok) return
    expect(checked.value).not.toHaveProperty('nameRoles')
    expect(checked.value).not.toHaveProperty('accountTypes')
    expect(checked.value).not.toHaveProperty('handling')
  })

  it('reads names, account types and handling, without case and keeping the first spelling', () => {
    const checked = checkBankImportRulesSpec({
      version: 1,
      nameRoles: {
        ' Brokerage ': 'Account',
        Refunds: 'income',
        'Side Job': ' INCOME ',
        brokerage: 'expense',
      },
      accountTypes: { Brokerage: 'investment', Wallet: 'Cash', 'Joint Card': 'giro' },
      handling: { mirroredMoves: 'keep-one', accountInCategory: 'Transfer' },
    })
    expect(checked.ok).toBe(true)
    if (!checked.ok) return
    expect(checked.value.nameRoles).toEqual({
      Brokerage: 'account',
      Refunds: 'income',
      'Side Job': 'income',
    })
    // 'investment' is the name v4 replaced with 'ib', as every account writer reads it.
    expect(checked.value.accountTypes).toEqual({
      Brokerage: 'ib',
      Wallet: 'cash',
      'Joint Card': 'giro',
    })
    expect(checked.value.handling).toEqual({
      mirroredMoves: 'keep-one',
      accountInCategory: 'transfer',
    })
  })

  it('keeps an empty part that was sent, so a writer can tell it from one that was not', () => {
    const checked = checkBankImportRulesSpec({ nameRoles: {}, handling: {} })
    expect(checked.ok).toBe(true)
    if (!checked.ok) return
    expect(checked.value.nameRoles).toEqual({})
    expect(checked.value.handling).toEqual({})
    expect(checked.value).not.toHaveProperty('accountTypes')
  })

  it('refuses each part by the name or setting that is wrong', () => {
    const checked = checkBankImportRulesSpec({
      nameRoles: { Brokerage: 'transfer', Refunds: 'income' },
      accountTypes: { Wallet: 'pension', Brokerage: '' },
      handling: { mirroredMoves: 'keep-all', constructor: 'x', guessHarder: 'yes' },
    })
    expect(checked.ok).toBe(false)
    if (checked.ok) return
    expect(Object.keys(checked.fields).sort()).toEqual([
      'accountTypes.Brokerage',
      'accountTypes.Wallet',
      'handling.constructor',
      'handling.guessHarder',
      'handling.mirroredMoves',
      'nameRoles.Brokerage',
    ])
    expect(checked.fields['nameRoles.Brokerage']).toBe(
      'Set each name in nameRoles to "account", "income", "expense", "excluded" or "loan".'
    )
    expect(checked.fields['handling.mirroredMoves']).toBe(
      'Choose "link" or "keep-both" for handling.mirroredMoves.'
    )
  })

  it('refuses a part that is not an object, or names too many', () => {
    const tooMany = Object.fromEntries(
      Array.from({ length: MAX_NAME_ROLES + 1 }, (_, i) => [`Name ${i}`, 'expense'])
    )
    const checked = checkBankImportRulesSpec({
      nameRoles: tooMany,
      accountTypes: ['Wallet'],
      handling: 'keep-one',
    })
    expect(checked.ok).toBe(false)
    if (checked.ok) return
    expect(Object.keys(checked.fields).sort()).toEqual(['accountTypes', 'handling', 'nameRoles'])
  })
})

describe('exportBankImportRulesJson with the sheet parts', () => {
  it('writes the parts that hold something, and the file reads back the same', () => {
    const spec = withParts({
      nameRoles: { Brokerage: 'account', Refunds: 'income' },
      accountTypes: {},
      handling: { mirroredMoves: 'keep-one' },
    })
    const exported = exportBankImportRulesJson(spec)
    expect(exported.nameRoles).toEqual({ Brokerage: 'account', Refunds: 'income' })
    expect(exported.handling).toEqual({ mirroredMoves: 'keep-one' })
    expect(exported).not.toHaveProperty('accountTypes')
    const back = checkBankImportRulesSpec(JSON.parse(JSON.stringify(exported)))
    expect(back.ok).toBe(true)
    if (!back.ok) return
    expect(plannerRulesOf(back.value)).toEqual(plannerRulesOf(spec))
  })
})

describe('mergeBankImportRulesSpec with the sheet parts', () => {
  const current = withParts({
    nameRoles: { Brokerage: 'account', Gifts: 'expense' },
    accountTypes: { Brokerage: 'ib' },
    handling: { swappedColumns: 'as-written' },
  })

  it('merges by name without case: the file wins for the names it gives, the rest stay', () => {
    const incoming = withParts({
      nameRoles: { gifts: 'income', 'Side Job': 'income' },
      accountTypes: { Wallet: 'cash' },
      handling: { mirroredMoves: 'keep-one' },
    })
    const { next, diff } = mergeBankImportRulesSpec(current, incoming, 'merge')
    expect(next.nameRoles).toEqual({ Brokerage: 'account', gifts: 'income', 'Side Job': 'income' })
    expect(next.accountTypes).toEqual({ Brokerage: 'ib', Wallet: 'cash' })
    expect(next.handling).toEqual({ swappedColumns: 'as-written', mirroredMoves: 'keep-one' })
    expect(diff.nameRolesChanged).toBe(2)
    expect(diff.accountTypesChanged).toBe(1)
    expect(diff.handlingChanged).toEqual(['mirroredMoves'])
  })

  it('keeps the stored parts when the file has none, with either strategy', () => {
    const oldFile = defaultBankImportRulesSpec()
    for (const strategy of ['merge', 'replace'] as const) {
      const { next, diff } = mergeBankImportRulesSpec(current, oldFile, strategy)
      expect(plannerRulesOf(next)).toEqual(plannerRulesOf(current))
      expect(diff.nameRolesChanged).toBe(0)
      expect(diff.handlingChanged).toEqual([])
    }
  })

  it('replaces the parts a replacing file sends, and an empty part clears what was stored', () => {
    const incoming = withParts({ nameRoles: { Wallet: 'account' }, handling: {} })
    const { next, diff } = mergeBankImportRulesSpec(current, incoming, 'replace')
    expect(next.nameRoles).toEqual({ Wallet: 'account' })
    expect(next).not.toHaveProperty('handling')
    expect(next.accountTypes).toEqual({ Brokerage: 'ib' })
    expect(diff.nameRolesChanged).toBe(3)
    expect(diff.handlingChanged).toEqual(['swappedColumns'])
  })
})

describe('keepUnsentPlannerRules', () => {
  it('keeps each stored part a save does not send, and takes the ones it does', () => {
    const stored = withParts({
      nameRoles: { Brokerage: 'account' },
      handling: { mirroredMoves: 'keep-one' },
    })
    // The rules editor saves keyword rules only: the names and handling it does not show stay.
    const editorSave = withParts({ categoryRules: [{ category: 'Pets', keywords: ['vet'] }] })
    const kept = keepUnsentPlannerRules(stored, editorSave)
    expect(kept.categoryRules).toEqual([{ category: 'Pets', keywords: ['vet'] }])
    expect(plannerRulesOf(kept)).toEqual(plannerRulesOf(stored))

    const cleared = keepUnsentPlannerRules(stored, withParts({ nameRoles: {} }))
    expect(plannerRulesOf(cleared)).toEqual({ handling: { mirroredMoves: 'keep-one' } })
  })
})

describe('importOptionsWithRules', () => {
  const rules = withParts({
    accountTypes: { Brokerage: 'ib', Wallet: 'cash' },
    handling: { mirroredMoves: 'keep-one', swappedColumns: 'as-written' },
  })

  it('fills the account types and handling a request leaves out from the rule set', () => {
    const options = importOptionsWithRules(rules, {
      accountTypes: { brokerage: 'savings' },
      handling: { swappedColumns: 'reread', guessHarder: 'yes' },
    })
    // The request's spelling and type win for its names; the rule set adds the others.
    expect(options.accountTypes).toEqual({ brokerage: 'savings', Wallet: 'cash' })
    expect(options.handling).toEqual({ mirroredMoves: 'keep-one', swappedColumns: 'reread' })
  })

  it("passes the rule set's name roles on, for the planner to tell a named account from a guess", () => {
    const named = withParts({ nameRoles: { Brokerage: 'account', Refunds: 'income' } })
    expect(importOptionsWithRules(named, {}).ruleRoles).toEqual({
      Brokerage: 'account',
      Refunds: 'income',
    })
  })

  it('takes the rule set alone when the request sends nothing, and nothing from an empty one', () => {
    expect(importOptionsWithRules(rules, {})).toEqual({
      accountTypes: { Brokerage: 'ib', Wallet: 'cash' },
      handling: { mirroredMoves: 'keep-one', swappedColumns: 'as-written' },
      ruleRoles: {},
      subAccountPhrases: [],
    })
    expect(
      importOptionsWithRules(defaultBankImportRulesSpec(), { accountTypes: 'nonsense' })
    ).toEqual({ accountTypes: {}, handling: {}, ruleRoles: {}, subAccountPhrases: [] })
  })
})
