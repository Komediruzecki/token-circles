/**
 * The "will miss its date" card counts a goal's months from the month it began on the person's
 * calendar (advice.ts goalPace). created_at is an instant: its first seven characters are UTC's
 * month, which around midnight on the 1st is a month early east of UTC and a month late west of
 * it, and the pace so far came out halved or doubled. Invented goal and amounts.
 *
 * The fixtures' today is 2026-09-07. 600 saved, 1,200 to go by December: 400 a month needed. Begun
 * in August, that is 600 a month so far and on pace; begun in July, 300 a month and behind.
 */
import { describe, expect, it } from 'vitest'
import { buildAdvice } from '../advice'
import { adviceInput } from './fixtures'
import type { AdviceInput } from '../advice'

function paceCardsIn(zone: string, createdAt: string): string[] {
  const host = process.env.TZ
  process.env.TZ = zone
  try {
    const goal = {
      name: 'Example kayak',
      target_amount: 1800,
      current_amount: 600,
      deadline: '2026-12-31',
      created_at: createdAt,
    }
    return buildAdvice(adviceInput({ goals: [goal] }) as unknown as AdviceInput)
      .filter((card) => card.kind === 'goal-pace')
      .map((card) => card.title)
  } finally {
    if (host === undefined) delete process.env.TZ
    else process.env.TZ = host
  }
}

describe('goal pace, from the month the goal began for you', () => {
  it('begun at 00:30 on 1 August on Kiritimati (10:30 UTC on 31 July), it is on pace', () => {
    expect(paceCardsIn('Pacific/Kiritimati', '2026-07-31T10:30:00Z')).toEqual([])
  })

  it('begun at 00:30 on 1 August in Zagreb, as D1 stamps it, it is on pace', () => {
    expect(paceCardsIn('Europe/Zagreb', '2026-07-31 22:30:00')).toEqual([])
  })

  it('begun at 23:30 on 31 July in Pago Pago (10:30 UTC on 1 August), it is behind', () => {
    expect(paceCardsIn('Pacific/Pago_Pago', '2026-08-01T10:30:00Z')).toEqual([
      'Example kayak will miss its date',
    ])
  })
})
