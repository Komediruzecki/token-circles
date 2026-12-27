import { createSignal } from 'solid-js'
import type { StorageMode } from './storage/storageFactory'

/**
 * Settings' sections, in the order the rail shows them, and its subview: API access (in Data), a
 * row in its section that opens in place. About lives at the end of General.
 */
export type SettingsTab = 'general' | 'account' | 'billing' | 'household' | 'data'
export type SettingsView = 'api'

/**
 * A name a link (`#settings?tab=<name>`) or a component may ask for: a section, or one of the
 * older names (`about`, `api`, `exports`) which links, mails and Activity rows keep using.
 */
export type SettingsRequest = SettingsTab | 'about' | 'api' | 'exports'

/**
 * Cross-component request to open Settings on a section (or an old name, resolveSettingsRequest).
 * A `null` value means "no pending request". Settings honours a non-null value and clears it back
 * to `null`, so it is consumed once.
 */
export const [settingsTab, setSettingsTab] = createSignal<SettingsRequest | null>(null)

export interface ResolvedSettingsRequest {
  tab: SettingsTab
  view: SettingsView | null
  anchor?: 'about'
}

/** Where each subview lives. */
const VIEW_SECTION: Readonly<Record<SettingsView, SettingsTab>> = {
  api: 'data',
}

/** Where the old names open. */
const OLD_NAMES: Readonly<Record<string, ResolvedSettingsRequest>> = {
  about: { tab: 'general', view: null, anchor: 'about' },
  api: { tab: 'data', view: 'api' },
  exports: { tab: 'household', view: null },
}

const TABS: readonly SettingsTab[] = ['general', 'account', 'billing', 'household', 'data']

function isView(name: string | null | undefined): name is SettingsView {
  return name === 'api'
}

/**
 * The section and subview a `tab` (and `view`) name opens, or null for names Settings does not
 * know. A subview always opens in its own section, whatever `tab` says; `#settings?view=billing`
 * still opens Billing directly, and `#settings?tab=about` opens General at the About part.
 */
export function resolveSettingsRequest(
  tab: string | null | undefined,
  view?: string | null
): ResolvedSettingsRequest | null {
  if (view === 'billing') return { tab: 'billing', view: null }
  if (isView(view)) return { tab: VIEW_SECTION[view], view }
  if (typeof tab !== 'string') return null
  if (Object.hasOwn(OLD_NAMES, tab)) return OLD_NAMES[tab]
  return (TABS as readonly string[]).includes(tab) ? { tab: tab as SettingsTab, view: null } : null
}

/**
 * Account and Billing are the signed-in cloud account's. Neither has any meaning without one, and
 * API tokens authenticate against the Worker: in local-first `apiFetch` answers from IndexedDB and
 * never reaches one, so a token could be created and would authenticate nothing.
 */
export function isTabVisible(tab: SettingsTab, mode: StorageMode): boolean {
  return (tab !== 'account' && tab !== 'billing') || mode === 'self-hosted'
}

export function isViewVisible(_view: SettingsView, mode: StorageMode): boolean {
  return mode === 'self-hosted'
}
