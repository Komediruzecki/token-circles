/**
 * How the strings of a chart move (stringLayout.ts). A chart draws once, the first time it is seen: the
 * theme's light goes along the line and each string rises as it passes. A point that is tapped, or
 * that the pointer comes to, has its strings plucked, and then they rest. Nothing repeats, and under
 * reduced motion a chart simply stands there.
 */
import { onCleanup, onMount } from 'solid-js'
import { EASE, MOVE, reducedMotion } from '../../core/motion'
import styles from './charts.module.css'
import type { ChartString } from './stringLayout'

const NS = 'http://www.w3.org/2000/svg'
const DRAW_MS = 900
/** The lit part comes up after the string under it. */
const LIT_AFTER = 180

const canMove = (el: Element | undefined): el is SVGSVGElement =>
  el !== undefined && typeof el.animate === 'function' && !reducedMotion() && !document.hidden

/** The light goes along a line, and the line is drawn behind it. */
function drawLine(svg: SVGSVGElement, line: SVGPathElement): void {
  if (typeof line.getTotalLength !== 'function') return
  const length = line.getTotalLength()
  if (length === 0) return
  line.animate(
    [
      { strokeDasharray: `${length}`, strokeDashoffset: length },
      { strokeDasharray: `${length}`, strokeDashoffset: 0 },
    ],
    { duration: DRAW_MS, easing: 'linear' }
  )
  const head = document.createElementNS(NS, 'circle')
  head.setAttribute('r', '2.6')
  head.setAttribute('class', styles.lineLight!)
  svg.append(head)
  const steps = 40
  const run = head.animate(
    Array.from({ length: steps + 1 }, (_, i) => {
      const p = line.getPointAtLength((length * i) / steps)
      return { transform: `translate(${p.x}px, ${p.y}px)`, opacity: i === 0 ? 0 : 1 }
    }),
    { duration: DRAW_MS, easing: 'linear' }
  )
  run.onfinish = run.oncancel = () => {
    head.remove()
  }
}

/** Draws the chart: every `[data-string]`, the line marked `[data-string-line]`, and what fades in. */
export function drawStrings(svg: SVGSVGElement | undefined): void {
  if (!canMove(svg)) return
  const line = svg.querySelector<SVGPathElement>('[data-string-line]')
  if (line) drawLine(svg, line)
  for (const el of svg.querySelectorAll<SVGElement>('[data-string]')) {
    const late = el.dataset.lit === 'true' ? LIT_AFTER : 0
    el.animate([{ transform: 'scaleY(0)' }, { transform: 'none' }], {
      ...{ duration: MOVE.open.duration, easing: MOVE.open.easing },
      delay: Number(el.dataset.string) * DRAW_MS * 0.9 + late,
      fill: 'backwards',
    })
  }
  for (const el of svg.querySelectorAll<SVGElement>('[data-string-after]'))
    el.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 200,
      delay: DRAW_MS,
      easing: EASE.standard,
      fill: 'backwards',
    })
}

/** How far to each side a plucked string goes, in turn, as a share of its first swing. */
const SWING = [1, -0.8, 0.6, -0.42, 0.28, -0.17, 0.09, 0.01]
const SWING_PX = 7

/** Plucks the strings of one point, the first of them first. */
export function pluckStrings(
  svg: SVGSVGElement | undefined,
  strings: readonly ChartString[],
  index: number
): void {
  if (!canMove(svg)) return
  const before = svg.querySelector('[data-string-line]')
  strings
    .filter((s) => s.index === index && s.kind !== 'spent')
    .forEach((s, k) => {
      const swing = document.createElementNS(NS, 'path')
      const low = s.kind === 'hung' ? (s.top + s.bottom) / 2 : s.bottom
      swing.setAttribute(
        'd',
        `M${s.x} ${s.top}Q${s.x + SWING_PX} ${(s.top + low) / 2} ${s.x} ${low}`
      )
      swing.setAttribute(
        'class',
        `${styles.swing} ${s.kind === 'short' ? styles.swingShort : s.kind === 'below' ? styles.swingBelow : ''}`
      )
      swing.setAttribute('vector-effect', 'non-scaling-stroke')
      swing.setAttribute('aria-hidden', 'true')
      swing.style.transformOrigin = `${s.x}px 0`
      svg.insertBefore(swing, before?.parentNode === svg ? before : null)
      const run = swing.animate(
        SWING.map((x) => ({ transform: `scaleX(${x})` })),
        { duration: MOVE.turn.duration, delay: k * 14, easing: 'ease-in-out', fill: 'backwards' }
      )
      run.onfinish = run.oncancel = () => {
        swing.remove()
      }
    })
}

/**
 * Runs `draw` the first time the element is on screen. Until then nobody sees it, so it stands drawn: a
 * page that is printed, or a browser that cannot tell, has the whole chart.
 */
export function onFirstSeen(el: () => Element | undefined, draw: () => void): void {
  onMount(() => {
    const target = el()
    if (!target || typeof IntersectionObserver === 'undefined') return
    const seen = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      seen.disconnect()
      draw()
    })
    seen.observe(target)
    onCleanup(() => {
      seen.disconnect()
    })
  })
}
