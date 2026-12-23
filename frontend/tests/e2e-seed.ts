/**
 * The dataset every spec starts from.
 *
 * It used to be a `reseed-demo` call against the Express server, so what the tests were actually
 * looking at lived in a server's seed routine that nothing shipped, and a spec asserting on
 * "recent activity" could not be read without going to find it. This is the same data, written
 * where the tests are, through the API the app uses.
 *
 * Deliberately small. It exists to make pages render the states they have — a profile with
 * accounts is not pristine (so onboarding does not auto-open over everything), an unpaid and a
 * paid bill make both bill sections appear, recent transactions make the dashboard strip appear.
 * Specs that need particular data still create their own, in their own profile.
 */
import { expect } from '@playwright/test'
import type { APIRequestContext } from '@playwright/test'

const DAY = 24 * 60 * 60 * 1000

// Two years, five transactions a month. The count matters: the transactions list reads 50 rows a
// page, and the specs that scroll it to its end need "All time" to exceed one page. Four months
// did not.
const MONTHS_OF_HISTORY = 24

/** `days` ago, as YYYY-MM-DD. */
function isoDaysAgo(days: number, now: number): string {
  return new Date(now - days * DAY).toISOString().slice(0, 10)
}

async function post(api: APIRequestContext, path: string, profileId: number, data: unknown) {
  const res = await api.post(path, {
    headers: { 'Content-Type': 'application/json', 'X-Profile-Id': String(profileId) },
    data,
  })
  expect(res.ok(), `${path} -> ${res.status()} ${await res.text()}`).toBeTruthy()
  return res.json() as Promise<Record<string, unknown>>
}

/**
 * Whether the seed below ran to its end: its last step marks the Electricity bill paid, so a paid
 * Electricity bill means every step before it was made.
 */
async function seedFinished(api: APIRequestContext, profileId: number): Promise<boolean> {
  const res = await api.get('/api/bills', { headers: { 'X-Profile-Id': String(profileId) } })
  if (!res.ok()) return false
  const bills = (await res.json()) as Array<{ name: string; last_paid_date: string | null }>
  return bills.some((b) => b.name === 'Electricity' && Boolean(b.last_paid_date))
}

export async function seedProfile(
  api: APIRequestContext,
  profileId: number,
  now = Date.now()
): Promise<void> {
  // Already seeded — the local D1 survives between runs, and re-seeding would stack duplicates.
  // But accounts are the FIRST thing made, so they only prove a seed started. A Worker that
  // answered one POST with 502 failed the setup part-way (main, run 49937241234: at a transaction,
  // before any goal), and its retry saw the accounts and seeded nothing more. Every goal-card spec
  // in that shard then met "No savings goals yet". A seed that did not finish is cleared and run
  // again from the start.
  const headers = { 'X-Profile-Id': String(profileId) }
  const existing = await api.get('/api/accounts', { headers })
  if (existing.ok() && ((await existing.json()) as unknown[]).length > 0) {
    if (await seedFinished(api, profileId)) return
    const cleared = await api.delete('/api/profile/data', { headers })
    expect(cleared.ok(), `could not clear a half-made seed: ${cleared.status()}`).toBeTruthy()
  }

  // A new profile starts with the default categories (worker/src/profileData.ts), these six among
  // them, so a name it has is used as it is and only a missing one is made.
  const categoryIds: Record<string, number> = {}
  const categories = [
    { name: 'Salary', type: 'income', icon: 'wallet', color: '#22c55e' },
    { name: 'Housing', type: 'expense', icon: 'home', color: '#6366f1' },
    { name: 'Groceries', type: 'expense', icon: 'cart', color: '#f59e0b' },
    { name: 'Subscriptions', type: 'expense', icon: 'repeat', color: '#ec4899' },
    { name: 'Eating out', type: 'expense', icon: 'coffee', color: '#14b8a6' },
    { name: 'Utilities', type: 'expense', icon: 'bolt', color: '#0ea5e9' },
  ]
  const had = await api.get('/api/categories', {
    headers: { 'X-Profile-Id': String(profileId) },
  })
  expect(had.ok(), `/api/categories -> ${had.status()}`).toBeTruthy()
  const byName = new Map(
    ((await had.json()) as Array<{ id: number; name: string }>).map((c) => [
      c.name.toLowerCase(),
      c.id,
    ])
  )
  for (const c of categories) {
    categoryIds[c.name] =
      byName.get(c.name.toLowerCase()) ??
      Number((await post(api, '/api/categories', profileId, c)).id)
  }

  const checking = await post(api, '/api/accounts', profileId, {
    name: 'Everyday Checking',
    type: 'giro',
    bank_name: 'Example Bank',
    starting_balance: 4200,
    starting_date: isoDaysAgo(365, now),
  })
  await post(api, '/api/accounts', profileId, {
    name: 'Rainy Day Savings',
    type: 'savings',
    bank_name: 'Example Bank',
    starting_balance: 15000,
    starting_date: isoDaysAgo(365, now),
  })

  const accountId = Number(checking.id)

  // Four months of a salary, and spending against it. The two subscriptions repeat on a monthly
  // cadence because the subscription scan looks for exactly that shape.
  const transactions: {
    description: string
    amount: number
    type: string
    date: string
    category: string
  }[] = []
  // Rent is paid on one day of every month, one the running month has had. Categories and
  // Transactions open on that month, and the Dashboard compares its days with the same days of the
  // month before: with nothing spent in either there is no amount, no row and no change to show.
  const today = new Date(now)
  const rentDay = Math.max(1, today.getUTCDate() - 3)
  const rentOn = (monthsAgo: number): string => {
    const [year, month] = [today.getUTCFullYear(), today.getUTCMonth() - monthsAgo]
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
    return new Date(Date.UTC(year, month, Math.min(rentDay, lastDay))).toISOString().slice(0, 10)
  }
  for (let monthsAgo = 0; monthsAgo < MONTHS_OF_HISTORY; monthsAgo += 1) {
    const base = monthsAgo * 30
    transactions.push(
      {
        description: 'Salary',
        amount: 3200,
        type: 'income',
        date: isoDaysAgo(base + 2, now),
        category: 'Salary',
      },
      {
        description: 'Rent',
        amount: 1150,
        type: 'expense',
        date: rentOn(monthsAgo),
        category: 'Housing',
      },
      {
        description: 'Weekly groceries',
        amount: 86.4,
        type: 'expense',
        date: isoDaysAgo(base + 6, now),
        category: 'Groceries',
      },
      {
        description: 'Streamflix',
        amount: 9.99,
        type: 'expense',
        date: isoDaysAgo(base + 11, now),
        category: 'Subscriptions',
      },
      {
        description: 'Coffee',
        amount: 4.2,
        type: 'expense',
        date: isoDaysAgo(base + 14, now),
        category: 'Eating out',
      }
    )
  }

  for (const t of transactions) {
    await post(api, '/api/transactions', profileId, {
      description: t.description,
      amount: t.amount,
      type: t.type,
      date: t.date,
      account_id: accountId,
      category_id: categoryIds[t.category],
    })
  }

  // Goals, loans and holdings. Their pages render an empty state without them, so every spec
  // asserting on a goal card or a loan row had nothing to find.
  await post(api, '/api/savings-goals', profileId, {
    name: 'Emergency fund',
    target_amount: 9600,
    current_amount: 5400,
    monthly_contribution: 300,
    deadline: isoDaysAgo(-420, now),
  })
  await post(api, '/api/savings-goals', profileId, {
    name: 'New laptop',
    target_amount: 2000,
    current_amount: 1850,
    monthly_contribution: 150,
    deadline: isoDaysAgo(-60, now),
  })

  await post(api, '/api/loans', profileId, {
    name: 'Car loan',
    principal: 18000,
    interest_rate: 4.9,
    start_date: isoDaysAgo(400, now),
    term_months: 60,
  })

  for (const h of [
    { ticker: 'VWCE', shares: 42, purchase_price: 108.4, days: 500 },
    { ticker: 'AAPL', shares: 12, purchase_price: 176.2, days: 320 },
    { ticker: 'MSFT', shares: 8, purchase_price: 402.1, days: 210 },
  ]) {
    await post(api, '/api/portfolio/holdings', profileId, {
      ticker: h.ticker,
      shares: h.shares,
      purchase_price: h.purchase_price,
      purchase_date: isoDaysAgo(h.days, now),
    })
  }

  // Budgets on the four spending categories that carry transactions, so the budgets page and
  // the dashboard's budget alerts have real progress to draw rather than an empty state. The
  // start date is the first of the current month: a budget's period is derived from it, so one
  // dated mid-month reads as a partial period and every figure on the page is a fraction.
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1))
    .toISOString()
    .slice(0, 10)
  for (const b of [
    { category: 'Housing', amount: 1400 },
    { category: 'Groceries', amount: 450 },
    { category: 'Eating out', amount: 220 },
    { category: 'Utilities', amount: 180 },
  ]) {
    await post(api, '/api/budgets', profileId, {
      category_id: categoryIds[b.category],
      amount: b.amount,
      period: 'monthly',
      start_date: monthStart,
    })
  }

  // One of each, so both bill sections render. `mark-paid` is what actually makes a bill paid —
  // the field is derived from last_paid_date against the bill's frequency, not stored as a flag.
  await post(api, '/api/bills', profileId, {
    name: 'Internet',
    amount: 39.99,
    frequency: 'monthly',
    dueDate: isoDaysAgo(-9, now),
    account_id: accountId,
    category_id: categoryIds['Utilities'],
  })
  const electricity = await post(api, '/api/bills', profileId, {
    name: 'Electricity',
    amount: 74.5,
    frequency: 'monthly',
    dueDate: isoDaysAgo(4, now),
    account_id: accountId,
    category_id: categoryIds['Utilities'],
  })
  await post(api, `/api/bills/${Number(electricity.id)}/mark-paid`, profileId, {})
}
