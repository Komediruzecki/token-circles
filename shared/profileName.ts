/**
 * Whether two names are the same profile name: case and surrounding space do not count. On its own
 * for the app's first screen, which opens a restored profile by its name; profileSchema.ts, which
 * checks what a writer sends, re-exports it.
 */
export function sameProfileName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}
