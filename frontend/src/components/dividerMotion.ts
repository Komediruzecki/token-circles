/**
 * Prototype only: the motion of the line that opens a section (OrbitalDivider, MonthLine).
 *
 * The line is one gentle arc, y(t) = Y0 - 4·BOW·t(1-t) in a box 24 px high, so the markup, the CSS
 * and the travellers agree on where it runs. When a line first comes into view it draws, its tokens
 * slide to their places, and the look's traveller runs it once and ends in a glint: a shooting star
 * under Dusk, an ice-blue comet under Dark, a struck coin that rolls and settles under the Patinas.
 * Afterwards, about every 20 s, one line in view may run its traveller again, never two at once.
 * Every move is transform and opacity through the Web Animations API, and none under reduced motion.
 */
export const LINE_Y0 = 15
export const LINE_BOW = 9

export type TravellerKind = 'star' | 'comet' | 'coin' | 'spark'

export function travellerKind(): TravellerKind {
  const look = document.documentElement.getAttribute('data-look')
  if (look === 'dusk') return 'star'
  // Under the Patinas a spark of the metal runs the line and goes out in the resting coin.
  if (look === 'patina' || look === 'patina-light') return 'spark'
  return 'comet'
}

export function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** A point on the arc: x and y in px inside the line's box, and the tangent's angle in radians. */
export function curveAt(t: number, width: number): { x: number; y: number; a: number } {
  const y = LINE_Y0 - 4 * LINE_BOW * t * (1 - t)
  const dy = -4 * LINE_BOW * (1 - 2 * t)
  return { x: t * width, y, a: Math.atan2(dy, Math.max(width, 1)) }
}

const COIN_R = 5

/** The traveller's markup: a head with a tail behind it, or a small coin. */
function makeTraveller(kind: TravellerKind): HTMLElement {
  const el = document.createElement('span')
  el.className = 'tc-traveller'
  el.dataset.kind = kind
  el.setAttribute('aria-hidden', 'true')
  if (kind === 'coin') {
    el.innerHTML =
      '<span class="tc-traveller-coin"><span class="tc-traveller-mark"></span></span><span class="tc-traveller-shine"></span>'
  } else {
    el.innerHTML = '<span class="tc-traveller-tail"></span><span class="tc-traveller-head"></span>'
  }
  return el
}

function glintAt(line: HTMLElement, x: number, y: number) {
  const g = document.createElement('span')
  g.className = 'tc-glint'
  g.setAttribute('aria-hidden', 'true')
  g.style.left = `${x}px`
  g.style.top = `${y}px`
  line.appendChild(g)
  const a = g.animate(
    [
      { transform: 'translate(-50%, -50%) scale(0.2) rotate(0deg)', opacity: 0 },
      { transform: 'translate(-50%, -50%) scale(1) rotate(20deg)', opacity: 1, offset: 0.35 },
      { transform: 'translate(-50%, -50%) scale(0.5) rotate(45deg)', opacity: 0 },
    ],
    { duration: 520, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }
  )
  a.onfinish = () => {
    g.remove()
  }
  a.oncancel = () => {
    g.remove()
  }
}

export interface RunOptions {
  from?: number
  to?: number
  duration?: number
  /** Leave the traveller at its end (the month line's coin at today) instead of a glint. */
  stay?: boolean
  delay?: number
}

let running: Animation | null = null

/** Runs the look's traveller along the line once. Returns null when nothing may move now. */
export function runTraveller(line: HTMLElement, opts: RunOptions = {}): Animation | null {
  if (reducedMotion() || document.hidden || typeof line.animate !== 'function') return null
  if (running && !opts.stay) return null
  const width = line.clientWidth
  if (width < 40) return null
  const kind = travellerKind()
  const from = opts.from ?? 0
  const to = opts.to ?? 1
  const el = makeTraveller(kind)
  line.appendChild(el)
  const steps = 28
  const frames: Keyframe[] = []
  for (let i = 0; i <= steps; i++) {
    const t = from + ((to - from) * i) / steps
    const p = curveAt(t, width)
    // A coin rests on the line: its centre stands one radius off it, square to the tangent.
    const lift = kind === 'coin' ? ` translate(0px, ${-COIN_R}px)` : ''
    const fade =
      kind === 'coin'
        ? Math.min(1, i / 2)
        : Math.min(1, i / 4) * (!opts.stay && i > steps - 3 ? 0.4 : 1)
    frames.push({
      transform: `translate(${p.x.toFixed(2)}px, ${p.y.toFixed(2)}px) rotate(${p.a.toFixed(4)}rad)${lift}`,
      opacity: fade,
      offset: i / steps,
    })
  }
  const duration = opts.duration ?? (kind === 'coin' ? 1100 : 900)
  const easing =
    kind === 'coin' ? 'cubic-bezier(0.25, 0.8, 0.3, 1)' : 'cubic-bezier(0.55, 0, 0.25, 1)'
  const timing: KeyframeAnimationOptions = {
    duration,
    delay: opts.delay ?? 0,
    easing,
    // It holds its first frame (unseen) through the delay; a coin holds its place while it
    // settles, and a star or comet is gone when it ends.
    fill: opts.stay || kind === 'coin' ? 'both' : 'backwards',
  }
  const anim = el.animate(frames, timing)
  // The face turns by the distance covered over its radius, on the same clock: it rolls, never slides.
  const face = el.querySelector<HTMLElement>('.tc-traveller-coin')
  const roll = ((to - from) * width) / COIN_R
  const faceAnim = face?.animate(
    [{ transform: 'rotate(0rad)' }, { transform: `rotate(${roll}rad)` }],
    {
      ...timing,
      fill: 'forwards',
    }
  )
  if (!opts.stay) running = anim
  const end = curveAt(to, width)
  anim.onfinish = () => {
    if (running === anim) running = null
    if (opts.stay) return
    if (kind === 'coin' && face) {
      // The coin settles: a short rock about where it stopped, then it lies still.
      faceAnim?.commitStyles()
      const settle = face.animate(
        [
          { transform: `rotate(${roll}rad)` },
          { transform: `rotate(${roll - 0.55}rad)`, offset: 0.35 },
          { transform: `rotate(${roll + 0.2}rad)`, offset: 0.7 },
          { transform: `rotate(${roll}rad)` },
        ],
        { duration: 560, easing: 'cubic-bezier(0.33, 0, 0.2, 1)', fill: 'forwards' }
      )
      settle.onfinish = () => {
        glintAt(line, end.x, end.y - COIN_R)
        el.animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: 280,
          delay: 160,
          fill: 'forwards',
        }).onfinish = () => {
          el.remove()
        }
      }
    } else {
      glintAt(line, end.x, end.y)
      el.remove()
    }
  }
  anim.oncancel = () => {
    if (running === anim) running = null
    el.remove()
  }
  return anim
}

// ---- Reveal on first sight, and the slow re-run -------------------------------------------------

interface Watched {
  line: HTMLElement
  rerun: boolean
  onReveal: () => void
  /** Back to the undrawn state, for the switcher's replay. */
  onReset?: () => void
}

const watched = new Map<Element, Watched>()
const inView = new Set<Element>()
let observer: IntersectionObserver | null = null
let timer = 0
let replayHooked = false
// Lines are armed once the page's layout has settled (tc:settled from a page, or a moment after
// the first line mounts), so none plays while the page is still filling in.
let armed = false
let armTimer = 0
const arm = () => {
  if (armed) return
  armed = true
  window.clearTimeout(armTimer)
  armTimer = 0
  // Look again at every line: one already inside the window plays now.
  for (const el of watched.keys()) {
    observer?.unobserve(el)
    observer?.observe(el)
  }
}

/** The switcher's replay: lines in view go back undrawn and draw again on the next frames. */
function replay() {
  for (const [el, w] of watched) {
    if (!inView.has(el) || !w.onReset) continue
    w.onReset()
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        w.onReveal()
      })
    )
  }
}

function tick() {
  timer = window.setTimeout(tick, 18000 + Math.random() * 5000)
  if (document.hidden || reducedMotion() || running) return
  const pool = [...inView].map((e) => watched.get(e)).filter((w): w is Watched => !!w?.rerun)
  if (!pool.length) return
  const w = pool[Math.floor(Math.random() * pool.length)]!
  runTraveller(w.line)
}

/**
 * Watches a divider: calls onReveal once when it comes into view (at once when it already is, or
 * when the browser has no IntersectionObserver), and lets it take part in the slow re-run.
 */
export function watchDivider(root: Element, w: Watched): () => void {
  watched.set(root, w)
  if (typeof IntersectionObserver === 'undefined') {
    w.onReveal()
  } else {
    observer ??= new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const it = watched.get(e.target)
          if (!it) continue
          if (e.isIntersecting) {
            inView.add(e.target)
            if (armed) it.onReveal()
          } else {
            inView.delete(e.target)
          }
        }
      },
      // It plays when it is 15% of the window inside it.
      { rootMargin: '0px 0px -15% 0px', threshold: 0 }
    )
    observer.observe(root)
  }
  if (!timer) timer = window.setTimeout(tick, 20000)
  if (!replayHooked) {
    replayHooked = true
    window.addEventListener('tc:replay', replay)
    window.addEventListener('tc:settled', arm)
  }
  // A new page's lines arm a moment after it mounts, unless the page says it settled sooner.
  if (!armed && !armTimer) armTimer = window.setTimeout(arm, 1800)
  return () => {
    watched.delete(root)
    inView.delete(root)
    observer?.unobserve(root)
    if (!watched.size) {
      if (timer) window.clearTimeout(timer)
      timer = 0
      // The page is gone: the next page's lines wait for it to settle again.
      armed = false
      window.clearTimeout(armTimer)
      armTimer = 0
    }
  }
}
