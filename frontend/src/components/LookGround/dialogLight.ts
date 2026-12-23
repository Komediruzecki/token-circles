/**
 * Prototype only: a dialog opens from the thing you tapped, and the light narrows toward it.
 *
 * One watcher for the page. It remembers where the last tap (or Enter on a focused control) was;
 * when a dialog appears it grows from that point (transform and opacity only), the scrim's light
 * is centred on it (--dlg-x and --dlg-y, look-surfaces.css), and the ground narrows its light to it
 * (tc:focus, LookGround). A drawer that already slides in from an edge keeps its own slide.
 */
const DIALOGS = '[role="dialog"],[role="alertdialog"]'

function isOpen(d: Element): boolean {
  const r = d.getBoundingClientRect()
  if (r.width < 2 || r.height < 2) return false
  let e: Element | null = d
  for (let i = 0; e && i < 8; i++, e = e.parentElement) {
    const s = window.getComputedStyle(e)
    if (s.display === 'none' || s.visibility === 'hidden') return false
    // A closed overlay that is still mounted: see-through and not taking taps.
    if (s.opacity === '0' && s.pointerEvents === 'none') return false
  }
  return true
}

export function installDialogLight(): () => void {
  const root = document.documentElement
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
  let tapX = window.innerWidth / 2
  let tapY = window.innerHeight / 2
  let tapAt = -Infinity
  let open = new Set<Element>()
  let raf = 0
  let late = 0

  const onDown = (e: PointerEvent) => {
    tapX = e.clientX
    tapY = e.clientY
    tapAt = window.performance.now()
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    const a = document.activeElement
    if (!(a instanceof HTMLElement)) return
    const r = a.getBoundingClientRect()
    tapX = r.left + r.width / 2
    tapY = r.top + r.height / 2
    // A dialog opened from the keyboard appears at once: no animation on a keyboard action.
    tapAt = -Infinity
  }

  const arrive = (d: HTMLElement) => {
    const r = d.getBoundingClientRect()
    const cx = r.left + r.width / 2
    const cy = r.top + r.height / 2
    root.style.setProperty('--dlg-x', `${Math.round(cx)}px`)
    root.style.setProperty('--dlg-y', `${Math.round(cy)}px`)
    window.dispatchEvent(
      new CustomEvent('tc:focus', {
        detail: { x: cx / window.innerWidth, y: cy / window.innerHeight, on: true },
      })
    )
    if (!root.hasAttribute('data-look') || reduce.matches || typeof d.animate !== 'function') return
    if (window.performance.now() - tapAt > 900) return
    // A drawer pinned to an edge already slides; it keeps that.
    const edge =
      (r.right >= window.innerWidth - 1 || r.left <= 1) && r.height >= window.innerHeight - 2
    if (edge) return
    const ox = Math.max(-40, Math.min(r.width + 40, tapX - r.left))
    const oy = Math.max(-40, Math.min(r.height + 40, tapY - r.top))
    d.animate(
      [
        { transformOrigin: `${ox}px ${oy}px`, transform: 'scale(0.9)', opacity: 0 },
        { transformOrigin: `${ox}px ${oy}px`, transform: 'scale(1)', opacity: 1, offset: 1 },
      ],
      { duration: 300, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }
    )
  }
  const leaveAll = () => {
    window.dispatchEvent(new CustomEvent('tc:focus', { detail: { x: 0.5, y: 0.5, on: false } }))
  }

  const scan = () => {
    raf = 0
    const now = new Set<Element>()
    for (const d of document.querySelectorAll(DIALOGS)) if (isOpen(d)) now.add(d)
    for (const d of now) if (!open.has(d) && d instanceof HTMLElement) arrive(d)
    if (open.size && !now.size) leaveAll()
    open = now
    // The look switch steps aside while a dialog or panel is open (LookSwitch.module.css).
    root.toggleAttribute('data-dialog-open', open.size > 0)
  }
  const schedule = () => {
    if (!raf) raf = requestAnimationFrame(scan)
    // Some overlays fade their opacity in after the class flips: look once more a moment later.
    window.clearTimeout(late)
    late = window.setTimeout(() => {
      if (!raf) raf = requestAnimationFrame(scan)
    }, 140)
  }

  const mo = new MutationObserver(schedule)
  mo.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'hidden', 'aria-hidden', 'open'],
  })
  window.addEventListener('pointerdown', onDown, { capture: true, passive: true })
  window.addEventListener('keydown', onKey, { capture: true })
  return () => {
    mo.disconnect()
    window.removeEventListener('pointerdown', onDown, { capture: true })
    window.removeEventListener('keydown', onKey, { capture: true })
    if (raf) cancelAnimationFrame(raf)
    window.clearTimeout(late)
  }
}
