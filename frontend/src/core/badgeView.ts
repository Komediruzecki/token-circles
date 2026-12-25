/**
 * How badges are drawn on this device: `special`, the plain seal, or `classic`, its band's glass
 * behind the same glyph. Kept in `finance-badges`, and on the account under `badges`
 * (core/badgeChoice.ts). Nothing kept, or a view this build does not know, is special.
 *
 * Every badge reads `badgeView`, so a choice is drawn everywhere at once.
 */
import { createRoot, createSignal } from 'solid-js'
import { isBadgeView } from '../../../shared/accountStateKeys'
import type { BadgeView } from '../../../shared/accountStateKeys'

export const BADGE_VIEW_KEY = 'finance-badges'

/** The view kept on this device; null when there is none, an unknown one, or no storage. */
export function storedBadgeView(): BadgeView | null {
  try {
    const stored = localStorage.getItem(BADGE_VIEW_KEY)
    return isBadgeView(stored) ? stored : null
  } catch {
    return null
  }
}

const onDevice = (): BadgeView => storedBadgeView() ?? 'special'

const [badgeView, setBadgeView] = createRoot(() => createSignal<BadgeView>(onDevice()))

/** The view in use. */
export { badgeView }

/** Draw every badge in `view` from now on, and keep it on this device. Special is kept as nothing. */
export function showBadges(view: BadgeView): void {
  try {
    if (view === 'special') localStorage.removeItem(BADGE_VIEW_KEY)
    else localStorage.setItem(BADGE_VIEW_KEY, view)
  } catch {
    // Storage blocked: in use until the page is left.
  }
  setBadgeView(view)
}

/** Take the view this device keeps, as a start does. */
export function readBadgeView(): BadgeView {
  const view = onDevice()
  setBadgeView(view)
  return view
}
