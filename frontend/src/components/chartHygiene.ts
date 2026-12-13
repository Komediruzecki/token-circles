/**
 * Shared hygiene helpers for Chart.js wrappers:
 * - Honours `prefers-reduced-motion: reduce` by disabling Chart.js animations.
 * - Deep-merges caller options over wrapper defaults so partial overrides (such as
 *   `{ scales: { y: { grace: '10%' } } }`) keep themed tick, grid and legend defaults.
 * - Formats numeric axis ticks in the app's currency format instead of bare `toLocaleString()`.
 */
import { formatWholeCurrency, getLocalCurrency } from '../core/api'
import type * as ChartJS from 'chart.js/auto'

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

/** Whether the user has asked the browser to reduce motion. */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * Recursively merges plain-object `overrides` over `defaults`.
 * Arrays, functions, class instances, primitives and explicit `false` values from `overrides`
 * replace the default entry rather than mutating either input.
 */
export function mergeChartOptions(
  defaults: Record<string, unknown>,
  overrides?: Record<string, unknown>
): Record<string, unknown> {
  if (!overrides) return { ...defaults }
  const out: Record<string, unknown> = { ...defaults }
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) continue
    const existing = out[key]
    if (isPlainObject(existing) && isPlainObject(value)) {
      out[key] = mergeChartOptions(existing, value)
    } else {
      out[key] = value
    }
  }
  return out
}

/** Disables Chart.js creation and update animations when reduced motion is active. */
export function applyReducedMotion<T extends ChartJS.ChartOptions>(
  options: T,
  reduced: boolean = prefersReducedMotion()
): T {
  if (!reduced) return options
  return {
    ...options,
    animation: false,
    animations: false as unknown as T['animations'],
    transitions: {
      ...(isPlainObject(options.transitions) ? options.transitions : {}),
      active: { animation: { duration: 0 } },
      resize: { animation: { duration: 0 } },
    },
  }
}

/** Formats a Chart.js axis tick value in the user's base currency (whole units). */
export function formatChartCurrencyTick(value: string | number): string {
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num)) return String(value)
  return formatWholeCurrency(num, getLocalCurrency())
}
