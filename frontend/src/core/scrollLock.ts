/**
 * Hold the document still while a full-screen layer covers it.
 *
 * The document is this app's scroller: <body> grows with the page, and a fixed layer on top of it
 * does not stop a wheel or a finger moving on that layer from scrolling the page underneath. On an
 * iPhone that scroll also collapses Safari's toolbars, and the page shows in the gap.
 *
 * `overflow: hidden` on <html> stops the user's scrolling and keeps `scrollY` where it was, so
 * releasing the lock leaves the page at the same place. iOS Safari honours it on the root since
 * iOS 16.
 *
 * Active locks are counted so overlapping layers (for example the setup wizard and the phone
 * drawer) released in any order keep the document locked until the last holder releases, and each
 * release function is idempotent.
 */
let activeLocks = 0
let savedOverflow = ''

export function lockDocumentScroll(): () => void {
  const root = document.documentElement
  if (activeLocks === 0) {
    savedOverflow = root.style.overflow
    root.style.overflow = 'hidden'
  }
  activeLocks += 1
  let released = false
  return () => {
    if (released) return
    released = true
    activeLocks = Math.max(0, activeLocks - 1)
    if (activeLocks === 0) {
      root.style.overflow = savedOverflow
    }
  }
}
