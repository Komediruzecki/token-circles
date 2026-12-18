/**
 * Reload to the newest build, once Token Circles can be reached.
 *
 * For the buttons outside the crash screen that reload the page, such as the rail that did not
 * load: offline, a reload would land on the same page without the part that is missing, or on the
 * browser's own offline page. `onWaiting` runs when it has to wait, so the button can say so.
 */
import { reloadToLatest } from '@pwa-kit'
import { reachableNow, whenReachable } from './connectivity'

export async function reloadWhenOnline(onWaiting?: () => void): Promise<void> {
  if (!(await reachableNow())) {
    onWaiting?.()
    await whenReachable()
  }
  if ((await reloadToLatest()) === 'offline') {
    onWaiting?.()
    await whenReachable()
    await reloadToLatest()
  }
}
