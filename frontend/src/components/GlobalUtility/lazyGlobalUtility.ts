/**
 * Lazy entry for GlobalUtilityHost (behind core/redesignGate.ts).
 *
 * Uses the same compile-time CAN_LOAD guard as lazyOrbitAdd.ts so a production build whose
 * redesign gate stays closed leaves SearchPanel, ActivityPanel, and activityStore completely
 * out of the entry bundle (scripts/check-production-entry.mjs).
 */
import { lazy } from 'solid-js'
import { REDESIGN_CAN_OPEN, redesignShown } from '../../core/redesignGate'

const CAN_LOAD =
  import.meta.env.MODE !== 'production' || import.meta.env.VITE_ENABLE_REDESIGN === 'true'

export const LazyGlobalUtilityHost = /* @__PURE__ */ lazy(() =>
  CAN_LOAD
    ? import('./GlobalUtilityHost').then((module) => ({ default: module.GlobalUtilityHost }))
    : Promise.reject(
        new Error('This build has no global utility host: its redesign gate stays closed.')
      )
)

export function preloadGlobalUtilityIfShown(): boolean {
  if (!REDESIGN_CAN_OPEN || !redesignShown()) return false
  void LazyGlobalUtilityHost.preload()
  return true
}
