/**
 * Pure scale, tick and coordinate helpers for the Dashboard's SVG charts.
 * Zero dependency on chart.js or d3.
 */
import { formatCurrency, formatWholeCurrency, getLocalCurrency } from '../../core/api'

export interface NiceScale {
  min: number
  max: number
  step: number
  ticks: number[]
  /** True when the domain starts at or spans zero (only zero-based axes allow an area fill). */
  zeroBased: boolean
}

export interface NiceScaleOptions {
  /** Force zero into the domain (default true for bars, false for tight net-worth lines). */
  includeZero?: boolean
  /** Approximate number of tick steps (default 4). */
  targetTicks?: number
}

function niceStep(rawStep: number): number {
  if (!Number.isFinite(rawStep) || rawStep <= 0) return 1
  const exponent = Math.floor(Math.log10(rawStep))
  const fraction = rawStep / 10 ** exponent
  let niceFraction: number
  if (fraction <= 1) niceFraction = 1
  else if (fraction <= 2) niceFraction = 2
  else if (fraction <= 2.5) niceFraction = 2.5
  else if (fraction <= 5) niceFraction = 5
  else niceFraction = 10
  return niceFraction * 10 ** exponent
}

/**
 * Compute human-readable axis bounds and evenly spaced tick values.
 * Handles positive, negative, mixed zero-crossing, single-value and all-zero series.
 */
export function niceScale(values: readonly number[], options: NiceScaleOptions = {}): NiceScale {
  const includeZero = options.includeZero ?? false
  const targetTicks = Math.max(2, options.targetTicks ?? 4)
  const finite = values.filter((v) => Number.isFinite(v))

  if (finite.length === 0) {
    return { min: 0, max: 100, step: 50, ticks: [0, 50, 100], zeroBased: true }
  }

  let dataMin = Math.min(...finite)
  let dataMax = Math.max(...finite)

  if (includeZero) {
    dataMin = Math.min(0, dataMin)
    dataMax = Math.max(0, dataMax)
  }

  if (dataMin === dataMax) {
    if (dataMin === 0) {
      return { min: 0, max: 100, step: 50, ticks: [0, 50, 100], zeroBased: true }
    }
    const pad = Math.abs(dataMin) * 0.2
    dataMin = includeZero && dataMin > 0 ? 0 : dataMin - pad
    dataMax = includeZero && dataMax < 0 ? 0 : dataMax + pad
  }

  const rawStep = (dataMax - dataMin) / Math.max(1, targetTicks - 1)
  const step = niceStep(rawStep)
  const min = Math.floor(dataMin / step) * step
  const max = Math.ceil(dataMax / step) * step

  const ticks: number[] = []
  const count = Math.min(20, Math.round((max - min) / step))
  for (let i = 0; i <= count; i++) {
    const raw = min + i * step
    // Avoid floating-point -0 or 0.30000000000000004 noise.
    const clean = Math.abs(raw) < step * 1e-9 ? 0 : Number(raw.toPrecision(12))
    ticks.push(clean)
  }

  // Ensure zero appears on a mixed negative/positive axis.
  if (min < 0 && max > 0 && !ticks.includes(0)) {
    ticks.push(0)
    ticks.sort((a, b) => a - b)
  }

  return {
    min,
    max,
    step,
    ticks,
    zeroBased: min === 0,
  }
}

/** Map a data value onto SVG y coordinates (top < bottom). */
export function scaleY(
  value: number,
  domainMin: number,
  domainMax: number,
  plotTop: number,
  plotBottom: number
): number {
  const span = domainMax - domainMin
  if (span === 0) return (plotTop + plotBottom) / 2
  const t = (value - domainMin) / span
  return plotBottom - t * (plotBottom - plotTop)
}

/** Map an item index onto SVG x coordinates across a plot width. */
export function scaleX(index: number, count: number, plotLeft: number, plotRight: number): number {
  if (count <= 1) return (plotLeft + plotRight) / 2
  return plotLeft + (index / (count - 1)) * (plotRight - plotLeft)
}

/** Whole-unit currency format for chart axis ticks and direct end labels (drops cents). */
export function formatAxisAmount(value: number): string {
  return formatWholeCurrency(value, getLocalCurrency())
}

/** Full-precision currency format for chart tooltips and accessible summaries. */
export function formatTooltipAmount(value: number): string {
  return formatCurrency(value, getLocalCurrency())
}
