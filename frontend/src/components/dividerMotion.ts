/**
 * The motion of the line that opens a section (OrbitalDivider, the Dashboard's MonthLine).
 *
 * The line is one gentle arc, y(t) = Y0 - 4·BOW·t(1-t) in a box 24 px high, so the markup, the
 * styles and what runs along it agree on where it is. When a line first comes into view it draws,
 * and a spark of the theme's light runs along it once and goes out in a glint: a shooting star in
 * Dusk, a comet in Dark, a spark in the Patinas (styles/lines.css, --runner-*). After
 * that, about every 20 s, one line in view sends its spark again, never two at once and never on a
 * page nobody looks at. Every move is transform and opacity, and none under reduced motion.
 */
import { EASE, reducedMotion } from '../core/motion'

export const LINE_Y0 = 15
export const LINE_BOW = 9
/** The same arc as a path, in a viewBox of 1000 by 24. */
export const LINE_PATH = `M0,${LINE_Y0} Q500,${LINE_Y0 - 2 * LINE_BOW} 1000,${LINE_Y0}`
/** A line narrower than this is left out (OrbitalDivider.module.css), and nothing runs along it. */
export const LINE_MIN = 64

const RUN_MS = 900
/** A line plays once it is this far inside the window. */
const INSIDE = '0px 0px -15% 0px'
/** Lines wait for their page to settle: until `settleLines`, or this long after the first one. */
const SETTLED_MS = 1800
/** The light's tail is straight and its line bends: longer than this part of the line, it leaves it. */
const TAIL_PART = 0.15
const AGAIN_MS = 18_000
const AGAIN_SPREAD_MS = 5000

export { reducedMotion }

/** A point on the arc: x and y in px inside the line's box, and the tangent's angle in radians. */
export function curveAt(t: number, width: number): { x: number; y: number; a: number } {
  const y = LINE_Y0 - 4 * LINE_BOW * t * (1 - t)
  const dy = -4 * LINE_BOW * (1 - 2 * t)
  return { x: t * width, y, a: Math.atan2(dy, Math.max(width, 1)) }
}

function piece(className: string, ...parts: HTMLElement[]): HTMLElement {
  const el = document.createElement('span')
  el.className = className
  el.setAttribute('aria-hidden', 'true')
  el.append(...parts)
  return el
}

function removeAfter(animation: Animation, el: HTMLElement, then?: () => void): void {
  animation.onfinish = () => {
    el.remove()
    then?.()
  }
  animation.oncancel = () => {
    el.remove()
  }
}

function glintAt(line: HTMLElement, x: number, y: number): void {
  const glint = piece('tc-glint')
  glint.style.left = `${x}px`
  glint.style.top = `${y}px`
  line.appendChild(glint)
  const fade = glint.animate(
    [
      { transform: 'translate(-50%, -50%) scale(0.2) rotate(0deg)', opacity: 0 },
      { transform: 'translate(-50%, -50%) scale(1) rotate(20deg)', opacity: 1, offset: 0.35 },
      { transform: 'translate(-50%, -50%) scale(0.5) rotate(45deg)', opacity: 0 },
    ],
    { duration: 520, easing: EASE.standard }
  )
  removeAfter(fade, glint)
}

let running: Animation | null = null

/** Sends the theme's spark along the line to `to` (0 to 1), unless nothing may move now. */
export function runAlong(line: HTMLElement, to: number, delay = 0): void {
  if (running || reducedMotion() || document.hidden || typeof line.animate !== 'function') return
  const width = line.clientWidth
  if (width < LINE_MIN) return
  const tail = piece('tc-traveller-tail')
  tail.style.maxWidth = `${Math.round(width * TAIL_PART)}px`
  const spark = piece('tc-traveller', tail, piece('tc-traveller-head'))
  line.appendChild(spark)
  const steps = 28
  const frames = Array.from({ length: steps + 1 }, (_, i): Keyframe => {
    const p = curveAt((to * i) / steps, width)
    return {
      transform: `translate(${p.x.toFixed(2)}px, ${p.y.toFixed(2)}px) rotate(${p.a.toFixed(4)}rad)`,
      opacity: Math.min(1, i / 4) * (i > steps - 3 ? 0.4 : 1),
      offset: i / steps,
    }
  })
  const run = spark.animate(frames, {
    duration: RUN_MS,
    delay,
    easing: EASE.travel,
    // Unseen at its start through the delay, and gone when it ends.
    fill: 'backwards',
  })
  running = run
  const end = curveAt(to, width)
  removeAfter(run, spark, () => {
    glintAt(line, end.x, end.y)
  })
  const over = () => {
    if (running === run) running = null
  }
  run.finished.then(over, over)
}

interface Watched {
  /** Comes into view for the first time. */
  reveal: () => void
  /** Sends its spark again now and then. */
  again?: () => void
}

const watched = new Map<Element, Watched>()
const inView = new Set<Element>()
let observer: IntersectionObserver | null = null
let againTimer = 0
let settled = false
let settleTimer = 0

/** The page has its figures and stands still: its lines in view play now. */
export function settleLines(): void {
  if (settled) return
  settled = true
  window.clearTimeout(settleTimer)
  settleTimer = 0
  for (const el of inView) watched.get(el)?.reveal()
}

function sendAgain(): void {
  againTimer = window.setTimeout(sendAgain, AGAIN_MS + Math.random() * AGAIN_SPREAD_MS)
  if (document.hidden || running) return
  const lines = [...inView].flatMap((el) => watched.get(el)?.again ?? [])
  lines[Math.floor(Math.random() * lines.length)]?.()
}

/**
 * Watches a line until the answer is called: `reveal` runs once it is in view and its page has
 * settled, at once where the browser cannot tell what is in view.
 */
export function watchLine(el: Element, line: Watched): () => void {
  let revealed = false
  const once: Watched = {
    ...line,
    reveal: () => {
      if (revealed) return
      revealed = true
      line.reveal()
    },
  }
  watched.set(el, once)
  if (typeof IntersectionObserver === 'undefined') {
    once.reveal()
  } else {
    observer ??= new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) inView.delete(entry.target)
          else {
            inView.add(entry.target)
            if (settled) watched.get(entry.target)?.reveal()
          }
        }
      },
      { rootMargin: INSIDE }
    )
    observer.observe(el)
  }
  if (!againTimer) againTimer = window.setTimeout(sendAgain, AGAIN_MS)
  if (!settled && !settleTimer) settleTimer = window.setTimeout(settleLines, SETTLED_MS)
  return () => {
    watched.delete(el)
    inView.delete(el)
    observer?.unobserve(el)
    if (watched.size > 0) return
    // The page is gone, and the next page's lines wait for it to settle.
    window.clearTimeout(againTimer)
    window.clearTimeout(settleTimer)
    againTimer = 0
    settleTimer = 0
    settled = false
  }
}
