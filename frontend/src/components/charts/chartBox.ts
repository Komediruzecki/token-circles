/**
 * A chart that fills the height its card has to give.
 *
 * The redesigned cards stretch to the tallest card in their row. A chart drawn at a fixed aspect
 * ratio then sits in a band of empty card on a tablet or a desktop, which is what the Retirement
 * projection did beside its long assumptions form. `createChartBox` measures the box the chart
 * may use and hands back a drawing size, one SVG unit per CSS pixel, so 12-unit text is 12 px on
 * every screen.
 *
 * No resize loop: the box (`chartBoxClass`) takes its height from the card, never from the chart.
 * The SVG inside is positioned absolutely, so drawing it taller cannot make the box taller, and
 * the box's own floor comes from CSS (a padding ratio on its width, narrower boxes by a container
 * query), not from a measurement. The observer only ever reads. The CSS floor and `WIDE_FIT` /
 * `NARROW_FIT` carry the same numbers; chartBox.test.ts reads the stylesheet to keep them equal.
 */
import { createSignal, onCleanup } from 'solid-js'
import styles from './charts.module.css'
import type { JSX } from 'solid-js'

export interface ChartFit {
  /** The drawing's height as a share of its width, at least: the readable floor. */
  minRatio: number
  /** Never shorter than this many pixels, whatever the width. */
  minPx: number
  /** Never taller than this share of the width... */
  maxRatio: number
  /** ...nor than this many pixels: a chart does not need a whole tall screen. */
  maxPx: number
}

/** Wide cards: the old 680 x 264 drawing as the floor, and room to grow into a tall card. */
export const WIDE_FIT: ChartFit = { minRatio: 0.39, minPx: 220, maxRatio: 0.95, maxPx: 560 }
/** Phone-width boxes: taller than wide cards so a 12 px label still has rows to sit in. */
export const NARROW_FIT: ChartFit = { minRatio: 0.85, minPx: 220, maxRatio: 1.05, maxPx: 420 }
/** Below this box width a chart draws its narrow layout. */
export const NARROW_BELOW = 460

export function fitFor(width: number): ChartFit {
  return width < NARROW_BELOW ? NARROW_FIT : WIDE_FIT
}

/**
 * The height to draw at, given the box's width and the height the card left it. Pure, so the
 * limits are tested without a browser.
 */
export function fitChartHeight(width: number, available: number, fit: ChartFit = fitFor(width)) {
  const floor = Math.max(fit.minPx, Math.round(width * fit.minRatio))
  const ceiling = Math.max(floor, Math.min(fit.maxPx, Math.round(width * fit.maxRatio)))
  if (!Number.isFinite(available) || available <= 0) return floor
  return Math.min(ceiling, Math.max(floor, Math.round(available)))
}

export interface ChartBox {
  /** Bind to the element carrying `chartBoxClass`. */
  ref: (el: HTMLElement) => void
  /** The drawing's width in px (the fallback until the box has been measured). */
  width: () => number
  /** The drawing's height in px, from `fitChartHeight`. */
  height: () => number
  /** Whether the box is narrow enough for the phone layout. */
  narrow: () => boolean
  /** Style for the drawing's frame: its height, centred in a box taller than the cap. */
  frameStyle: () => JSX.CSSProperties
}

export const chartBoxClass = styles.box
export const chartBoxFrameClass = styles.boxFrame

export function createChartBox(fallback = { width: 680, height: 264 }): ChartBox {
  const [size, setSize] = createSignal({ w: fallback.width, h: 0 })
  let ro: ResizeObserver | null = null

  const ref = (el: HTMLElement) => {
    ro?.disconnect()
    const read = () => {
      // Floored, so the drawing is never wider than its box and 12-unit text never draws under 12 px.
      const w = Math.floor(el.getBoundingClientRect().width)
      const h = Math.round(el.clientHeight)
      if (w <= 0) return
      const prev = size()
      // Sub-pixel jitter is not a resize.
      if (Math.abs(prev.w - w) < 1 && Math.abs(prev.h - h) < 1) return
      setSize({ w, h })
    }
    read()
    if (typeof ResizeObserver === 'undefined') return
    ro = new ResizeObserver(read)
    ro.observe(el)
  }
  onCleanup(() => ro?.disconnect())

  const width = () => size().w
  const height = () => (size().h > 0 ? fitChartHeight(size().w, size().h) : fallback.height)
  const narrow = () => size().w < NARROW_BELOW

  return {
    ref,
    width,
    height,
    narrow,
    frameStyle: () => {
      const free = size().h - height()
      return {
        height: `${height()}px`,
        top: `${Math.max(0, Math.round(free / 2))}px`,
      }
    },
  }
}
