/** Opens the first profile of what was just restored. A restore gives every profile a new id. */
export function openRestoredProfile(id: number | undefined): void {
  if (id === undefined) return
  localStorage.setItem('currentProfileId', String(id))
  localStorage.setItem('selectedProfileIds', JSON.stringify([id]))
}
