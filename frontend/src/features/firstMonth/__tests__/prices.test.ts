/** The offer's prices and limits are the ones the Worker sells, which the Plans page shows. */
import { expect, it } from 'vitest'
import { PLANS } from '../../../../../worker/src/plans'
import { BASIC } from '../prices'

it('the offer has the price, the dated price and the limits of Basic', () => {
  const { basic } = PLANS
  expect(BASIC).toEqual({
    monthly: basic.monthlyPriceUsd,
    annual: basic.annualPriceUsd,
    reference: basic.reference,
    reminders: basic.limits.remindersPerMonth,
    receipts: basic.limits.receiptsPerProfile,
    connections: basic.limits.apiTokens,
  })
})
