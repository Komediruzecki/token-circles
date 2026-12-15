/**
 * Lazy entry for GlobalUtilityHost (SearchPanel, ActivityPanel, ProfilePanel).
 */
import { lazy } from 'solid-js'

export const LazyGlobalUtilityHost = /* @__PURE__ */ lazy(() =>
  import('./GlobalUtilityHost').then((module) => ({ default: module.GlobalUtilityHost }))
)

export function preloadGlobalUtility(): void {
  void LazyGlobalUtilityHost.preload()
}
