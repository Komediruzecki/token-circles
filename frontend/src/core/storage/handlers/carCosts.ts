/**
 * GET and PUT /api/calculator/car-costs, for local-first: what a person typed about their car
 * (shared/carCosts/plan.ts), checked and read by the rules the Worker runs. And what their entries,
 * bills and loans say about it (shared/carCosts/entries.ts).
 *
 * The settings store has one row per key for the whole browser, so the profile goes in the key
 * (shared/profileSettings.ts).
 */
import { carEntries, windowStart } from '../../../../../shared/carCosts/entries'
import { checkCarCosts, savedCarCosts } from '../../../../../shared/carCosts/plan'
import { localProfileSettingKey } from '../../../../../shared/profileSettings'
import { localToday } from '../../../utils/period'
import { ensureBaseCurrency } from '../baseCurrency'
import { getDB, LOAN_PAYMENTS_STORE, PAYMENTS_STORE } from '../idb'
import {
  adapter,
  createProfileId,
  json,
  profileGone,
  refuse,
  targetProfileIdsFromHeaders,
  writeProfileIdFromHeaders,
} from './helpers'
import { loansWithTerms } from './loans'
import type { CarEntriesInput } from '../../../../../shared/carCosts/entries'

export async function carCostsGet(headers?: HeadersInit): Promise<Response> {
  const db = await getDB()
  const key = localProfileSettingKey('car_costs', await writeProfileIdFromHeaders(headers))
  const row = (await db.get('settings', key)) as { value?: unknown } | undefined
  return json(savedCarCosts(row?.value, localToday()))
}

/**
 * Saved to the profile the request names: the page saves a moment after the typing, and by then the
 * person may have moved on to another profile.
 */
export async function carCostsSave(body: unknown, headers?: HeadersInit): Promise<Response> {
  const checked = checkCarCosts(body, localToday())
  if (!checked.ok) return refuse(checked.fields)
  const pid = await createProfileId(headers)
  if (pid === null) return profileGone()
  const db = await getDB()
  const key = localProfileSettingKey('car_costs', pid)
  await db.put('settings', { key, value: checked.value })
  return json(checked.value)
}

/** Over every profile in view, as the Worker reads it: a household's car can be paid from two. */
export async function carCostsEntries(headers?: HeadersInit): Promise<Response> {
  const db = await getDB()
  const pids = targetProfileIdsFromHeaders(headers) ?? adapter.getCurrentProfileIds()
  const today = localToday()
  const from = windowStart(today)
  const until = `${today.slice(0, 7)}-01`
  const all = async <Row>(
    store:
      'transactions' | 'categories' | 'bills' | typeof PAYMENTS_STORE | typeof LOAN_PAYMENTS_STORE
  ) =>
    (
      await Promise.all(pids.map((pid) => db.getAllFromIndex(store, 'by_profile', pid)))
    ).flat() as Row[]
  const [currency, entries, categories, bills, payments, loanPayments, loans] = await Promise.all([
    ensureBaseCurrency(undefined, false),
    all<CarEntriesInput['entries'][number]>('transactions'),
    all<CarEntriesInput['categories'][number]>('categories'),
    all<CarEntriesInput['bills'][number]>('bills'),
    all<CarEntriesInput['payments'][number]>(PAYMENTS_STORE),
    all<CarEntriesInput['loanPayments'][number]>(LOAN_PAYMENTS_STORE),
    loansWithTerms(pids),
  ])
  return json(
    carEntries({
      today,
      currency,
      entries: entries.filter((entry) => entry.date >= from && entry.date < until),
      categories,
      bills,
      payments,
      loanPayments,
      loans,
    })
  )
}
