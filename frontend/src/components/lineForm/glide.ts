/**
 * A sheet is as high as what is in it, and goes up and down as things open and shut in it (FormDialog.tsx).
 *
 * Its new height is there at once, and then everything in it goes there from where it stood: the ground
 * stretches, the head and the questions go with its top, the foot with its bottom. So on a phone the buttons
 * stand still and the top rises; on a PC the questions stand still and the foot goes down. It takes the time
 * and the curve the questions below an open one take (lines.ts), so all of it is one movement.
 */
import { MOVE, reducedMotion } from '../../core/motion'

export interface SheetParts {
  ground: HTMLElement
  head: HTMLElement
  body: HTMLElement
  foot: HTMLElement
}

/** How far down something is drawn from its place while it is on its way there. */
const shiftOf = (el: Element): number => {
  const { transform } = window.getComputedStyle(el)
  return transform === '' || transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m42
}

const down = (by: number) => `translateY(${String(by)}px)`

export function glide(sheet: HTMLElement, parts: () => SheetParts): () => void {
  if (typeof ResizeObserver === 'undefined' || typeof sheet.animate !== 'function') return () => {}
  const place = () => ({ top: sheet.offsetTop, bottom: sheet.offsetTop + sheet.offsetHeight })
  let was: ReturnType<typeof place> | undefined
  let moving: Animation[] = []

  const move = () => {
    const before = was
    const now = place()
    was = now
    if (!before || reducedMotion()) return
    const { ground, head, body, foot } = parts()
    // Where they are drawn now, on their way from the change before this one too.
    const top = before.top + shiftOf(head) - now.top
    const bottom = before.bottom + shiftOf(foot) - now.bottom
    for (const one of moving) one.cancel()
    moving = []
    const height = now.bottom - now.top
    const more = top - bottom
    if (more === 0 || height <= 0) return
    const go = (el: HTMLElement, from: Keyframe, to: Keyframe) => {
      moving.push(el.animate([from, to], MOVE.slide))
    }
    const part = String((height - more) / height)
    go(ground, { transform: `${down(top)} scaleY(${part})` }, { transform: 'none' })
    if (top !== 0) go(head, { transform: down(top) }, { transform: 'none' })
    if (bottom !== 0) go(foot, { transform: down(bottom) }, { transform: 'none' })
    // What is new in it comes into sight above the foot, not through it.
    go(
      body,
      { transform: down(top), clipPath: `inset(0 0 ${String(Math.max(0, more))}px)` },
      { transform: 'none', clipPath: 'inset(0 0 0)' }
    )
  }

  const watch = new ResizeObserver(move)
  watch.observe(sheet)
  // The keyboard came or went, or the window was turned: the sheet stands in its new place at once.
  const stand = () => {
    was = place()
  }
  const windows = [window, window.visualViewport]
  for (const one of windows) one?.addEventListener('resize', stand)
  return () => {
    watch.disconnect()
    for (const one of windows) one?.removeEventListener('resize', stand)
  }
}
