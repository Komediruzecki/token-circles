/**
 * Main-thread charts name no family of their own, so they draw in `Chart.defaults.font.family`.
 * With the redesign gate open that becomes the text stack (IBM Plex Sans first), set where every
 * chart's Chart.js is loaded (Chart.tsx, ChartWrapper.tsx). With it closed nothing is touched and
 * Chart.js keeps its own default, as before type v2; setting a family for everyone is phase two.
 *
 * Charts on pages only. The PDF reports' charts (workers/chartWorker.ts) stay in Inter, like the
 * reports' own text: a report changes type as a whole, when the gate opens for everyone.
 *
 * This module imports nothing but the gate. Every chart page loads it, so a font file's URL
 * imported here would load one more chunk there, gate closed included
 * (components/__tests__/chartFontDefaults.test.ts follows the imports).
 */
import { redesignShown } from '../core/redesignGate'
import type { Chart } from 'chart.js/auto'

/** The text stack with the gate open: the value of `--font-inter` under `:root[data-redesign]`. */
export const REDESIGN_CHART_FAMILY = "'IBM Plex Sans', system-ui, -apple-system, sans-serif"

export function setChartFontForGate(
  ChartJS: Pick<typeof Chart, 'defaults'>,
  open: boolean = redesignShown()
): void {
  if (!open) return
  ChartJS.defaults.font.family = REDESIGN_CHART_FAMILY
}
