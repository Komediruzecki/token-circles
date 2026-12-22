/**
 * An answer that was still being typed when the page went: a reload cancels a write that has only
 * begun, and in local-first every one of them. The page that goes leaves the car here, and the next
 * one in the same tab takes it up and saves it.
 *
 * It holds for a minute. After that another device can have saved a newer car, and a tab reopened a
 * week later must not put the old one back over it.
 */
import type { CarPlan } from '../../../../shared/carCosts/plan'

const KEY = 'tc-car-unsaved'
const KEEP_MS = 60_000

export interface UnsavedCars {
  profile: number
  cars: CarPlan[]
}

export function leaveUnsaved(list: readonly UnsavedCars[]): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), list }))
  } catch {
    // No session storage: the write that was begun is all there is.
  }
}

export function forgetUnsaved(): void {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // Nothing was kept.
  }
}

/** The cars left behind for `profile`, or null. The plan's own checks read them again on saving. */
export function takeUnsaved(profile: number): CarPlan[] | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as {
      at: number
      list: UnsavedCars[]
    } | null
    if (!kept || Math.abs(Date.now() - kept.at) > KEEP_MS) return null
    return kept.list.find((one) => one.profile === profile)?.cars ?? null
  } catch {
    return null
  }
}
