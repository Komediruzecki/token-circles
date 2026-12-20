/**
 * A category-linked goal with no tracking start counts from the day it was made, on the person's
 * calendar (handlers/goals.ts recalcGoalsByCategory, as the Worker's recalc-goals.ts does).
 * created_at is a UTC instant: a goal made at 00:30 in Zagreb has the day before in its first ten
 * characters, and counted the evening's spending before it existed. The day is stamped on the goal
 * (tracking_start_date), so a later recalc in another zone counts from the same day. Invented
 * amounts only.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { recalcGoalsByCategory } from '../handlers/goals'
import { getDB } from '../idb.js'

const hostZone = process.env.TZ
process.env.TZ = 'Europe/Zagreb'
afterAll(() => {
  if (hostZone === undefined) delete process.env.TZ
  else process.env.TZ = hostZone
})

const FOOD = 7
const GOAL = 31

async function expense(id: number, date: string, amount: number): Promise<void> {
  const db = await getDB()
  await db.add('transactions', {
    id,
    profile_id: 1,
    description: 'Example market',
    amount,
    amount_local: amount,
    currency: 'EUR',
    exchange_rate: 1,
    type: 'expense',
    date,
    category_id: FOOD,
    created_at: '2026-10-01T00:00:00.000Z',
    updated_at: '2026-10-01T00:00:00.000Z',
  })
}

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('currentProfileId', '1')
  const db = await getDB()
  for (const store of ['profiles', 'transactions', 'categories', 'goals']) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Test', created_at: '2026-01-01' })
  await db.add('categories', { id: FOOD, profile_id: 1, name: 'Food', type: 'expense' })
})

describe('a goal with no tracking start', () => {
  it('counts from the day it was made in Zagreb, not from UTC’s date', async () => {
    expect(new Date('2026-10-08T00:00:00').getTimezoneOffset(), 'the Zagreb pin').toBe(-120)
    const db = await getDB()
    await db.add('goals', {
      id: GOAL,
      profile_id: 1,
      name: 'Example holiday',
      target_amount: 500,
      current_amount: 0,
      category_id: FOOD,
      tracking_start_date: null,
      // 22:30 UTC on the 7th: 00:30 on the 8th in Zagreb.
      created_at: '2026-10-07T22:30:00.000Z',
    })
    await expense(1, '2026-10-07', 50)
    await expense(2, '2026-10-08', 20)

    await recalcGoalsByCategory(FOOD, [1])

    const goal = (await db.get('goals', GOAL)) as { current_amount: number }
    expect(goal.current_amount).toBe(20)
  })

  it('is stamped with that day, so a recalc after a move to another zone counts the same', async () => {
    const db = await getDB()
    await db.add('goals', {
      id: GOAL,
      profile_id: 1,
      name: 'Example holiday',
      target_amount: 500,
      current_amount: 0,
      category_id: FOOD,
      tracking_start_date: null,
      created_at: '2026-10-07T22:30:00.000Z',
    })
    await expense(1, '2026-10-07', 50)
    await expense(2, '2026-10-08', 20)

    await recalcGoalsByCategory(FOOD, [1])
    const stamped = (await db.get('goals', GOAL)) as { tracking_start_date: string | null }
    expect(stamped.tracking_start_date).toBe('2026-10-08')

    // In Pago Pago the goal's created_at falls on the 7th, but the stamp is the day it began.
    process.env.TZ = 'Pacific/Pago_Pago'
    try {
      await recalcGoalsByCategory(FOOD, [1])
    } finally {
      process.env.TZ = 'Europe/Zagreb'
    }
    const goal = (await db.get('goals', GOAL)) as { current_amount: number }
    expect(goal.current_amount).toBe(20)
  })
})
