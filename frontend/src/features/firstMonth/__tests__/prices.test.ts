/** The offer's prices and limits are the Plans page's, also where the server can't be asked. */
import { describe, expect, it } from 'vitest'
import { PLANS as SOLD } from '../../../../../worker/src/plans'
import { BASIC, basicOf } from '../prices'

describe('the price of Basic', () => {
  it('stands in with what the Worker sells', () => {
    expect(basicOf({ plans: Object.values(SOLD) })).toEqual(BASIC)
  })

  it('leaves the dated price out for a visitor the server does not show it to', () => {
    const answer = {
      plans: [
        {
          id: 'basic',
          monthlyPriceUsd: 4,
          annualPriceUsd: 40,
          reference: null,
          limits: { receiptsPerProfile: 5, remindersPerMonth: null, apiTokens: 1 },
        },
      ],
    }
    expect(basicOf(answer)).toEqual({
      monthly: 4,
      annual: 40,
      reference: null,
      reminders: BASIC.reminders,
      receipts: 5,
      connections: 1,
    })
  })

  it('says so when the answer has no Basic', () => {
    expect(basicOf({})).toBeNull()
    expect(basicOf({ plans: [] })).toBeNull()
  })
})
