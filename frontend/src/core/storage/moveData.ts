/**
 * Moving everything between this browser and the signed-in account (Settings, Data, Storage).
 *
 * A move is a backup of the side in use, restored on the other one, which replaces everything
 * there. The app stays on its side until the copy is whole, and switches then. It used to switch
 * first, so a page that closed halfway opened on the other side next, with no word: on the account
 * as it was, or on the example profiles of a browser never used before.
 *
 * Settings holds the page while it runs, so nothing is entered in this tab meanwhile. Another tab
 * can still save an entry after the backup was taken, and so can another device when the account is
 * the one in use. That entry would be on the side the app leaves, out of sight, and gone with the
 * next move back. So the side in use is read once more after the copy: it is as it was copied, or
 * it is copied again.
 */
import { splitLocalProfileSettingKey } from '../../../../shared/profileSettings'
import { sameJson } from '../../utils/sameJson'
import { activeProfileId } from '../apiProfileScope'
import { openRestoredProfile } from './restoredProfile'
import { mayHaveLanded, restoreFailure } from './restoreFailure'
import { adapterOf, getStorageMode, setStorageMode } from './storageFactory'
import type { ExportData, RestoreOutcome } from '../../types/storage'
import type { StorageMode } from './storageFactory'

/** What a move came to: what the restore on the other side says, or why the app stays here. */
export type MoveResult =
  | { success: true; outcome: RestoreOutcome; profiles: ExportData['profiles'] }
  | { success: false; error: string }

/**
 * How often everything is copied before the move gives up on a side that keeps changing. The
 * account takes three restores an hour (worker/src/routes/exports.ts), so two leave the person one
 * to try again with.
 */
const COPIES = 2

/**
 * How long it waits before it copies again. In its first seconds the app may store a setting by
 * itself (the currency of a new account), and the next copy should not find it doing that.
 */
let settleMs = 2_000

/** The sides this page has put a copy on, or may have, without moving there. */
const copiedTo = new Set<StorageMode>()

/** Tests only: a page that has moved nothing yet, and the wait before another copy. */
export function __resetMoveForTest(ms: number): void {
  settleMs = ms
  copiedTo.clear()
}

const NOT_CONFIRMED =
  "Token Circles hasn't confirmed the copy, so the app stays here. Your account may have it already. You can try again: it replaces everything there once more."
const NOT_CHECKED =
  "Your data was copied, but Token Circles couldn't check that nothing is missing, so the app stays here."
const BEHIND =
  "Something was saved while your data was being copied, and the copy doesn't have it, so the app stays here."

/** This side changed each time it was copied. */
class KeepsChanging extends Error {}

/**
 * What somebody would miss. When a backup was made is not, nor is what the app notes for itself while
 * it is open: the badges it has counted and the tours it has shown. The other side does both again.
 * An account puts a setting that is stored again at the end of its list, so their order is no
 * difference either.
 */
function whatWasSaved(data: ExportData): Record<string, unknown> {
  const { export_date: _made, userState: _shown, settings, settingsRows, ...rest } = data
  const badges = (key: string) => (splitLocalProfileSettingKey(key)?.key ?? key) === 'achievements'
  const rowKey = (row: Record<string, unknown>) => `${String(row.profile_id)} ${String(row.key)}`
  return {
    ...rest,
    settings: Object.fromEntries(Object.entries(settings ?? {}).filter(([key]) => !badges(key))),
    settingsRows: (settingsRows ?? [])
      .filter((row) => !badges(String(row.key)))
      .sort((a, b) => rowKey(a).localeCompare(rowKey(b))),
  }
}

/** Whether nothing was saved between two backups of one side. */
const sameData = (a: ExportData, b: ExportData): boolean =>
  sameJson(whatWasSaved(a), whatWasSaved(b))

/**
 * Takes all data along to the other side. `say` hears what it is doing, for the question that holds
 * the page.
 */
export async function migrateData(
  targetMode: StorageMode,
  say: (doing: string) => void = () => undefined
): Promise<MoveResult> {
  const originalMode = getStorageMode()
  if (originalMode === targetMode) {
    return { success: false, error: 'Nothing was moved. Your data is there already.' }
  }

  let doing: 'read' | 'copy' | 'check' = 'read'
  let copies = 0
  const madePrivate = new Set<string>()
  const whyNot = (error: unknown): string => {
    const why = restoreFailure(error, 'Try again.')
    if (error instanceof KeepsChanging) {
      return `${BEHIND} Close Token Circles in your other tabs and on your other devices, then try again.`
    }
    if (doing === 'check') return `${NOT_CHECKED} ${why}`
    if (doing === 'copy' && mayHaveLanded(error)) {
      copiedTo.add(targetMode)
      return NOT_CONFIRMED
    }
    if (copies > 0) return `${BEHIND} ${why}`
    if (!copiedTo.has(targetMode)) return `Nothing was moved. ${why}`
    const there = targetMode === 'self-hosted' ? 'your account' : 'this browser'
    return `The app stays here, and ${there} may have an earlier copy of your data. ${why}`
  }

  try {
    const source = await adapterOf(originalMode)
    const target = await adapterOf(targetMode)
    const current = activeProfileId()
    let data = await source.exportData()
    for (;;) {
      doing = 'copy'
      say(
        targetMode === 'self-hosted'
          ? 'Copying your data to your account...'
          : 'Copying your data to this browser...'
      )
      const outcome = await target.importData(data, null)
      copies += 1
      copiedTo.add(targetMode)
      // The first copy may have taken a profile from its household, and the next finds it private.
      for (const name of outcome.profiles_made_private) madePrivate.add(name)
      doing = 'check'
      say('Checking the copy...')
      if (sameData(data, await source.exportData())) {
        const { profiles } = data
        copiedTo.delete(targetMode)
        setStorageMode(targetMode)
        // A tab's open profile belongs to the side it was opened in: open it in this one.
        const open = profiles.find((profile) => profile.id === current)?.name
        openRestoredProfile(profiles, outcome.profile_ids, open)
        const profiles_made_private = [...madePrivate]
        return { success: true, outcome: { ...outcome, profiles_made_private }, profiles }
      }
      if (copies === COPIES) throw new KeepsChanging()
      await new Promise((resolve) => setTimeout(resolve, settleMs))
      data = await source.exportData()
    }
  } catch (error) {
    console.error('The data was not moved:', error)
    return { success: false, error: whyNot(error) }
  }
}
