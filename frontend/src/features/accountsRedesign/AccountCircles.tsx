/**
 * Flat whole-unit AccountCircles (Pillar A of Wave-2 redesign).
 *
 * Clean flat SVG (viewBox 360x360, C = 180, CORE_R = 68, ORBIT_R = 132 for <= 6 accounts or
 * dual-ring [116, 148] for > 6). Zero <filter> glow, zero radial blur halos, zero backdrop-filter.
 * Uses cool satellite palette hues strictly distinct from --accent-warm so warm amber stays
 * reserved exclusively for the single flagged balance-check / waiting-rows indicator.
 */
import { createMemo, createSignal, For, Show } from 'solid-js'
import { ChartFrame, ChartTooltip } from '../../components/charts'
import { knownAccountType } from '../../core/accountTypes'
import { formatCurrency, getLocalCurrency } from '../../core/api'
import styles from './AccountsRedesign.module.css'
import type { AccountType } from '../../../../shared/accountSchema'
import type { TooltipEntry } from '../../components/charts'

export interface AccountCircleItem {
  id: number
  name: string
  type: string
  balance: number
  bank_name?: string | null
}

export interface AccountCirclesProps {
  accounts: readonly AccountCircleItem[]
  hoveredId?: number | null
  onHoverChange?: (id: number | null) => void
  onSelect: (id: number) => void
  /**
   * What the middle names: net worth when the circles are all of it, "money" when net worth also
   * holds a home or loans that are no circle (the middle is always what the circles add up to).
   */
  centerLabel?: 'net worth' | 'money'
}

/** Whole-unit money formatting (no cents, e.g. €170,264), normalizing -0 to 0. */
export function wholeMoney(amount: number): string {
  const rounded = Math.round(amount)
  const normalized = Object.is(rounded, -0) ? 0 : rounded
  return formatCurrency(normalized, getLocalCurrency()).replace(/[.,]00(?=\D*$)/, '')
}

/** Adaptive core font size inside CORE_R = 68 (136px diameter) across 4-to-9-digit totals. */
export function coreFontSizeFor(label: string): number {
  if (label.length <= 8) return 21
  if (label.length <= 10) return 18
  return 15
}

// Cool distinct palette tokens: strictly no warm amber (--accent-warm stays reserved for flagged checks).
const CIRCLE_TYPE_META: Record<AccountType, { fill: string; label: string }> = {
  giro: { fill: 'var(--primary)', label: 'Checking' },
  savings: { fill: '#2fb886', label: 'Savings' },
  ib: { fill: '#38a8c7', label: 'Investment' },
  cash: { fill: '#9b82f3', label: 'Cash' },
  credit: { fill: '#e26b82', label: 'Credit Card' },
  // A property is no circle of its own (the circles hold money); its colour is the plain one.
  property: { fill: '#7d91b5', label: 'Property' },
}

const PLAIN_CIRCLE_META = { fill: '#7d91b5', label: 'Other account' }

export function accountCircleMeta(type: string): { fill: string; label: string } {
  const known = knownAccountType(type)
  return known ? CIRCLE_TYPE_META[known] : PLAIN_CIRCLE_META
}

export const CIRCLES_VIEWBOX = 360
export const CIRCLES_CENTER = 180
export const CIRCLES_CORE_R = 68
export const CIRCLES_SINGLE_ORBIT_R = 132
export const CIRCLES_DUAL_ORBIT_R = [116, 148] as const

export default function AccountCircles(props: AccountCirclesProps) {
  const [localHover, setLocalHover] = createSignal<number | null>(null)
  const [tooltip, setTooltip] = createSignal<{
    title: string
    entries: TooltipEntry[]
    xPercent: number
    yPercent: number
  } | null>(null)

  const activeHover = () => props.hoveredId ?? localHover()

  const setHover = (id: number | null) => {
    setLocalHover(id)
    props.onHoverChange?.(id)
  }

  const model = createMemo(() => {
    const valid = props.accounts.filter((a) => Number.isFinite(a.balance))
    const total = valid.reduce((sum, a) => sum + a.balance, 0)
    const maxAbs = Math.max(1, ...valid.map((a) => Math.abs(a.balance)))
    const sorted = [...valid].sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance))
    const dual = sorted.length > 6
    const ringRadii: readonly number[] = dual ? CIRCLES_DUAL_ORBIT_R : [CIRCLES_SINGLE_ORBIT_R]

    const innerCount = dual ? Math.ceil(sorted.length / 2) : sorted.length
    const outerCount = dual ? sorted.length - innerCount : 0

    const nodes = sorted.map((account, index) => {
      const ring = dual && index >= innerCount ? 1 : 0
      const idxOnRing = ring === 0 ? index : index - innerCount
      const perRing = ring === 0 ? innerCount : outerCount
      const stagger = ring === 1 && perRing > 0 ? Math.PI / perRing : 0
      const angle = (idxOnRing / Math.max(1, perRing)) * Math.PI * 2 - Math.PI / 2 + stagger
      const orbitR = ringRadii[ring]!
      const rad = dual
        ? 8 + Math.sqrt(Math.abs(account.balance) / maxAbs) * 11
        : 9 + Math.sqrt(Math.abs(account.balance) / maxAbs) * 14
      const meta = accountCircleMeta(account.type)

      return {
        ...account,
        meta,
        x: CIRCLES_CENTER + Math.cos(angle) * orbitR,
        y: CIRCLES_CENTER + Math.sin(angle) * orbitR,
        rad,
      }
    })

    const totalLabel = wholeMoney(total)
    const coreFontSize = coreFontSizeFor(totalLabel)
    const countLabel = `${valid.length} ${valid.length === 1 ? 'account' : 'accounts'}`

    return { total, totalLabel, coreFontSize, countLabel, ringRadii, nodes }
  })

  const isDimmed = (id: number) => activeHover() !== null && activeHover() !== id

  const showNodeTooltip = (node: ReturnType<typeof model>['nodes'][number]) => {
    setHover(node.id)
    setTooltip({
      title: node.name,
      entries: [
        { label: 'Type', value: node.meta.label },
        {
          label: 'Balance',
          value: formatCurrency(node.balance, getLocalCurrency()),
          tone: node.balance < 0 ? 'negative' : 'default',
        },
      ],
      xPercent: (node.x / CIRCLES_VIEWBOX) * 100,
      yPercent: (node.y / CIRCLES_VIEWBOX) * 100,
    })
  }

  const clearNodeHover = () => {
    setHover(null)
    setTooltip(null)
  }

  return (
    <Show
      when={model().nodes.length > 0}
      fallback={<p class={styles.emptyFilterCopy}>No accounts to plot yet.</p>}
    >
      <div class={styles.constellationWrap}>
        <ChartFrame
          sentence={`Account circles showing ${props.centerLabel ?? 'net worth'} ${model().totalLabel} across ${model().countLabel}`}
          testId="account-circles-chart"
        >
          <svg
            class={styles.constellationSvg}
            viewBox={`0 0 ${CIRCLES_VIEWBOX} ${CIRCLES_VIEWBOX}`}
            role="img"
            aria-label={`Account circles showing ${props.centerLabel ?? 'net worth'} ${model().totalLabel}`}
          >
            {/* Clean flat dotted orbit tracks */}
            <For each={model().ringRadii}>
              {(r) => (
                <circle cx={CIRCLES_CENTER} cy={CIRCLES_CENTER} r={r} class={styles.orbitTrack} />
              )}
            </For>

            {/* Hairline radial connectors */}
            <For each={model().nodes}>
              {(node) => (
                <line
                  x1={CIRCLES_CENTER}
                  y1={CIRCLES_CENTER}
                  x2={node.x.toFixed(1)}
                  y2={node.y.toFixed(1)}
                  stroke={node.meta.fill}
                  stroke-width="1"
                  opacity={isDimmed(node.id) ? 0.08 : 0.25}
                />
              )}
            </For>

            {/* Flat inner core ring with generous horizontal padding */}
            <circle
              cx={CIRCLES_CENTER}
              cy={CIRCLES_CENTER}
              r={CIRCLES_CORE_R}
              class={`${styles.coreRing} tc-core`}
            />
            <text
              x={CIRCLES_CENTER}
              y={CIRCLES_CENTER - 8}
              text-anchor="middle"
              class={styles.coreValue}
              data-test-id="account-circles-total"
              style={{ 'font-size': `${model().coreFontSize}px` }}
            >
              {model().totalLabel}
            </text>
            <text
              x={CIRCLES_CENTER}
              y={CIRCLES_CENTER + 18}
              text-anchor="middle"
              class={styles.coreLabel}
            >
              {(props.centerLabel ?? 'net worth').toUpperCase()}
            </text>
            <text
              x={CIRCLES_CENTER}
              y={CIRCLES_CENTER + 39}
              text-anchor="middle"
              class={styles.coreSub}
            >
              {model().countLabel}
            </text>

            {/* Flat matte clickable satellite discs */}
            <For each={model().nodes}>
              {(node) => (
                <g
                  class={styles.circleNode}
                  classList={{ [styles.circleNodeDim]: isDimmed(node.id) }}
                  tabIndex={0}
                  role="button"
                  aria-label={`${node.name}: ${wholeMoney(node.balance)}. Open account details.`}
                  data-test-id={`account-circle-node-${node.id}`}
                  onClick={() => {
                    props.onSelect(node.id)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      props.onSelect(node.id)
                    }
                  }}
                  onMouseEnter={() => {
                    showNodeTooltip(node)
                  }}
                  onMouseLeave={clearNodeHover}
                  onFocus={() => {
                    showNodeTooltip(node)
                  }}
                  onBlur={clearNodeHover}
                >
                  <circle
                    cx={node.x.toFixed(1)}
                    cy={node.y.toFixed(1)}
                    r={(node.rad + 5).toFixed(1)}
                    class={styles.circleNodeFocusRing}
                  />
                  <circle
                    cx={node.x.toFixed(1)}
                    cy={node.y.toFixed(1)}
                    r={(node.rad + 4).toFixed(1)}
                    fill={node.meta.fill}
                    opacity="0.14"
                    class="tc-rim"
                  />
                  <circle
                    cx={node.x.toFixed(1)}
                    cy={node.y.toFixed(1)}
                    r={node.rad.toFixed(1)}
                    fill={node.meta.fill}
                    stroke="var(--card-bg)"
                    stroke-width="1.5"
                    class="tc-enamel"
                  />
                  <circle
                    cx={node.x.toFixed(1)}
                    cy={node.y.toFixed(1)}
                    r={node.rad.toFixed(1)}
                    class="tc-gloss"
                  />
                </g>
              )}
            </For>
          </svg>

          <Show when={tooltip()}>
            {(tip) => (
              <ChartTooltip
                visible={true}
                xPercent={tip().xPercent}
                yPercent={tip().yPercent}
                title={tip().title}
                entries={tip().entries}
              />
            )}
          </Show>
        </ChartFrame>

        {/* Compact 2-column desktop legend (hidden on mobile where directory sits directly below) */}
        <div class={styles.constellationLegend} data-test-id="account-circles-legend">
          <For each={model().nodes}>
            {(node) => (
              <button
                type="button"
                class={styles.legendItem}
                classList={{ [styles.legendItemActive]: activeHover() === node.id }}
                onClick={() => {
                  props.onSelect(node.id)
                }}
                onMouseEnter={() => {
                  setHover(node.id)
                }}
                onMouseLeave={() => {
                  setHover(null)
                }}
              >
                <span class={styles.legendLeft}>
                  <span class={styles.legendDot} style={{ background: node.meta.fill }} />
                  <span class={styles.legendName}>{node.name}</span>
                  <span class={styles.srOnly} data-test-id="constellation-type">
                    {node.meta.label}
                  </span>
                </span>
                <span
                  class={styles.legendAmount}
                  classList={{ [styles.toneExpense]: node.balance < 0 }}
                >
                  {wholeMoney(node.balance)}
                </span>
              </button>
            )}
          </For>
        </div>
      </div>
    </Show>
  )
}
