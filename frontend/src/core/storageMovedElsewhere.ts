/**
 * Another tab of this browser moved the app's data to the other storage: Settings > Storage, the
 * example data left for an account, "Continue with no account". That tab starts again there. This
 * one still shows the pages it had, while each request it sends goes to the new storage, which
 * knows nothing of the profile it has open (core/apiProfileScope.ts NO_PROFILE_HERE: its writes
 * are refused). So it starts again as well.
 *
 * It does so when the person comes back to it, not the moment the other tab changes the setting:
 * that tab may still be copying the data over (storageFactory.ts migrateData), and a copy that
 * fails puts the setting back.
 */
import { getStorageMode, STORAGE_MODE_KEY } from './storage/storageFactory'

export function startAgainWhenStorageMoved(
  startAgain: () => void = () => {
    window.location.reload()
  }
): () => void {
  const startedIn = getStorageMode()
  let moved = false

  const comeBack = () => {
    if (moved && document.visibilityState !== 'hidden') startAgain()
  }
  // The browser sends this to every tab but the one that made the change.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_MODE_KEY && event.key !== null) return
    moved = getStorageMode() !== startedIn
  }
  // A page the browser had put away heard nothing meanwhile.
  const onShow = (event: PageTransitionEvent) => {
    if (!event.persisted) return
    moved = getStorageMode() !== startedIn
    comeBack()
  }

  window.addEventListener('storage', onStorage)
  window.addEventListener('focus', comeBack)
  window.addEventListener('pageshow', onShow)
  document.addEventListener('visibilitychange', comeBack)
  return () => {
    window.removeEventListener('storage', onStorage)
    window.removeEventListener('focus', comeBack)
    window.removeEventListener('pageshow', onShow)
    document.removeEventListener('visibilitychange', comeBack)
  }
}
