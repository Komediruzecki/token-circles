/**
 * D3HeatmapChart Component
 * D3-based calendar heatmap for daily spending visualization
 * with HTML tooltip and click drill-down
 */
import { createEffect, onCleanup, onMount } from 'solid-js'
import { formatDate } from '../../../shared/dateFormat'
import { formatCurrency } from '../core/api'
import { theme, THEME_SCOPES } from '../core/theme'
import { createLongPressController } from '../utils/useTraceTrigger'
import type * as D3 from 'd3'

let d3Module: typeof D3 | null = null

async function getD3() {
  if (!d3Module) d3Module = await import('d3')
  return d3Module
}

interface Props {
  data: Map<string, number>
  year: number
  type: 'income' | 'expense'
  height?: number
  onDayClick?: (dateStr: string, amount: number) => void
  /** Invoked on right-click or 450ms touch long-press of a day cell. */
  onDayTrace?: (dateStr: string, amount: number) => void
}

export default function D3HeatmapChart(props: Props) {
  let containerRef: HTMLDivElement | undefined
  let tooltipEl: HTMLDivElement | undefined
  // The tooltip renders at the end of the page, outside the chart, so it carries the theme scopes
  // the chart sits in: on Analytics that is the deck, and without it the tooltip painted Orbit's
  // navy pair over graphite. `display: contents` draws no box of its own.
  let tooltipScope: HTMLDivElement | undefined
  // Set when the chart goes. A render still waiting for d3 then stops: drawing on, it would put up
  // a new tooltip that nothing removes.
  let gone = false
  const longPress = createLongPressController<{ dateStr: string; amount: number }>(
    ({ dateStr, amount }) => {
      const handler = props.onDayTrace ?? props.onDayClick
      handler?.(dateStr, amount)
    }
  )

  const ensureTooltip = () => {
    if (!tooltipEl || !tooltipScope?.isConnected) {
      tooltipScope = document.createElement('div')
      tooltipScope.style.display = 'contents'
      tooltipEl = document.createElement('div')
      tooltipEl.id = 'heatmap-tooltip'
      tooltipEl.style.cssText =
        'position:fixed;display:none;background:var(--surface-floating);color:var(--text,#e5e7eb);padding:6px 10px;border-radius:6px;font-size:12px;pointer-events:none;z-index:9999;box-shadow:0 2px 8px rgba(0,0,0,0.3);border:1px solid var(--border-floating);white-space:nowrap;'
      tooltipScope.appendChild(tooltipEl)
      document.body.appendChild(tooltipScope)
    }
    tooltipScope.className = THEME_SCOPES.filter((name) => containerRef?.closest(`.${name}`)).join(
      ' '
    )
  }

  const renderHeatmap = async () => {
    const container = containerRef
    if (!container) return

    const width = container.clientWidth || 800
    if (width <= 0) return
    const margin = { top: 20, right: 20, bottom: 10, left: 40 }
    // Bigger cells than before (was 10–14): the year heatmap read as too small / zoomed-out.
    const cellSize = Math.max(15, Math.min(22, (width - margin.left - margin.right) / 53))
    // Height tracks the cell size so bigger cells give a proportionally taller chart (no dead
    // vertical space), with room for the month labels on top and the legend at the bottom.
    const height = Math.max(props.height || 0, Math.round(margin.top + 7 * cellSize + 42))

    const d3 = await getD3()
    if (gone) return
    d3.select(container).selectAll('svg').remove()

    ensureTooltip()

    const svg = d3
      .select(container)
      .append('svg')
      .attr('width', width)
      .attr('height', height)
      .attr('viewBox', [0, 0, width, height])

    const startDate = d3.timeYear.floor(new Date(props.year, 0, 1))
    const endDate = d3.timeYear.ceil(new Date(props.year, 11, 31))

    const day = d3.timeDays(startDate, endDate)

    const maxVal = d3.max(Array.from(props.data.values())) || 1

    // Brand intensity ramp: a dark (empty) ground rising to dawn for spending or
    // mint for income — the "orbit" palette instead of the old red/green-on-white.
    const dark = theme.isDark()
    const emptyFill = dark ? '#161d34' : '#e9edfb'
    const lowColor = dark ? '#26305a' : '#dfe6fa'
    // A warm "heat" ramp for spending (rose → dawn) and a cool one for income
    // (cyan → mint) — all brand hues, rising from the empty-cell ground.
    const ramp =
      props.type === 'expense' ? [lowColor, '#e0708a', '#f0a860'] : [lowColor, '#4fb3d9', '#59d2a2']
    const cellStroke = dark ? 'rgba(255,255,255,0.035)' : 'rgba(20,33,64,0.06)'
    const colorFn = (
      d3.scaleSequentialPow([0, maxVal], d3.interpolateRgbBasis(ramp)) as any
    ).exponent(0.6)

    const getValue = (date: Date) => {
      const dateStr = d3.timeFormat('%Y-%m-%d')(date)
      return props.data.get(dateStr) || 0
    }

    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`)

    // Month labels
    const monthLabels = d3.timeMonths(startDate, endDate)
    g.selectAll('.month-label')
      .data(monthLabels)
      .join('text')
      .attr('class', 'month-label')
      .attr('x', (d: Date) => {
        const firstDayOfMonth = d3.timeMonday.count(d3.timeYear(d), d)
        return firstDayOfMonth * cellSize
      })
      .attr('y', -5)
      .attr('font-size', '10px')
      .attr('fill', 'var(--text-secondary)')
      .text((d: Date) => d3.timeFormat('%b')(d))

    // Day labels
    const dayLabels = ['Mon', '', 'Wed', '', 'Fri', '', '']
    dayLabels.forEach((label, i) => {
      g.append('text')
        .attr('x', -8)
        .attr('y', i * cellSize + cellSize * 0.8)
        .attr('font-size', '9px')
        .attr('fill', 'var(--text-secondary)')
        .attr('text-anchor', 'end')
        .text(label)
    })

    // Cells with mouse events
    g.selectAll('.cell')
      .data(day)
      .join('rect')
      .attr('class', 'cell')
      .attr('width', cellSize - 1.5)
      .attr('height', cellSize - 1.5)
      .attr('x', (d: Date) => d3.timeWeek.count(d3.timeYear(d), d) * cellSize)
      .attr('y', (d: Date) => (d.getDay() === 0 ? 6 * cellSize : (d.getDay() - 1) * cellSize))
      .attr('rx', 2.5)
      .attr('stroke', cellStroke)
      .attr('stroke-width', 1)
      .attr('fill', (d: Date) => {
        const val = getValue(d)
        return val > 0 ? colorFn(val) : emptyFill
      })
      .on('mouseover', (event: MouseEvent, d: Date) => {
        if (!tooltipEl) return
        const val = getValue(d)
        const dateLabel = formatDate(d)
        const amountLabel = formatCurrency(val)
        tooltipEl.innerHTML =
          val > 0 ? `${dateLabel}: ${amountLabel} ${props.type}` : `${dateLabel}: No ${props.type}`
        tooltipEl.style.display = 'block'
        tooltipEl.style.left = `${event.clientX + 12}px`
        tooltipEl.style.top = `${event.clientY - 40}px`
      })
      .on('mousemove', (event: MouseEvent) => {
        if (!tooltipEl) return
        tooltipEl.style.left = `${event.clientX + 12}px`
        tooltipEl.style.top = `${event.clientY - 40}px`
      })
      .on('mouseout', () => {
        if (!tooltipEl) return
        tooltipEl.style.display = 'none'
      })
      .style('cursor', props.onDayClick || props.onDayTrace ? 'pointer' : 'default')
      .on('click', (_event: MouseEvent, d: Date) => {
        if (longPress.consumeFired()) return
        const dateStr = d3.timeFormat('%Y-%m-%d')(d)
        const val = getValue(d)
        if (props.onDayClick) props.onDayClick(dateStr, val)
      })
      .on('contextmenu', (event: MouseEvent, d: Date) => {
        const handler = props.onDayTrace ?? props.onDayClick
        if (!handler) return
        event.preventDefault()
        longPress.cancel()
        const dateStr = d3.timeFormat('%Y-%m-%d')(d)
        handler(dateStr, getValue(d))
      })
      .on('pointerdown', (event: PointerEvent, d: Date) => {
        if (!props.onDayTrace && !props.onDayClick) return
        const dateStr = d3.timeFormat('%Y-%m-%d')(d)
        longPress.start(event, { dateStr, amount: getValue(d) })
      })
      .on('pointermove', (event: PointerEvent) => {
        longPress.move(event)
      })
      .on('pointerup', () => {
        longPress.end()
      })
      .on('pointercancel', () => {
        longPress.cancel()
      })

    // Legend
    const legendX = margin.left
    const legendY = height - 16
    const legendWidth = 120
    const legendHeight = 10

    svg
      .append('g')
      .attr('transform', `translate(${legendX},${legendY})`)
      .selectAll('.legend-cell')
      .data([0, 0.25, 0.5, 0.75, 1])
      .join('rect')
      .attr('x', (_: number, i: number) => i * (legendWidth / 5))
      .attr('width', legendWidth / 5 - 1)
      .attr('height', legendHeight)
      .attr('fill', (t: number) => colorFn(t * maxVal))

    svg
      .append('g')
      .attr('transform', `translate(${legendX},${legendY})`)
      .append('text')
      .attr('x', legendWidth + 6)
      .attr('y', legendHeight - 1)
      .attr('font-size', '10px')
      .attr('fill', 'var(--text-secondary)')
      .text(d3.format(',.0f')(maxVal))
  }

  // Create tooltip element and render heatmap
  onMount(() => {
    ensureTooltip()
    renderHeatmap()
    const observer = new ResizeObserver(() => {
      renderHeatmap()
    })
    if (containerRef) observer.observe(containerRef)
    onCleanup(() => {
      gone = true
      longPress.cancel()
      observer.disconnect()
      tooltipScope?.remove()
    })
  })

  createEffect(() => {
    theme.isDark() // re-render when the theme flips (empty-cell + ramp colours change)
    if (props.data && props.year && props.type) renderHeatmap()
  })

  return (
    <div
      ref={containerRef}
      style={{ width: '100%', 'overflow-x': 'auto', '-webkit-overflow-scrolling': 'touch' }}
    />
  )
}
