/**
 * A dialog and the light: the ground narrows its light toward the dialog on top, the dimmed page
 * keeps some light at the same place (--dialog-x and --dialog-y, .tc-scrim), and a dialog opened with
 * a tap grows from where the tap was. A drawer that slides in from an edge keeps its own slide, and
 * one opened from the keyboard is there at once.
 *
 * Which dialog is on top is utils/dialogFocus.ts's to say; it reaches here through core/ground.ts.
 */
import { EASE } from '../../core/motion'
import { reducedMotion } from '../dividerMotion'
import type { GroundInput } from './groundLoop'

/** A dialog grows from a tap this recent. */
const FROM_TAP_MS = 900

const within = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

/** Down the whole height at one side of the window, or just outside it on its way in. */
const atEdge = (r: DOMRect) =>
  (r.right >= window.innerWidth - 1 || r.left <= 1) && r.height >= window.innerHeight - 2

function growFrom(dialog: HTMLElement, r: DOMRect, x: number, y: number): void {
  const transformOrigin = `${within(x - r.left, -40, r.width + 40)}px ${within(y - r.top, -40, r.height + 40)}px`
  // Solid from its second frame: see-through any longer, the page's words showed between its own.
  dialog.animate(
    [
      { transformOrigin, transform: 'scale(0.9)', opacity: 0 },
      { opacity: 1, offset: 0.2 },
      { transformOrigin, transform: 'scale(1)', opacity: 1 },
    ],
    { duration: 300, easing: EASE.standard }
  )
}

export function watchDialogs(narrow: (focus: NonNullable<GroundInput['focus']>) => void): {
  dialog: (dialog: HTMLElement | null, opening: boolean) => void
  stop: () => void
} {
  const root = document.documentElement
  let open: HTMLElement | null = null
  let tap: { x: number; y: number; at: number } | null = null
  const onDown = (e: PointerEvent) => {
    tap = { x: e.clientX, y: e.clientY, at: window.performance.now() }
  }
  const onKey = () => {
    tap = null
  }
  window.addEventListener('pointerdown', onDown, { capture: true, passive: true })
  window.addEventListener('keydown', onKey, { capture: true })

  return {
    dialog: (dialog, opening) => {
      if (dialog === open) return
      open = dialog
      if (!dialog) {
        narrow({ x: 0.5, y: 0.5, on: false })
        return
      }
      const r = dialog.getBoundingClientRect()
      const x = within(r.left + r.width / 2, 0, window.innerWidth)
      const y = within(r.top + r.height / 2, 0, window.innerHeight)
      root.style.setProperty('--dialog-x', `${Math.round(x)}px`)
      root.style.setProperty('--dialog-y', `${Math.round(y)}px`)
      narrow({ x: x / window.innerWidth, y: y / window.innerHeight, on: true })
      // One that is back on top, as the one over it shut, was there all along.
      if (!opening) return
      if (!tap || window.performance.now() - tap.at > FROM_TAP_MS) return
      if (reducedMotion() || typeof dialog.animate !== 'function' || atEdge(r)) return
      growFrom(dialog, r, tap.x, tap.y)
    },
    stop: () => {
      window.removeEventListener('pointerdown', onDown, { capture: true })
      window.removeEventListener('keydown', onKey, { capture: true })
      root.style.removeProperty('--dialog-x')
      root.style.removeProperty('--dialog-y')
    },
  }
}
