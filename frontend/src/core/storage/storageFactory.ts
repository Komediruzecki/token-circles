/**
 * Storage Factory - Creates the appropriate storage adapter based on mode
 */

import { activeProfileId, followStorageMode } from '../apiProfileScope'
import type { BackupAdapter } from '../../types/storage'

// Storage modes
export type StorageMode = 'serverless' | 'self-hosted'
/** localStorage: where the app's data is, for every tab of this browser. */
export const STORAGE_MODE_KEY = 'finance_storage_mode'
// Singleton instance storage
let currentAdapter: BackupAdapter | null = null

// Check if we're running in a serverless environment
function detectStorageMode(): StorageMode {
  // Check if we can use localStorage (not in a browser context for SSR)
  if (typeof window === 'undefined') {
    return 'self-hosted'
  }

  // In serverless mode, check for localStorage support
  try {
    const testKey = '__storage_test__'
    localStorage.setItem(testKey, 'test')
    localStorage.removeItem(testKey)

    // Check if API base URL is root (self-hosted) or domain (serverless)
    const apiBase = window.location.pathname.replace(/\/$/, '')
    return apiBase === '' || apiBase === '/' ? 'serverless' : 'self-hosted'
  } catch {
    return 'self-hosted'
  }
}

// In-memory fallback for contexts where localStorage is blocked (strict private
// browsing / "block all cookies"). Without it, a blocked getItem/setItem throw made the
// deployed build silently fall back to server mode mid-session — demo mode then fired
// real API calls (401s / network errors) instead of using the local database.
let memoryMode: StorageMode | null = null

/**
 * Get the current storage mode
 */
export function getStorageMode(): StorageMode {
  // User preference from localStorage always takes priority
  let stored: string | null
  try {
    stored = localStorage.getItem(STORAGE_MODE_KEY)
  } catch {
    stored = memoryMode
  }
  if (stored !== null && stored !== '') {
    const mode = stored as StorageMode
    if (mode === 'serverless' || mode === 'self-hosted') {
      return mode
    }
  }
  if (memoryMode) return memoryMode

  // If env default is set, use it as fallback instead of pathname detection
  const envDefault = import.meta.env.VITE_DEFAULT_STORAGE as string | undefined
  if (envDefault === 'dexie') return 'serverless'
  if (envDefault === 'sqlite') return 'self-hosted'

  return detectStorageMode()
}

// A tab's open profile belongs to the mode it was opened in (core/apiProfileScope.ts).
followStorageMode(getStorageMode)

/**
 * Set the storage mode
 */
export function setStorageMode(mode: StorageMode): void {
  memoryMode = mode
  try {
    localStorage.setItem(STORAGE_MODE_KEY, mode)
  } catch {
    // Storage blocked — the in-memory fallback above keeps this session consistent
    // (it won't survive a reload, but neither would any other persisted state).
  }
  currentAdapter = null // Reset adapter on mode change
}

/**
 * Where this device's data is, to take a backup from or restore one to: this browser, or the
 * signed-in account. Every other read and write goes through apiFetch.
 */
export async function getStorageAdapter(): Promise<BackupAdapter> {
  if (currentAdapter) {
    return currentAdapter
  }

  const mode = getStorageMode()

  // Both are imported on demand. The IndexedDB adapter brings the local database's whole import,
  // transfer and ledger logic (shared/importPlan.ts and friends), which nothing on the first screen
  // needs. A static import here put all of it in the entry chunk, since index.tsx reaches this
  // file through demoMode.ts. Local mode's first screen reads through core/storage/localApiRouter,
  // a chunk of its own, so this adds no request to it. The account's side sends through apiFetch,
  // which imports this file.
  const adapter: BackupAdapter =
    mode === 'serverless'
      ? new (await import('./idb.js')).IndexedDBAdapter()
      : new (await import('./accountBackup.js')).AccountBackup()
  // A mode switch while the import was on its way already reset the singleton: keep its choice.
  if (currentAdapter) return currentAdapter
  if (getStorageMode() !== mode) return getStorageAdapter()
  currentAdapter = adapter
  return currentAdapter
}

/**
 * Reset the current adapter (for testing or mode switching)
 */
export function resetAdapter(): void {
  currentAdapter = null
}

/**
 * Migrate all data from the current storage mode to a different one.
 * Exports from the current adapter, switches mode, imports into the new adapter.
 * If import fails, reverts the mode back.
 */
export async function migrateData(
  targetMode: StorageMode
): Promise<{ success: boolean; error?: string }> {
  const originalMode = getStorageMode()
  if (originalMode === targetMode) return { success: true }

  try {
    const sourceAdapter = await getStorageAdapter()
    const data = await sourceAdapter.exportData()
    const current = activeProfileId()
    const open = data.profiles.find((profile) => profile.id === current)?.name

    setStorageMode(targetMode)
    resetAdapter()

    try {
      const targetAdapter = await getStorageAdapter()
      await targetAdapter.importData(data, open)
      return { success: true }
    } catch (importError) {
      // Revert on import failure
      setStorageMode(originalMode)
      resetAdapter()
      return { success: false, error: `Import failed: ${(importError as Error).message}` }
    }
  } catch (exportError) {
    return { success: false, error: `Export failed: ${(exportError as Error).message}` }
  }
}
