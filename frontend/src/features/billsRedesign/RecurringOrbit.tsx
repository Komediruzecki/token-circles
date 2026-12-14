/**
 * 2-Tier Clustered Orbital Constellation ("Recurring Orbit") for Bills & Subscriptions.
 *
 * Geometry: viewBox="0 0 600 424", CX=300, CY=212, CORE_R=62, CLUSTER_R=112, SAT_R=164.
 * - Resting: up to 5 category clusters orbit the monthly-pace center ring.
 * - Hover / Click / Keyboard Enter on a cluster fans individual brand/bill satellites
 *   out along a concentric outer arc on 1.25px radial hairline spokes, updates the center
 *   ring readout to that cluster's monthly pace and share, and syncs the unified list below.
 * - Strictly ONE warm amber dot (--accent-warm) marks the soonest unpaid cluster and transfers
 *   onto the soonest satellite disc when expanded.
 * - On <= 768px phones, tapping a cluster also displays a 44px-target breakdown tray below the SVG.
 */
import { createMemo, createSignal, For, onCleanup, Show } from 'solid-js'
import { formatCurrency, getLocalCurrency } from '../../core/api'
import { localToday } from '../../utils/period'
import shell from '../redesignShell/RedesignShell.module.css'
import styles from './BillsRedesign.module.css'
import { compactDueWords, itemMonthlyEquiv } from './clusterRecurringItems'
import RecurringIconTile, { RecurringBrandSvgGlyph } from './RecurringIconTile'
import type {
  RecurringCluster,
  RecurringOrbitModel,
  RecurringRecord,
} from './clusterRecurringItems'

export interface RecurringOrbitProps {
  model: RecurringOrbitModel
  lockedClusterId: string | null
  onLockCluster: (clusterId: string | null) => void
  onOpenItem: (id: number) => void
  onShowAllInList?: (clusterId: string) => void
  today?: string
}

const CX = 300
const CY = 212
const CORE_R = 62
const CLUSTER_R = 112
const SAT_R = 164
const SAT_DISC_R = 15
const MAX_VISIBLE_SATELLITES = 6

export function wholeMoney(amount: number): string {
  const rounded = Math.round(amount)
  const normalized = Object.is(rounded, -0) ? 0 : rounded
  return formatCurrency(normalized, getLocalCurrency()).replace(/[.,]00(?=\D*$)/, '')
}

function coreFontSize(label: string): number {
  if (label.length <= 8) return 20
  if (label.length <= 10) return 17
  return 14.5
}

function clusterRadius(monthly: number, maxClusterMonthly: number): number {
  return Math.round(20 + Math.sqrt(Math.max(0, monthly) / Math.max(1, maxClusterMonthly)) * 11)
}

function clusterPos(angleDeg: number): { x: number; y: number; rad: number } {
  const rad = (angleDeg * Math.PI) / 180
  return {
    x: CX + Math.cos(rad) * CLUSTER_R,
    y: CY + Math.sin(rad) * CLUSTER_R,
    rad,
  }
}

function truncateText(value: string, max: number): string {
  const trimmed = value.trim()
  if (trimmed.length <= max) return trimmed
  return `${trimmed.slice(0, max - 1).trimEnd()}.`
}

interface SatelliteSlot {
  kind: 'item' | 'more'
  key: string
  item?: RecurringRecord
  extraCount?: number
  sx: number
  sy: number
  x1: number
  y1: number
  x2: number
  y2: number
  tx: number
  ty: number
  anchor: 'start' | 'middle' | 'end'
  isSoonest: boolean
}

export default function RecurringOrbit(props: RecurringOrbitProps) {
  const [hoveredClusterId, setHoveredClusterId] = createSignal<string | null>(null)
  let leaveTimer: ReturnType<typeof setTimeout> | undefined

  onCleanup(() => {
    if (leaveTimer !== undefined) clearTimeout(leaveTimer)
  })

  const today = () => props.today ?? localToday()

  const activeClusterId = () => hoveredClusterId() ?? props.lockedClusterId

  const expandedCluster = createMemo<RecurringCluster | null>(() => {
    const id = activeClusterId()
    if (!id) return null
    return props.model.clusters.find((c) => c.id === id) ?? null
  })

  const lockedCluster = createMemo<RecurringCluster | null>(() => {
    if (!props.lockedClusterId) return null
    return props.model.clusters.find((c) => c.id === props.lockedClusterId) ?? null
  })

  const coreReadout = createMemo(() => {
    const expanded = expandedCluster()
    if (expanded) {
      const top = `${wholeMoney(expanded.monthlyTotal)}/mo`
      const itemWord = expanded.items.length === 1 ? 'item' : 'items'
      return {
        top,
        mid: truncateText(expanded.shortName, 14).toUpperCase(),
        bot: `${expanded.items.length} ${itemWord} · ${expanded.sharePct}% share`,
        fontSize: coreFontSize(top),
      }
    }
    const top = `${wholeMoney(props.model.totalMonthly)}/mo`
    return {
      top,
      mid: 'MONTHLY PACE',
      bot: `${props.model.activeItems.length} active · ${wholeMoney(props.model.totalYearly)}/yr`,
      fontSize: coreFontSize(top),
    }
  })

  const satelliteGeometry = createMemo(() => {
    const c = expandedCluster()
    if (!c) return null
    const pos = clusterPos(c.angleDeg)
    const r = clusterRadius(c.monthlyTotal, props.model.maxClusterMonthly)
    const overflow = c.items.length > MAX_VISIBLE_SATELLITES
    const visibleItems = overflow ? c.items.slice(0, MAX_VISIBLE_SATELLITES - 1) : c.items
    const extraCount = overflow ? c.items.length - visibleItems.length : 0
    const slotCount = visibleItems.length + (overflow ? 1 : 0)

    const stepDeg =
      slotCount <= 1 ? 0 : slotCount === 2 ? 30 : slotCount === 3 ? 27 : slotCount === 4 ? 26 : 23
    const startDeg = c.angleDeg - ((slotCount - 1) * stepDeg) / 2

    const aStart = ((startDeg - 8) * Math.PI) / 180
    const aEnd = ((startDeg + (slotCount - 1) * stepDeg + 8) * Math.PI) / 180
    const arcPath =
      slotCount > 1
        ? `M ${(CX + Math.cos(aStart) * SAT_R).toFixed(1)} ${(CY + Math.sin(aStart) * SAT_R).toFixed(1)} A ${SAT_R} ${SAT_R} 0 0 1 ${(CX + Math.cos(aEnd) * SAT_R).toFixed(1)} ${(CY + Math.sin(aEnd) * SAT_R).toFixed(1)}`
        : null

    const soonestId = props.model.soonestItem?.id ?? null
    const slots: SatelliteSlot[] = []

    const buildSlot = (idx: number, kind: 'item' | 'more', item?: RecurringRecord) => {
      const sDeg = startDeg + idx * stepDeg
      const sRad = (sDeg * Math.PI) / 180
      const sx = CX + Math.cos(sRad) * SAT_R
      const sy = CY + Math.sin(sRad) * SAT_R

      const dx = sx - pos.x
      const dy = sy - pos.y
      const dist = Math.hypot(dx, dy) || 1
      const x1 = pos.x + (dx / dist) * (r + 3)
      const y1 = pos.y + (dy / dist) * (r + 3)
      const x2 = sx - (dx / dist) * (SAT_DISC_R + 2)
      const y2 = sy - (dy / dist) * (SAT_DISC_R + 2)

      // Normalize angle into [-180, 180] for clean label placement with zero viewBox clipping.
      const normDeg = ((((sDeg + 180) % 360) + 360) % 360) - 180
      let tx: number
      let ty: number
      let anchor: 'start' | 'middle' | 'end'
      if (normDeg <= -68 && normDeg >= -112) {
        tx = sx
        ty = Math.max(16, sy - SAT_DISC_R - 19)
        anchor = 'middle'
      } else if (normDeg >= 68 && normDeg <= 112) {
        tx = sx
        ty = Math.min(404, sy + SAT_DISC_R + 15)
        anchor = 'middle'
      } else if (Math.cos(sRad) >= 0) {
        tx = Math.min(490, sx + SAT_DISC_R + 9)
        ty = Math.max(20, Math.min(402, sy - 2))
        anchor = 'start'
      } else {
        tx = Math.max(110, sx - SAT_DISC_R - 9)
        ty = Math.max(20, Math.min(402, sy - 2))
        anchor = 'end'
      }

      slots.push({
        kind,
        key: kind === 'item' && item ? `item-${item.id}` : `more-${c.id}`,
        item,
        extraCount: kind === 'more' ? extraCount : undefined,
        sx,
        sy,
        x1,
        y1,
        x2,
        y2,
        tx,
        ty,
        anchor,
        isSoonest: kind === 'item' && item !== undefined && soonestId === item.id,
      })
    }

    visibleItems.forEach((item, idx) => {
      buildSlot(idx, 'item', item)
    })
    if (overflow) buildSlot(visibleItems.length, 'more')

    return { cluster: c, arcPath, slots }
  })

  const cancelLeave = () => {
    if (leaveTimer !== undefined) {
      clearTimeout(leaveTimer)
      leaveTimer = undefined
    }
  }

  const scheduleLeave = () => {
    cancelLeave()
    leaveTimer = setTimeout(() => {
      setHoveredClusterId(null)
    }, 160)
  }

  const toggleClusterLock = (clusterId: string) => {
    cancelLeave()
    if (props.lockedClusterId === clusterId) {
      props.onLockCluster(null)
      setHoveredClusterId(null)
    } else {
      props.onLockCluster(clusterId)
      setHoveredClusterId(null)
    }
  }

  const clearSelection = () => {
    cancelLeave()
    setHoveredClusterId(null)
    props.onLockCluster(null)
  }

  return (
    <div class={styles.orbitStage} data-test-id="recurring-orbit">
      <svg
        class={styles.orbitSvg}
        viewBox="0 0 600 424"
        role="img"
        aria-label={`Recurring orbit showing ${coreReadout().top} monthly pace across ${props.model.clusters.length} spending clusters`}
        data-test-id="recurring-orbit-svg"
        onMouseLeave={scheduleLeave}
      >
        <circle cx={CX} cy={CY} r={CLUSTER_R} class={styles.orbitTrack} />

        {/* Hairline radial connectors from core to clusters */}
        <For each={props.model.clusters}>
          {(c) => {
            const pos = () => clusterPos(c.angleDeg)
            const isExpanded = () => activeClusterId() === c.id
            const isDimmed = () => activeClusterId() !== null && !isExpanded()
            return (
              <line
                x1={CX}
                y1={CY}
                x2={pos().x.toFixed(1)}
                y2={pos().y.toFixed(1)}
                stroke={c.colorVar}
                stroke-width={isExpanded() ? 1.5 : 1}
                opacity={isDimmed() ? 0.08 : isExpanded() ? 0.55 : 0.25}
              />
            )
          }}
        </For>

        {/* Center core ring */}
        <g
          class={styles.orbitCoreGroup}
          tabIndex={0}
          role="button"
          data-read-only-ok="true"
          data-test-id="orbit-core-ring"
          aria-label="Show all recurring clusters"
          onClick={clearSelection}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              clearSelection()
            }
          }}
        >
          <circle cx={CX} cy={CY} r={CORE_R} class={styles.orbitCoreRing} />
          <text
            x={CX}
            y={CY - 5}
            text-anchor="middle"
            class={styles.orbitCoreValue}
            data-test-id="orbit-core-value"
            style={{ 'font-size': `${coreReadout().fontSize}px` }}
          >
            {coreReadout().top}
          </text>
          <text
            x={CX}
            y={CY + 12}
            text-anchor="middle"
            class={styles.orbitCoreLabel}
            data-test-id="orbit-core-label"
          >
            {coreReadout().mid}
          </text>
          <text
            x={CX}
            y={CY + 26}
            text-anchor="middle"
            class={styles.orbitCoreSub}
            data-test-id="orbit-core-sub"
          >
            {coreReadout().bot}
          </text>
        </g>

        {/* Resting outer cluster labels (sibling layer so cluster hit boxes stay circle-only) */}
        <For each={props.model.clusters}>
          {(c) => {
            const layout = createMemo(() => {
              const pos = clusterPos(c.angleDeg)
              const r = clusterRadius(c.monthlyTotal, props.model.maxClusterMonthly)
              const norm = ((((c.angleDeg + 180) % 360) + 360) % 360) - 180
              if (norm <= -75 && norm >= -105) {
                return { x: pos.x, y: pos.y - r - 22, anchor: 'middle' as const }
              }
              if (norm >= 75 && norm <= 105) {
                return { x: pos.x, y: pos.y + r + 18, anchor: 'middle' as const }
              }
              if (Math.cos(pos.rad) >= 0) {
                return { x: pos.x + r + 11, y: pos.y - 2, anchor: 'start' as const }
              }
              return { x: pos.x - r - 11, y: pos.y - 2, anchor: 'end' as const }
            })
            const isExpanded = () => activeClusterId() === c.id
            const isDimmed = () => activeClusterId() !== null && !isExpanded()
            const itemWord = () => (c.items.length === 1 ? 'item' : 'items')

            return (
              <g class={styles.clusterRestLabel} opacity={isExpanded() ? 0 : isDimmed() ? 0.22 : 1}>
                <text
                  x={layout().x.toFixed(1)}
                  y={layout().y.toFixed(1)}
                  text-anchor={layout().anchor}
                  class={styles.clusterRestTitle}
                >
                  {truncateText(c.name, 19)}
                </text>
                <text
                  x={layout().x.toFixed(1)}
                  y={(layout().y + 14).toFixed(1)}
                  text-anchor={layout().anchor}
                  class={styles.clusterRestMeta}
                >
                  {c.items.length} {itemWord()}
                </text>
              </g>
            )
          }}
        </For>

        {/* Interactive cluster discs */}
        <For each={props.model.clusters}>
          {(c) => {
            const geom = createMemo(() => {
              const pos = clusterPos(c.angleDeg)
              const r = clusterRadius(c.monthlyTotal, props.model.maxClusterMonthly)
              const warmAngle = pos.rad - 0.65
              return {
                ...pos,
                r,
                wx: pos.x + Math.cos(warmAngle) * (r + 1),
                wy: pos.y + Math.sin(warmAngle) * (r + 1),
              }
            })
            const isExpanded = () => activeClusterId() === c.id
            const isDimmed = () => activeClusterId() !== null && !isExpanded()

            return (
              <g
                class={styles.clusterGroup}
                classList={{ [styles.clusterGroupDimmed]: isDimmed() }}
                data-test-id={`orbit-cluster-${c.id}`}
                data-cluster-id={c.id}
                data-read-only-ok="true"
                tabIndex={0}
                role="button"
                aria-expanded={isExpanded()}
                aria-label={`${c.name}, ${wholeMoney(c.monthlyTotal)} per month across ${c.items.length} ${c.items.length === 1 ? 'item' : 'items'}`}
                onMouseEnter={() => {
                  cancelLeave()
                  setHoveredClusterId(c.id)
                }}
                onClick={(e) => {
                  e.stopPropagation()
                  toggleClusterLock(c.id)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    toggleClusterLock(c.id)
                  }
                }}
              >
                <circle
                  cx={geom().x.toFixed(1)}
                  cy={geom().y.toFixed(1)}
                  r={geom().r + 8}
                  fill="transparent"
                />
                <circle
                  cx={geom().x.toFixed(1)}
                  cy={geom().y.toFixed(1)}
                  r={geom().r + 6}
                  class={styles.clusterFocusRing}
                  style={isExpanded() ? { stroke: c.colorVar } : undefined}
                />
                <circle
                  cx={geom().x.toFixed(1)}
                  cy={geom().y.toFixed(1)}
                  r={geom().r + 4}
                  fill={c.colorVar}
                  opacity={isExpanded() ? 0.22 : 0.12}
                />
                <circle
                  cx={geom().x.toFixed(1)}
                  cy={geom().y.toFixed(1)}
                  r={geom().r}
                  fill={c.colorVar}
                  stroke="var(--card-bg)"
                  stroke-width="2"
                />
                <text
                  x={geom().x.toFixed(1)}
                  y={(geom().y + 4).toFixed(1)}
                  text-anchor="middle"
                  class={styles.clusterAmount}
                >
                  {wholeMoney(c.monthlyTotal)}
                </text>
                <Show when={c.hasWarm}>
                  <circle
                    cx={geom().wx.toFixed(1)}
                    cy={geom().wy.toFixed(1)}
                    r="5"
                    fill="var(--accent-warm)"
                    stroke="var(--card-bg)"
                    stroke-width="2"
                    opacity={isExpanded() ? 0 : 1}
                    data-warm-touch={isExpanded() ? undefined : 'true'}
                  />
                </Show>
              </g>
            )
          }}
        </For>

        {/* 2nd-tier radial satellite spoke expansion */}
        <Show when={satelliteGeometry()}>
          {(geom) => (
            <g class={styles.satLayer} data-test-id="orbit-satellites">
              <Show when={geom().arcPath}>
                {(d) => (
                  <path
                    d={d()}
                    fill="none"
                    stroke={geom().cluster.colorVar}
                    stroke-width="1"
                    stroke-dasharray="2 5"
                    opacity="0.35"
                  />
                )}
              </Show>

              <For each={geom().slots}>
                {(slot) => (
                  <Show
                    when={slot.kind === 'item' ? slot.item : undefined}
                    fallback={
                      <g
                        class={styles.satNode}
                        data-read-only-ok="true"
                        data-test-id="orbit-satellite-more"
                        tabIndex={0}
                        role="button"
                        aria-label={`View ${slot.extraCount} more items in ${geom().cluster.name}`}
                        onMouseEnter={cancelLeave}
                        onClick={(e) => {
                          e.stopPropagation()
                          props.onLockCluster(geom().cluster.id)
                          props.onShowAllInList?.(geom().cluster.id)
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            props.onLockCluster(geom().cluster.id)
                            props.onShowAllInList?.(geom().cluster.id)
                          }
                        }}
                      >
                        <line
                          x1={slot.x1.toFixed(1)}
                          y1={slot.y1.toFixed(1)}
                          x2={slot.x2.toFixed(1)}
                          y2={slot.y2.toFixed(1)}
                          stroke={geom().cluster.colorVar}
                          stroke-width="1.25"
                          opacity="0.6"
                        />
                        <circle
                          cx={slot.sx.toFixed(1)}
                          cy={slot.sy.toFixed(1)}
                          r={SAT_DISC_R}
                          class={styles.satDisc}
                          stroke={geom().cluster.colorVar}
                        />
                        <text
                          x={slot.sx.toFixed(1)}
                          y={(slot.sy + 4).toFixed(1)}
                          text-anchor="middle"
                          class={styles.satMoreCount}
                        >
                          +{slot.extraCount}
                        </text>
                        <text
                          x={slot.tx.toFixed(1)}
                          y={slot.ty.toFixed(1)}
                          text-anchor={slot.anchor}
                          class={styles.satLabelName}
                        >
                          +{slot.extraCount} more
                        </text>
                        <text
                          x={slot.tx.toFixed(1)}
                          y={(slot.ty + 13).toFixed(1)}
                          text-anchor={slot.anchor}
                          class={styles.satLabelMeta}
                        >
                          View in list
                        </text>
                      </g>
                    }
                  >
                    {(itemAccessor) => {
                      const item = itemAccessor()
                      const shortName = truncateText(item.name, 16)
                      const metaLabel = `${wholeMoney(itemMonthlyEquiv(item))}/mo · ${compactDueWords(item, today())}`
                      return (
                        <g
                          class={styles.satNode}
                          data-read-only-ok="true"
                          data-test-id={`orbit-satellite-${item.id}`}
                          tabIndex={0}
                          role="button"
                          aria-label={`Open ${item.name}, ${formatCurrency(item.amount, getLocalCurrency())}`}
                          onMouseEnter={cancelLeave}
                          onClick={(e) => {
                            e.stopPropagation()
                            props.onOpenItem(item.id)
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              props.onOpenItem(item.id)
                            }
                          }}
                        >
                          <line
                            x1={slot.x1.toFixed(1)}
                            y1={slot.y1.toFixed(1)}
                            x2={slot.x2.toFixed(1)}
                            y2={slot.y2.toFixed(1)}
                            stroke={geom().cluster.colorVar}
                            stroke-width="1.25"
                            opacity="0.6"
                          />
                          <circle
                            cx={slot.sx.toFixed(1)}
                            cy={slot.sy.toFixed(1)}
                            r={SAT_DISC_R}
                            class={styles.satDisc}
                            stroke={slot.isSoonest ? 'var(--accent-warm)' : geom().cluster.colorVar}
                          />
                          <g
                            transform={`translate(${(slot.sx - 8).toFixed(1)}, ${(slot.sy - 8).toFixed(1)})`}
                          >
                            <RecurringBrandSvgGlyph item={item} size={16} />
                          </g>
                          <Show when={slot.isSoonest}>
                            <circle
                              cx={(slot.sx + 11).toFixed(1)}
                              cy={(slot.sy - 11).toFixed(1)}
                              r="4.5"
                              fill="var(--accent-warm)"
                              stroke="var(--card-bg)"
                              stroke-width="1.8"
                              data-warm-touch="true"
                            />
                          </Show>
                          <text
                            x={slot.tx.toFixed(1)}
                            y={slot.ty.toFixed(1)}
                            text-anchor={slot.anchor}
                            class={styles.satLabelName}
                          >
                            {shortName}
                          </text>
                          <text
                            x={slot.tx.toFixed(1)}
                            y={(slot.ty + 13).toFixed(1)}
                            text-anchor={slot.anchor}
                            class={styles.satLabelMeta}
                            classList={{ [styles.satLabelWarm]: slot.isSoonest }}
                          >
                            {metaLabel}
                          </text>
                        </g>
                      )
                    }}
                  </Show>
                )}
              </For>
            </g>
          )}
        </Show>
      </svg>

      {/* Mobile-only 44px-target expanded cluster breakdown tray (hidden on desktop so cards stay height-aligned) */}
      <Show when={lockedCluster()}>
        {(cluster) => (
          <div class={styles.expandedTray} data-test-id="expanded-cluster-tray">
            <div class={styles.expandedTrayHead}>
              <span class={styles.expandedTrayTitle}>
                <span class={styles.chipDot} style={{ background: cluster().colorVar }} />
                <span>
                  {cluster().name} · {formatCurrency(cluster().monthlyTotal, getLocalCurrency())}/mo
                </span>
              </span>
              <button
                type="button"
                class={`${shell.btnSecondary} ${styles.trayClearBtn}`}
                data-read-only-ok="true"
                onClick={clearSelection}
              >
                Clear
              </button>
            </div>
            <div class={styles.expandedTrayList}>
              <For each={cluster().items}>
                {(item) => (
                  <div
                    class={styles.expandedTrayItem}
                    data-test-id={`orbit-tray-item-${item.id}`}
                    onClick={() => {
                      props.onOpenItem(item.id)
                    }}
                  >
                    <span class={styles.trayItemLeft}>
                      <RecurringIconTile item={item} size="mini" paid={item.paid} />
                      <span class={styles.trayItemCopy}>
                        <button
                          type="button"
                          class={styles.trayItemOpenBtn}
                          data-read-only-ok="true"
                          onClick={(e) => {
                            e.stopPropagation()
                            props.onOpenItem(item.id)
                          }}
                        >
                          {item.name}
                        </button>
                        <span class={styles.trayItemMeta}>
                          {compactDueWords(item, today())} ·{' '}
                          {item.frequency === 'yearly' ? 'Yearly' : 'Monthly'}
                        </span>
                      </span>
                    </span>
                    <span class={styles.trayItemAmount}>
                      {formatCurrency(itemMonthlyEquiv(item), getLocalCurrency())}/mo
                    </span>
                  </div>
                )}
              </For>
            </div>
          </div>
        )}
      </Show>

      {/* Cluster quick-select chips */}
      <div
        class={styles.orbitClusterChips}
        role="group"
        aria-label="Cluster quick select"
        data-test-id="orbit-cluster-chips"
      >
        <button
          type="button"
          class={styles.clusterChip}
          classList={{ [styles.clusterChipActive]: props.lockedClusterId === null }}
          data-read-only-ok="true"
          data-test-id="orbit-chip-all"
          aria-pressed={props.lockedClusterId === null}
          onClick={clearSelection}
        >
          All ({props.model.activeItems.length})
        </button>
        <For each={props.model.clusters}>
          {(c) => {
            const active = () => props.lockedClusterId === c.id
            return (
              <button
                type="button"
                class={styles.clusterChip}
                classList={{ [styles.clusterChipActive]: active() }}
                data-read-only-ok="true"
                data-test-id={`orbit-chip-${c.id}`}
                aria-pressed={active()}
                onClick={() => {
                  toggleClusterLock(c.id)
                }}
              >
                <span class={styles.chipDot} style={{ background: c.colorVar }} />
                <span>{c.shortName}</span>
                <span class={styles.chipAmount}>{wholeMoney(c.monthlyTotal)}</span>
              </button>
            )
          }}
        </For>
      </div>
    </div>
  )
}
