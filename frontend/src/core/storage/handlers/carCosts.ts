/**
 * GET and PUT /api/calculator/car-costs, for local-first: what a person typed about their car
 * (shared/carCosts/plan.ts), checked and read by the rules the Worker runs.
 *
 * The settings store has one row per key for the whole browser, so the profile goes in the key
 * (shared/profileSettings.ts).
 */
import { checkCarCosts, savedCarCosts } from '../../../../../shared/carCosts/plan'
import { localProfileSettingKey } from '../../../../../shared/profileSettings'
import { localToday } from '../../../utils/period'
import { getDB } from '../idb'
import { adapter, json, refuse } from './helpers'

export async function carCostsGet(): Promise<Response> {
  const db = await getDB()
  const key = localProfileSettingKey('car_costs', await adapter.getCurrentProfileId())
  const row = (await db.get('settings', key)) as { value?: unknown } | undefined
  return json(savedCarCosts(row?.value, localToday()))
}

export async function carCostsSave(body: unknown): Promise<Response> {
  const checked = checkCarCosts(body, localToday())
  if (!checked.ok) return refuse(checked.fields)
  const db = await getDB()
  const key = localProfileSettingKey('car_costs', await adapter.getCurrentProfileId())
  await db.put('settings', { key, value: checked.value })
  return json(checked.value)
}
