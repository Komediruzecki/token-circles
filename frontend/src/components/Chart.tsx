/**
 * Chart Component
 * Wrapper for Chart.js integration with SolidJS
 */
import { createEffect, createSignal, ErrorBoundary, onCleanup } from 'solid-js'
import { intlTag, language } from '../../../shared/i18n/languages'
import { createLongPressController } from '../utils/useTraceTrigger'
import { paintTooltipsAsFloating } from './chartFloatingTooltip'
import { setChartFontForGate } from './chartFontDefaults'
import { applyReducedMotion, prefersReducedMotion } from './chartHygiene'
import type * as ChartJS from 'chart.js/auto'

export interface ChartElementHit {
  datasetIndex: number
  index: number
  label: string
  datasetLabel: string
  value: number
}

export function extractChartElementHit(
  instance: ChartJS.Chart,
  datasetIndex: number,
  index: number
): ChartElementHit {
  const rawLabel = instance.data.labels?.[index]
  const label = Array.isArray(rawLabel)
    ? rawLabel.join(' ')
    : typeof rawLabel === 'string' || typeof rawLabel === 'number'
      ? String(rawLabel)
      : ''
  const dataset = instance.data.datasets?.[datasetIndex]
  const datasetLabel = dataset?.label ?? ''
  const rawVal = dataset?.data?.[index]
  const value = typeof rawVal === 'number' ? rawVal : Number(rawVal ?? 0) || 0
  return { datasetIndex, index, label, datasetLabel, value }
}

export interface ChartProps {
  id?: string
  type: 'line' | 'bar' | 'doughnut' | 'pie' | 'polarArea' | 'radar' | 'bubble' | 'scatter'
  data: ChartJS.ChartData
  options?: ChartJS.ChartOptions
  height?: number
  width?: string
  onReady?: (chart: ChartJS.Chart) => void
  /** Invoked on click, right-click, or 450ms touch long-press of a chart element. */
  onElementClick?: (hit: ChartElementHit) => void
  /**
   * Inline Chart.js plugins for this chart alone, rather than registered globally.
   * Keep them stateless and read their settings from `options.plugins.<id>`: the
   * update path below swaps `options` but leaves the plugin list in place, so a
   * plugin that stores its own data would keep drawing the previous chart's.
   */
  plugins?: ChartJS.Plugin[]
}

export default function Chart(props: ChartProps) {
  let canvasRef: HTMLCanvasElement | null = null
  let chart: ChartJS.Chart | undefined
  let chartType: ChartProps['type'] | undefined

  const [reducedMotion, setReducedMotion] = createSignal(prefersReducedMotion())
  const motionQuery =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null
  const onMotionChange = (event: MediaQueryListEvent) => setReducedMotion(event.matches)
  motionQuery?.addEventListener?.('change', onMotionChange)

  const longPress = createLongPressController<ChartElementHit>((hit) => {
    props.onElementClick?.(hit)
  })

  const hitAtEvent = (event: Event): ChartElementHit | null => {
    if (!chart) return null
    const elements = chart.getElementsAtEventForMode(event, 'nearest', { intersect: true }, false)
    const first = elements[0]
    if (!first) return null
    return extractChartElementHit(chart, first.datasetIndex, first.index)
  }

  createEffect(() => {
    if (canvasRef === null) return

    // Capture props synchronously so SolidJS tracks them as dependencies
    const type = props.type
    const chartData = props.data
    const chartOptions = props.options
    const chartPlugins = props.plugins
    const onReady = props.onReady
    const onElementClick = props.onElementClick
    const reduced = reducedMotion()
    // Chart.js writes its numbers as the device does unless it is told.
    const locale = intlTag(language())

    let cancelled = false

    // Lazy load Chart.js to avoid import issues
    import('chart.js/auto')
      .then(({ default: ChartJSCtor }) => {
        if (cancelled || canvasRef === null) return
        paintTooltipsAsFloating(ChartJSCtor)
        setChartFontForGate(ChartJSCtor)

        const callerOnClick = chartOptions?.onClick
        const mergedOptions: ChartJS.ChartOptions = applyReducedMotion(
          {
            responsive: true,
            maintainAspectRatio: false,
            locale,
            ...chartOptions,
            onClick:
              onElementClick || callerOnClick
                ? (event, elements, instance) => {
                    callerOnClick?.(event, elements, instance)
                    if (longPress.consumeFired()) return
                    if (onElementClick && elements.length > 0) {
                      const first = elements[0]!
                      onElementClick(
                        extractChartElementHit(instance, first.datasetIndex, first.index)
                      )
                    }
                  }
                : undefined,
          },
          reduced
        )

        // Same chart type → update the live instance in place. Destroy/recreate blanked
        // the canvas (plus an async-import gap) on every data change, so stepping the
        // focus period made every chart on the page flash and re-animate from zero.
        // 'none' skips the update tween too: rapid period-stepping reads as calm data
        // changes instead of every chart re-animating at once (creation still animates).
        if (chart !== undefined && chartType === type) {
          chart.data = chartData
          chart.options = mergedOptions
          chart.update('none')
          onReady?.(chart)
          return
        }

        chart?.destroy()
        const ctx = canvasRef.getContext('2d')
        if (!ctx) return
        chart = new ChartJSCtor(ctx, {
          type,
          data: chartData,
          options: mergedOptions,
          plugins: chartPlugins,
        })
        chartType = type
        onReady?.(chart)
      })
      .catch((_err: unknown) => {
        if (!cancelled) console.error('Failed to load Chart.js')
      })

    // Only cancel the in-flight load on re-run; the instance itself lives until unmount.
    onCleanup(() => {
      cancelled = true
    })
  })

  // Component disposal: tear the chart down once.
  onCleanup(() => {
    motionQuery?.removeEventListener?.('change', onMotionChange)
    longPress.cancel()
    chart?.destroy()
    chart = undefined
  })

  return (
    <ErrorBoundary
      fallback={(_err) => (
        <div
          style={{
            display: 'flex',
            'align-items': 'center',
            'justify-content': 'center',
            padding: '2rem',
            'min-height': '150px',
            color: 'var(--text-secondary, #6b7280)',
            'font-size': '0.875rem',
          }}
        >
          Chart failed to load
        </div>
      )}
    >
      <div
        style={{
          height: props.height ? `${props.height}px` : '300px',
          width: '100%',
          position: 'relative',
        }}
      >
        <canvas
          id={props.id}
          ref={(canvas: HTMLCanvasElement) => {
            canvasRef = canvas
          }}
          onContextMenu={(e) => {
            if (!props.onElementClick) return
            const hit = hitAtEvent(e)
            if (!hit) return
            e.preventDefault()
            longPress.cancel()
            props.onElementClick(hit)
          }}
          onPointerDown={(e) => {
            if (!props.onElementClick) return
            const hit = hitAtEvent(e)
            if (hit) longPress.start(e, hit)
          }}
          onPointerMove={(e) => {
            longPress.move(e)
          }}
          onPointerUp={() => {
            longPress.end()
          }}
          onPointerCancel={() => {
            longPress.cancel()
          }}
          style={{
            height: props.height ? `${props.height}px` : '300px',
            width: props.width || '100%',
            cursor: props.onElementClick ? 'pointer' : undefined,
          }}
        />
      </div>
    </ErrorBoundary>
  )
}
