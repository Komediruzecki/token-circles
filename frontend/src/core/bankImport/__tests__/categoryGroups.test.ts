import { beforeEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_CATEGORY_RULES,
  DEFAULT_CATEGORY_RULES_WORLDWIDE,
  DEFAULT_RULE_GROUP_ID,
  matchCategory,
  RULE_GROUPS,
  rulesForGroup,
} from '../../../../../shared/bankImport/categoryRules'
import { loadCategoryRules, loadRuleGroup, saveCategoryRules, saveRuleGroup } from '../rulesStore'

describe('category rule groups', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('maps each group id to its rule set', () => {
    // Reference equality: the group holds the actual default array, not a copy.
    expect(rulesForGroup('croatian')).toBe(DEFAULT_CATEGORY_RULES)
    expect(rulesForGroup('worldwide')).toBe(DEFAULT_CATEGORY_RULES_WORLDWIDE)
  })

  it('falls back to the Croatian default for unknown / empty ids', () => {
    expect(rulesForGroup(null)).toBe(DEFAULT_CATEGORY_RULES)
    expect(rulesForGroup(undefined)).toBe(DEFAULT_CATEGORY_RULES)
    expect(rulesForGroup('bogus')).toBe(DEFAULT_CATEGORY_RULES)
  })

  it('exposes exactly the Croatian + Worldwide groups, Croatian as default', () => {
    expect(RULE_GROUPS.map((g) => g.id)).toEqual(['croatian', 'worldwide'])
    expect(DEFAULT_RULE_GROUP_ID).toBe('croatian')
  })

  it('loadRuleGroup defaults to croatian and round-trips saveRuleGroup', () => {
    expect(loadRuleGroup()).toBe('croatian')
    saveRuleGroup('worldwide')
    expect(loadRuleGroup()).toBe('worldwide')
  })

  // The invariant that protects EXISTING users: with no saved override and the
  // default group, the effective rules must still be the original Croatian seed —
  // no silent recategorization when the group feature shipped.
  it('existing users (no override, default group) keep the Croatian rules', () => {
    expect(loadCategoryRules()).toBe(DEFAULT_CATEGORY_RULES)
  })

  it('selecting Worldwide (no override) yields the worldwide seed', () => {
    saveRuleGroup('worldwide')
    expect(loadCategoryRules()).toBe(DEFAULT_CATEGORY_RULES_WORLDWIDE)
  })

  it('a saved override wins over the selected group', () => {
    const custom = [{ category: 'Custom', keywords: ['acme'] }]
    saveRuleGroup('worldwide')
    saveCategoryRules(custom)
    expect(loadCategoryRules()).toEqual(custom)
  })
})

describe('worldwide category matching', () => {
  it('honors longest-keyword-wins across categories', () => {
    const w = DEFAULT_CATEGORY_RULES_WORLDWIDE
    expect(matchCategory('AMAZON PRIME MEMBERSHIP', w)).toBe('Subscriptions')
    expect(matchCategory('amazon marketplace', w)).toBe('Shopping')
    expect(matchCategory('UBER EATS', w)).toBe('Eating out')
    expect(matchCategory('uber trip 123', w)).toBe('Transportation')
  })

  // Regression guard: a bare "rent" keyword substring-matched "current" — a very
  // common bank word ("Current Account") — mis-tagging it Housing. Keep it gone.
  it('does not mis-tag "current" as Housing, but still catches rent', () => {
    const w = DEFAULT_CATEGORY_RULES_WORLDWIDE
    expect(matchCategory('CURRENT ACCOUNT TRANSFER', w)).not.toBe('Housing')
    expect(matchCategory('monthly rent payment', w)).toBe('Housing')
  })

  it('catches expanded global subscriptions, shopping, and delivery merchants', () => {
    const w = DEFAULT_CATEGORY_RULES_WORLDWIDE
    expect(matchCategory('Claude', w)).toBe('Subscriptions')
    expect(matchCategory('ELEVENLABS.IO', w)).toBe('Subscriptions')
    expect(matchCategory('Midjourney', w)).toBe('Subscriptions')
    expect(matchCategory('Google Play *TEST', w)).toBe('Subscriptions')
    expect(matchCategory('Google Cloud TEST', w)).toBe('Subscriptions')
    expect(matchCategory('APPLE.COM/BILL TEST', w)).toBe('Subscriptions')
    expect(matchCategory('Apple Music TEST', w)).toBe('Subscriptions')
    expect(matchCategory('HBO Max TEST', w)).toBe('Subscriptions')
    expect(matchCategory('AMZN Mktp DE*0000', w)).toBe('Shopping')
    expect(matchCategory('POS HM HennesMauritz TEST', w)).toBe('Shopping')
    expect(matchCategory('Wolt order 0000', w)).toBe('Eating out')
    expect(matchCategory('Bolt Food order', w)).toBe('Eating out')
    expect(matchCategory('POS UBEREATS 0000', w)).toBe('Eating out')
    expect(matchCategory('POS BOLTFOOD 0000', w)).toBe('Eating out')
  })

  it('does not false-match Apple Pay merchants or words containing "hbo"', () => {
    const w = DEFAULT_CATEGORY_RULES_WORLDWIDE
    expect(matchCategory('Apple Pay IKEA TEST', w)).toBe('Shopping')
    expect(matchCategory('Apple Pay Bolt TEST', w)).toBe('Transportation')
    expect(matchCategory('Apple Pay Wolt TEST', w)).toBe('Eating out')
    expect(matchCategory('Apple Pay Local Shop TEST', w)).toBeNull()
    expect(matchCategory('Neighborhood Market TEST', w)).toBeNull()
    expect(matchCategory('Dashboard Tools TEST', w)).toBeNull()
  })
})

describe('croatian category matching', () => {
  const hr = DEFAULT_CATEGORY_RULES

  it('matches Croatian retail, pharmacy, transit, utilities, entertainment, and travel descriptors', () => {
    expect(matchCategory('MUELLER TEST STORE 0000', hr)).toBe('Groceries')
    expect(matchCategory('PAN-PEK TEST 0000', hr)).toBe('Groceries')
    expect(matchCategory('Pekara Test d.o.o.', hr)).toBe('Groceries')
    expect(matchCategory('Claude', hr)).toBe('Subscriptions')
    expect(matchCategory('ELEVENLABS.IO', hr)).toBe('Subscriptions')
    expect(matchCategory('Midjourney', hr)).toBe('Subscriptions')
    expect(matchCategory('Google Play *TEST', hr)).toBe('Subscriptions')
    expect(matchCategory('Google Cloud TEST', hr)).toBe('Subscriptions')
    expect(matchCategory('APPLE.COM/BILL TEST', hr)).toBe('Subscriptions')
    expect(matchCategory('Apple Music TEST', hr)).toBe('Subscriptions')
    expect(matchCategory('HBO Max TEST', hr)).toBe('Subscriptions')
    expect(matchCategory('KN I NUV ZA 10/2026', hr)).toBe('Utilities')
    expect(matchCategory('Komunalna naknada 10/2026', hr)).toBe('Utilities')
    expect(matchCategory('Mjesečna pristojba za 11/2026', hr)).toBe('Utilities')
    expect(matchCategory('Gradska plinara TEST - Opskrba', hr)).toBe('Utilities')
    expect(matchCategory('Neto placa 07/2026', hr)).toBe('Salary')
    expect(matchCategory('HŽ Putnički prijevoz', hr)).toBe('Transportation')
    expect(matchCategory('GARAGE TEST 0000', hr)).toBe('Transportation')
    expect(matchCategory('POS HM HennesMauritz TEST', hr)).toBe('Shopping')
    expect(matchCategory('POS Stradivarius.com TEST', hr)).toBe('Shopping')
    expect(matchCategory('AMZN Mktp DE*0000', hr)).toBe('Shopping')
    expect(matchCategory('Sancta Domenica TEST', hr)).toBe('Shopping')
    expect(matchCategory('Links.hr TEST', hr)).toBe('Shopping')
    expect(matchCategory('POS Glovo TEST', hr)).toBe('Eating out')
    expect(matchCategory('Wolt TEST', hr)).toBe('Eating out')
    expect(matchCategory('HZZO TEST', hr)).toBe('Healthcare')
    expect(matchCategory('Farmacia TEST 0000', hr)).toBe('Healthcare')
    expect(matchCategory('Premija dopunskog zdravstvenog osig', hr)).toBe('Healthcare')
    expect(matchCategory('Premija dopunskog zdravstvenog osiguranja', hr)).toBe('Healthcare')
    expect(matchCategory('Dopunsko zdravstveno osiguranje', hr)).toBe('Healthcare')
    expect(matchCategory('HZZO dopunsko 11/2026', hr)).toBe('Healthcare')
    expect(matchCategory('premija za DZO dospijece', hr)).toBe('Healthcare')
    expect(matchCategory('Steam TEST', hr)).toBe('Entertainment')
    expect(matchCategory('PlayStation TEST', hr)).toBe('Entertainment')
    expect(matchCategory('CineStar TEST', hr)).toBe('Entertainment')
    expect(matchCategory('www.entrio.hr', hr)).toBe('Entertainment')
    expect(matchCategory('www.mojekarte.hr', hr)).toBe('Entertainment')
    expect(matchCategory('Ryanair TEST', hr)).toBe('Travel')
    expect(matchCategory('ČLANARINA ZA ON-LINE BANKARSTVO [PBZ DIGITALNO BANKARSTVO]', hr)).toBe(
      'Bank Fees'
    )
    expect(matchCategory('Naplata za plaćanje naloga TEST', hr)).toBe('Bank Fees')
  })

  it('beats shorter substrings via longest-keyword-wins on sick-leave pay and delivery apps', () => {
    // "naknada za bolovanje" (20) must beat "naknad" (6, Bank Fees).
    expect(matchCategory('Naknada za bolovanje', hr)).toBe('Salary')
    // "uber eats" / "ubereats" / "bolt food" / "boltfood" must beat "uber" / "bolt" (Transportation).
    expect(matchCategory('Uber Eats TEST', hr)).toBe('Eating out')
    expect(matchCategory('POS UBEREATS 0000', hr)).toBe('Eating out')
    expect(matchCategory('Bolt Food TEST', hr)).toBe('Eating out')
    expect(matchCategory('POS BOLTFOOD 0000', hr)).toBe('Eating out')
    expect(matchCategory('Uber trip', hr)).toBe('Transportation')
    expect(matchCategory('Bolt ride', hr)).toBe('Transportation')
  })

  it('does not false-match Apple Pay merchants, gym fees, plinara, or words containing "hbo"', () => {
    expect(matchCategory('Apple Pay IKEA TEST', hr)).toBe('Shopping')
    expect(matchCategory('Apple Pay Bolt TEST', hr)).toBe('Transportation')
    expect(matchCategory('Apple Pay Wolt TEST', hr)).toBe('Eating out')
    expect(matchCategory('Apple Pay Glovo TEST', hr)).toBe('Eating out')
    expect(matchCategory('Apple Pay Local Shop TEST', hr)).toBeNull()
    expect(matchCategory('Članarina teretana', hr)).toBeNull()
    expect(matchCategory('Gradska plinara TEST', hr)).toBe('Utilities')
    expect(matchCategory('Auto osiguranje TEST', hr)).toBe('Utilities')
    expect(matchCategory('Neighborhood Market TEST', hr)).toBeNull()
    expect(matchCategory('Dashboard Tools TEST', hr)).toBeNull()
  })
})
