/**
 * What the API answers beside a form, where a sentence takes a value or a count: word for word, as the
 * Worker and local-first said it while each wrote its own. The rest are plain texts, which
 * scripts/i18n-english-diff.mjs compares. Invented names.
 */
import { describe, expect, it } from 'vitest'
import { CROSS_PROFILE_TRANSFER } from '../../../../shared/crossProfileTransfer.messages'
import { ENTRY_ANSWERS } from '../../../../shared/entryAnswers.messages'
import { HOUSEHOLD_ANSWERS } from '../../../../shared/householdAnswers.messages'
import { SENDING } from '../../../../shared/once.messages'
import { PLAN_ANSWERS } from '../../../../shared/planAnswers.messages'
import { PROFILE_ANSWERS } from '../../../../shared/profileAnswers.messages'
import { RECEIPT_ANSWERS } from '../../../../shared/receiptFiles.messages'

describe('an answer with a value in it', () => {
  it('about an entry', () => {
    expect(ENTRY_ANSWERS.accountsUse({ currency: 'EUR' })).toBe(
      'Account balances use EUR. Change the base currency in Settings before adding financial data.'
    )
    expect(ENTRY_ANSWERS.noRate({ currency: 'XTS' })).toBe('Rate not found for XTS')
  })

  it('about a transfer between two profiles', () => {
    expect(CROSS_PROFILE_TRANSFER.currencies({ from: 'EUR', to: 'USD' })).toBe(
      'Source account (EUR) and destination account (USD) must use the same currency'
    )
    expect(CROSS_PROFILE_TRANSFER.currency({ currency: 'USD', account: 'EUR' })).toBe(
      'Transfer currency (USD) must match the account currency (EUR)'
    )
  })

  it('about a receipt', () => {
    expect(RECEIPT_ANSWERS.type({ type: 'image/heic' })).toBe('Unsupported file type: image/heic')
    expect(RECEIPT_ANSWERS.size({ n: 10 })).toBe('File too large (max 10MB)')
    expect(RECEIPT_ANSWERS.most({ n: 25 })).toBe('Receipt limit reached (25 per profile)')
  })

  it('about a household', () => {
    expect(HOUSEHOLD_ANSWERS.sameName({ name: 'Elm House' })).toBe(
      'You already belong to a household named "Elm House"'
    )
    expect(HOUSEHOLD_ANSWERS.sameNameJoin({ name: 'Elm House' })).toBe(
      'You already belong to a household named "Elm House", so you cannot join another one with that name.'
    )
  })
})

describe('an answer that counts', () => {
  it('says what a plan holds', () => {
    expect([1, 2].map((n) => PROFILE_ANSWERS.planFull(n))).toEqual([
      'Your plan allows up to 1 profile. Upgrade for more.',
      'Your plan allows up to 2 profiles. Upgrade for more.',
    ])
    expect([1, 5].map((n) => PROFILE_ANSWERS.planHolds(n))).toEqual([
      'Your plan allows up to 1 profile',
      'Your plan allows up to 5 profiles',
    ])
    expect([0, 1, 5].map((n) => PLAN_ANSWERS.tokenLimit(n))).toEqual([
      'Your plan allows 0 API tokens. Revoke one, or upgrade for more.',
      'Your plan allows 1 API token. Revoke one, or upgrade for more.',
      'Your plan allows 5 API tokens. Revoke one, or upgrade for more.',
    ])
  })

  it('says when to try again', () => {
    expect([1, 2, 90].map((n) => SENDING.tooManySeconds(n))).toEqual([
      'Too many attempts. Please try again in 1 second.',
      'Too many attempts. Please try again in 2 seconds.',
      'Too many attempts. Please try again in 90 seconds.',
    ])
    expect(SENDING.tooManyMinutes(15)).toBe(
      'Too many attempts. Please try again in about 15 minutes.'
    )
  })
})
