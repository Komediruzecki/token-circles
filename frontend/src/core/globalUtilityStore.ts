/**
 * Lightweight app-wide state for the lifted Search, Activity (notifications), and Profile panels.
 *
 * Kept intentionally free of heavy panel/store imports so App.tsx can reference it under
 * REDESIGN_CAN_OPEN without pulling SearchPanel, ActivityPanel, ProfilePanel, or activityStore into
 * a closed-gate production entry bundle (scripts/check-production-entry.mjs).
 */
import { createSignal } from 'solid-js'
import { setPage } from './appStore'
import type { DashboardFocus } from '../features/dashboardRedesign/dashboardFocus'

export type GlobalUtilityPanelKind = 'search' | 'activity' | 'profile'

const [openPanel, setOpenPanel] = createSignal<GlobalUtilityPanelKind | null>(null)
const [hostMounted, setHostMounted] = createSignal(false)
const [unreadCount, setUnreadCount] = createSignal(0)
const [dashboardFocus, setDashboardFocus] = createSignal<DashboardFocus>('overview')
const [inlinePages, setInlinePages] = createSignal<ReadonlySet<string>>(new Set())

let lastTriggerEl: HTMLElement | null = null
let dashboardFocusHandler: ((focus: DashboardFocus) => void) | null = null
const inlinePageCounts = new Map<string, number>()

export const globalUtilityPanel = openPanel
export const globalUtilityHostMounted = hostMounted
export const globalUnreadActivity = unreadCount
export const activeDashboardFocus = dashboardFocus

export function setGlobalUtilityHostMounted(mounted: boolean): void {
  setHostMounted(mounted)
  if (!mounted) {
    setOpenPanel(null)
    lastTriggerEl = null
  }
}

export function setGlobalUnreadActivity(count: number): void {
  setUnreadCount(Math.max(0, Math.floor(count)))
}

export function setActiveDashboardFocus(focus: DashboardFocus): void {
  setDashboardFocus(focus)
}

export function registerDashboardFocusHandler(
  handler: ((focus: DashboardFocus) => void) | null
): void {
  dashboardFocusHandler = handler
}

/**
 * Jump to a Dashboard focus tab from any page (Search or Activity panel result).
 * Updates the hash, switches the active page to Dashboard when needed, and informs
 * the mounted DashboardRedesign instance immediately.
 */
export function selectDashboardFocusGlobal(focus: DashboardFocus): void {
  setDashboardFocus(focus)
  const targetHash = focus === 'overview' ? '#dashboard' : `#dashboard?focus=${focus}`
  if (window.location.hash !== targetHash) {
    window.location.hash = targetHash
  }
  setPage('dashboard')
  dashboardFocusHandler?.(focus)
}

export function openGlobalUtilityPanel(
  kind: GlobalUtilityPanelKind,
  trigger?: HTMLElement | null
): void {
  if (trigger) lastTriggerEl = trigger
  setOpenPanel(kind)
}

export function toggleGlobalUtilityPanel(
  kind: GlobalUtilityPanelKind,
  trigger?: HTMLElement | null
): void {
  if (openPanel() === kind) {
    closeGlobalUtilityPanel(false)
    return
  }
  openGlobalUtilityPanel(kind, trigger)
}

export function closeGlobalUtilityPanel(returnFocus = false): void {
  const closingKind = openPanel()
  const trigger = lastTriggerEl
  setOpenPanel(null)
  lastTriggerEl = null
  if (!returnFocus) return
  if (trigger && trigger.isConnected) {
    trigger.focus()
  } else if (closingKind) {
    document.querySelector<HTMLElement>(`[data-global-utility="${closingKind}"]`)?.focus()
  }
}

/**
 * Registers a redesigned page whose own <header> embeds <GlobalHeaderActions />,
 * so the desktop fallback utility bar yields and never renders duplicate buttons.
 */
export function registerInlineUtilityPage(page: string): () => void {
  const nextCount = (inlinePageCounts.get(page) ?? 0) + 1
  inlinePageCounts.set(page, nextCount)
  if (nextCount === 1) {
    setInlinePages((prev) => {
      const next = new Set(prev)
      next.add(page)
      return next
    })
  }
  return () => {
    const cur = (inlinePageCounts.get(page) ?? 1) - 1
    if (cur <= 0) {
      inlinePageCounts.delete(page)
      setInlinePages((prev) => {
        if (!prev.has(page)) return prev
        const next = new Set(prev)
        next.delete(page)
        return next
      })
    } else {
      inlinePageCounts.set(page, cur)
    }
  }
}

export function hasInlineUtilityPage(page: string): boolean {
  return inlinePages().has(page)
}

/** Reset module-level signals (for unit tests). */
export function resetGlobalUtilityStoreForTests(): void {
  setOpenPanel(null)
  setHostMounted(false)
  setUnreadCount(0)
  setDashboardFocus('overview')
  inlinePageCounts.clear()
  setInlinePages(new Set<string>())
  lastTriggerEl = null
  dashboardFocusHandler = null
}
