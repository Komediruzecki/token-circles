import { sameProfileName } from '../../../../shared/profileName'
import { rememberProfile } from '../apiProfileScope'

/**
 * Opens a profile after a restore: the one named `open`, which is the one that was open before, or
 * the first. A restore gives every profile a new id (`ids`, in the file's order), so only its name
 * says which one it was. `null` opens none: a move restores on the side the app is not on yet.
 */
export function openRestoredProfile(
  profiles: readonly { name: string }[],
  ids: readonly number[],
  open: string | null | undefined
): void {
  if (open === null) return
  const at =
    open === undefined ? -1 : profiles.findIndex((profile) => sameProfileName(profile.name, open))
  const id = ids[at] ?? ids[0]
  if (id === undefined) return
  rememberProfile(id, [id])
}
