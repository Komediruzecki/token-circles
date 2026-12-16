/**
 * Main-thread charts name no family of their own, so they draw in `Chart.defaults.font.family`.
 * Set to the app's text stack (IBM Plex Sans first) where Chart.js is loaded on the main thread
 * (Chart.tsx, the one loader left).
 *
 * Charts on pages only. The PDF reports' charts (workers/chartWorker.ts) keep their own report
 * font stack so each PDF document stays typographically consistent.
 */
import type { Chart } from 'chart.js/auto'

/** The app's text stack: the value of `--font-inter` in dawn-light.css. */
export const REDESIGN_CHART_FAMILY = "'IBM Plex Sans', system-ui, -apple-system, sans-serif"

export function setChartFontForGate(ChartJS: Pick<typeof Chart, 'defaults'>): void {
  if (!ChartJS.defaults.font) return
  ChartJS.defaults.font.family = REDESIGN_CHART_FAMILY
}
