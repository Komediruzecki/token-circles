/**
 * The redesign gate: one switch for the Orbit rail and type v2 (brand redesign, phase one).
 *
 * The deployed dev build and PR previews show the redesign; production, `pnpm dev`, the E2E
 * server and vitest keep today's sidebar and type, so the suite and every release pre-flight keep
 * testing what prod ships. The rules, in order:
 *
 * 1. Production build (`MODE === 'production'`): open only when VITE_ENABLE_REDESIGN is 'true'.
 *    Nothing else is read, so prod cannot be switched from the browser.
 * 2. Any other build: localStorage.tc_redesign '1' opens it and '0' closes it. A link carrying
 *    ?redesign=1 or ?redesign=0 sets that choice first, and it stays for later loads; any other
 *    value is ignored.
 * 3. Then VITE_ENABLE_REDESIGN 'true' or 'false'.
 * 4. Then open in mode `dev` (`vite build --mode dev`), closed in every other mode.
 *
 * Read once at boot: a change needs a reload. When open, `<html>` carries `data-redesign` before
 * the app mounts, which is what the redesign's CSS keys on. A script in the page head
 * (src/redesignHead.ts) sets it first, by these rules, before the stylesheet applies; the app
 * still asks only here, and src/__tests__/redesignHead.test.ts holds the two to the same answer.
 *
 * Opening the gate for everyone is one commit: it removes this module, its callers, its names
 * (redesignNames.ts) and the head script.
 */
import { REDESIGN_ATTRIBUTE, REDESIGN_STORAGE_KEY } from './redesignNames'

export { REDESIGN_ATTRIBUTE, REDESIGN_STORAGE_KEY }

/**
 * Whether the gate can open in this build at all: in any mode but production, and in a production
 * build only with VITE_ENABLE_REDESIGN=true (rule 1). A constant, spelled out as decideRedesign's
 * reads are, so a build folds it and drops what sits behind it: App's column for the rail, with
 * the boundary and the failed column in it, is written behind this, since `redesignShown()` is a
 * call that nothing inlines. scripts/check-production-entry.mjs fails a production build with the
 * gate closed whose entry still holds that column.
 */
export const REDESIGN_CAN_OPEN: boolean =
  import.meta.env.MODE !== 'production' || import.meta.env.VITE_ENABLE_REDESIGN === 'true'

function storedChoice(): string | null {
  try {
    return localStorage.getItem(REDESIGN_STORAGE_KEY)
  } catch {
    // Storage can be blocked (privacy settings, sandboxed frames): fall through to the build.
    return null
  }
}

/** A link's ?redesign=1 or ?redesign=0, stored so that later loads keep it. Anything else: null. */
function linkChoice(): string | null {
  const value = new URLSearchParams(window.location.search).get('redesign')
  if (value !== '1' && value !== '0') return null
  try {
    localStorage.setItem(REDESIGN_STORAGE_KEY, value)
  } catch {
    // Storage can be blocked: the link still decides this load.
  }
  return value
}

/** The four rules, read now. Exported for the tests; the app calls `redesignShown()`. */
export function decideRedesign(): boolean {
  // Each read is spelled out as `import.meta.env.X`, so Vite replaces it with the build's value
  // and the production build folds rule 1 to a constant and drops the rest. Taking
  // `import.meta.env` into a variable instead inlines the whole env object and keeps the
  // localStorage read in the production bundle, unreachable but shipped.
  if (import.meta.env.MODE === 'production') return import.meta.env.VITE_ENABLE_REDESIGN === 'true'
  const stored = linkChoice() ?? storedChoice()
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
