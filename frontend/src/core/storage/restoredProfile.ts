import { sameProfileName } from '../../../../shared/profileSchema'

/**
 * Opens a profile after a restore: the one named `open`, which is the one that was open before, or
 * the first. A restore gives every profile a new id (`ids`, in the file's order), so only its name
 * says which one it was.
 */
export function openRestoredProfile(
  profiles: readonly { name: string }[],
  ids: readonly number[],
  open: string | undefined
): void {
  const at =
    open === undefined ? -1 : profiles.findIndex((profile) => sameProfileName(profile.name, open))
  const id = ids[at] ?? ids[0]
  if (id === undefined) return
  localStorage.setItem('currentProfileId', String(id))
  localStorage.setItem('selectedProfileIds', JSON.stringify([id]))
}
