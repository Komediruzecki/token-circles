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
import { createProfileId, json, profileGone, refuse, writeProfileIdFromHeaders } from './helpers'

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
