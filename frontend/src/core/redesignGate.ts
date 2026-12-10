/**
 * The redesign gate: one switch for the Orbit rail and type v2 (brand redesign, phase one).
 *
 * The deployed dev build and PR previews show the redesign; production, `pnpm dev`, the E2E
 * server and vitest keep today's sidebar and type, so the suite and every release pre-flight keep
 * testing what prod ships. The rules, in order:
 *
 * 1. Production build (`MODE === 'production'`): open only when VITE_ENABLE_REDESIGN is 'true'.
 *    Nothing else is read, so prod cannot be switched from the browser.
 * 2. Any other build: localStorage.tc_redesign '1' opens it and '0' closes it.
 * 3. Then VITE_ENABLE_REDESIGN 'true' or 'false'.
 * 4. Then open in mode `dev` (`vite build --mode dev`), closed in every other mode.
 *
 * Read once at boot: a change needs a reload. When open, `<html>` carries `data-redesign` before
 * the app mounts, which is what the redesign's CSS keys on.
 *
 * Opening the gate for everyone is one commit (brief 03): it removes this module and its callers.
 */

export const REDESIGN_STORAGE_KEY = 'tc_redesign'
export const REDESIGN_ATTRIBUTE = 'data-redesign'

function storedChoice(): string | null {
  try {
    return localStorage.getItem(REDESIGN_STORAGE_KEY)
  } catch {
    // Storage can be blocked (privacy settings, sandboxed frames): fall through to the build.
    return null
  }
}

/** The four rules, read now. Exported for the tests; the app calls `redesignShown()`. */
export function decideRedesign(): boolean {
  // Each read is spelled out as `import.meta.env.X`, so Vite replaces it with the build's value
  // and the production build folds rule 1 to a constant and drops the rest. Taking
  // `import.meta.env` into a variable instead inlines the whole env object and keeps the
  // localStorage read in the production bundle, unreachable but shipped.
  if (import.meta.env.MODE === 'production') return import.meta.env.VITE_ENABLE_REDESIGN === 'true'
  const stored = storedChoice()
  if (stored === '1') return true
  if (stored === '0') return false
  if (import.meta.env.VITE_ENABLE_REDESIGN === 'true') return true
  if (import.meta.env.VITE_ENABLE_REDESIGN === 'false') return false
  return import.meta.env.MODE === 'dev'
}

let decided: boolean | undefined

/** Whether this tab shows the redesign. Decided on the first call and kept until a reload. */
export function redesignShown(): boolean {
  if (decided === undefined) decided = decideRedesign()
  return decided
}

/** Marks `<html>` with `data-redesign` when the gate is open. index.tsx calls it before render. */
export function applyRedesignGate(root: HTMLElement = document.documentElement): void {
  root.toggleAttribute(REDESIGN_ATTRIBUTE, redesignShown())
}
