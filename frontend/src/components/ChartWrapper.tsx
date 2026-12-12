/**
 * Chart Wrapper Component
 * Wrapper for Chart.js with reactive updates and export functionality
 */
import { createEffect, createMemo, createSignal, ErrorBoundary, onCleanup } from 'solid-js'
import { createLongPressController } from '../utils/useTraceTrigger'
import { extractChartElementHit } from './Chart'
import ChartContainer from './ChartContainer.module.css'
import { paintTooltipsAsFloating } from './chartFloatingTooltip'
import { setChartFontForGate } from './chartFontDefaults'
import ExportChartButton from './ExportChartButton'
import type * as ChartJS from 'chart.js/auto'
import type { ChartElementHit } from './Chart'

export interface ChartWrapperProps {
  type: 'line' | 'bar' | 'doughnut' | 'pie' | 'polarArea' | 'radar' | 'bubble' | 'scatter'
  data: ChartJS.ChartData
  options?: ChartJS.ChartOptions
  height?: number
  showExport?: boolean
  filename?: string
  onReady?: (chart: ChartJS.Chart) => void
  onElementClick?: (hit: ChartElementHit) => void
}

export default function ChartWrapper(props: ChartWrapperProps) {
  const [chartInstance, setChartInstance] = createSignal<ChartJS.Chart | undefined>(undefined)

  let canvasRef: HTMLCanvasElement | null = null
  let cancelled = false

  const longPress = createLongPressController<ChartElementHit>((hit) => {
    props.onElementClick?.(hit)
  })

  const hitAtEvent = (event: Event): ChartElementHit | null => {
    const inst = chartInstance()
    if (!inst) return null
    const elements = inst.getElementsAtEventForMode(event, 'nearest', { intersect: true }, false)
    const first = elements[0]
    if (!first) return null
    return extractChartElementHit(inst, first.datasetIndex, first.index)
  }

  // Watch for theme changes via MutationObserver
  const [isDark, setIsDark] = createSignal(
    document.documentElement.getAttribute('data-theme') === 'dark'
  )

  const themeObserver = new MutationObserver(() => {
    const dark = document.documentElement.getAttribute('data-theme') === 'dark'
    setIsDark(dark)
  })
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  })

  onCleanup(() => {
    themeObserver.disconnect()
  })

  createEffect(() => {
    const dark = isDark()
    // Read props BEFORE async to track dependencies
    const chartType = props.type
    const chartData = props.data

    if (canvasRef === null) return

    import('chart.js/auto')
      .then(({ default: ChartJS }) => {
        if (cancelled) return
        paintTooltipsAsFloating(ChartJS)
        setChartFontForGate(ChartJS)

        // Destroy existing chart
        const existingChart = chartInstance()
        if (existingChart) {
          existingChart.destroy()
        }

        // Create new chart
        const ctx = canvasRef?.getContext('2d')
        if (!ctx) return

        const textColor = dark ? '#E5E7EB' : '#374151'
        const gridColor = dark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.1)'
        const isPieOrDoughnut =
          chartType === 'doughnut' || chartType === 'pie' || chartType === 'polarArea'
        const defaultOptions = {
          responsive: true,
          maintainAspectRatio: false,
          layout: isPieOrDoughnut
            ? {
                padding: {
                  left: 0,
                  right: 0,
                  top: 0,
                  bottom: 0,
                },
              }
            : undefined,
          plugins: {
            legend: {
              position: isPieOrDoughnut ? 'right' : 'top',
              align: isPieOrDoughnut ? 'center' : 'center',
              labels: {
                color: textColor,
                font: { size: 12 },
                padding: isPieOrDoughnut ? 20 : 15,
                usePointStyle: true,
                boxWidth: 12,
                boxHeight: 12,
              },
            },
            // Surface and edge come from paintTooltipsAsFloating, as on every chart.
            tooltip: {
              titleColor: textColor,
              bodyColor: textColor,
              padding: 10,
              cornerRadius: 8,
              displayColors: true,
              usePointStyle: true,
            },
          },
          scales:
            chartType === 'doughnut' || chartType === 'pie' || chartType === 'polarArea'
              ? {}
              : {
                  x: {
                    grid: {
                      color: gridColor,
                      drawBorder: false,
                    },
                    ticks: { color: textColor },
                  },
                  y: {
                    grid: {
                      color: gridColor,
                      drawBorder: false,
                    },
                    ticks: {
                      color: textColor,
                      callback: (value: number) => value.toLocaleString() as any,
                    },
                  },
                },
          animation: {
            duration: 750,
            easing: 'easeInOutQuad' as const,
          },
        }

        // Always force responsive + maintainAspectRatio:false. A caller-provided options
        // object often omits maintainAspectRatio; Chart.js then defaults it to true and the
        // chart (esp. a doughnut) balloons to the full container width instead of filling the
        // fixed-height container. Other option keys keep the caller's (or default) values.
        const baseOptions = props.options ?? defaultOptions
        const callerOnClick = (baseOptions as ChartJS.ChartOptions).onClick
        const onElementClick = props.onElementClick
        const options = {
          ...baseOptions,
          responsive: true,
          maintainAspectRatio: false,
          onClick:
            onElementClick || callerOnClick
              ? (
                  event: ChartJS.ChartEvent,
                  elements: ChartJS.ActiveElement[],
                  inst: ChartJS.Chart
                ) => {
                  callerOnClick?.(event, elements, inst)
                  if (longPress.consumeFired()) return
                  if (onElementClick && elements.length > 0) {
                    const first = elements[0]!
                    onElementClick(extractChartElementHit(inst, first.datasetIndex, first.index))
                  }
                }
              : undefined,
        }

        const newChart = new ChartJS(ctx, {
          type: chartType,
          data: chartData,
          options: options as any,
        })

        setChartInstance(newChart)
        props.onReady?.(newChart)
      })
      .catch((err: unknown) => {
        console.error('Failed to load Chart.js:', err)
      })
  })

  onCleanup(() => {
    cancelled = true
    longPress.cancel()
    const existingChart = chartInstance()
    if (existingChart) {
      existingChart.destroy()
    }
  })

  // No `variant` prop. It mapped 'tall'/'medium'/'short' onto .chart-container.tall/.medium/
  // /.short, but asked for them by the names `chartTall`/`chartMedium`/`chartShort`, which the
  // module never exported — so for its whole life it applied nothing. Correcting the names would
  // have made it apply 400px/300px/220px while both call sites pin their own `height` inline,
  // which outranks a class: a rule that says one thing and a chart that is another, waiting for
  // someone to delete the "redundant" height. `height` is the one that ever worked; keep it.
  const heightStyle = createMemo(() => (props.height ? `height: ${props.height}px` : undefined))

  return (
    <ErrorBoundary
      fallback={(_err) => (
        <div
          class={ChartContainer.chartContainer}
          style={{
            ...(heightStyle()
              ? {
                  height: `${(heightStyle() as string).replace('height: ', '').replace('px', '')}px`,
                }
              : {}),
            display: 'flex',
            'align-items': 'center',
            'justify-content': 'center',
            color: 'var(--text-secondary, #6b7280)',
            'font-size': '0.875rem',
          }}
        >
          Chart failed to load
        </div>
      )}
    >
      <div class={ChartContainer.chartContainer} style={heightStyle()}>
        {props.showExport && props.filename && (
          <ExportChartButton filename={props.filename} chart={chartInstance()} />
        )}
        <canvas
          ref={(canvas: HTMLCanvasElement) => (canvasRef = canvas)}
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
          style={{ cursor: props.onElementClick ? 'pointer' : undefined }}
        />
      </div>
    </ErrorBoundary>
  )
}
