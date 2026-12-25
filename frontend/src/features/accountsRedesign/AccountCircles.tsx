/**
 * The account circles: every account that holds money is a circle on an orbit round what they add up to,
 * as large as its balance and with the icon of its kind inside. Drawn as the wheel of bills is, in one ink
 * (billsRedesign/RecurringOrbit.tsx). Past six accounts they stand on two orbits.
 */
import { createMemo, createSignal, For, Show } from 'solid-js'
import { ChartFrame, ChartTooltip } from '../../components/charts'
import { accountTypeIcon, knownAccountType } from '../../core/accountTypes'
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

/** The size of the sum in the middle, in the drawing's units: smaller the longer it is. */
export function coreFontSizeFor(label: string): number {
  if (label.length <= 8) return 28
  if (label.length <= 10) return 24
  return 20
}

const TYPE_LABELS: Record<AccountType, string> = {
  giro: 'Checking',
  savings: 'Savings',
  ib: 'Investment',
  cash: 'Cash',
  credit: 'Credit Card',
  property: 'Property',
}

function typeLabel(type: string): string {
  const known = knownAccountType(type)
  return known ? TYPE_LABELS[known] : 'Other account'
}

/** An account's kind as its icon, in the ink of what it stands in. */
function TypeIcon(props: { type: string; size: number }) {
  return (
    <svg
      width={props.size}
      height={props.size}
      viewBox="0 0 24 24"
      class={styles.circleIcon}
      aria-hidden="true"
    >
      <path d={accountTypeIcon(props.type)} />
    </svg>
  )
}

export const CIRCLES_VIEWBOX = 360
export const CIRCLES_CENTER = 180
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
      const part = Math.sqrt(Math.abs(account.balance) / maxAbs)
      const rad = dual ? 13 + part * 6 : 17 + part * 10

      return {
        ...account,
        kind: typeLabel(account.type),
        x: CIRCLES_CENTER + Math.cos(angle) * orbitR,
        y: CIRCLES_CENTER + Math.sin(angle) * orbitR,
        rad,
        // A finger's room round a small circle, up to the next one.
        reach: Math.max(rad, dual ? 16 : 26),
        icon: dual ? 17 : 21,
      }
    })

    const totalLabel = wholeMoney(total)
    const coreFontSize = coreFontSizeFor(totalLabel)
    const countLabel = `${valid.length} ${valid.length === 1 ? 'account' : 'accounts'}`

    // The drawing is as tall as what stands in it, so that it is in the middle of its card.
    const orbit = ringRadii[ringRadii.length - 1]!
    const top = Math.min(CIRCLES_CENTER - orbit, ...nodes.map((n) => n.y - n.rad)) - 2
    const bottom = Math.max(CIRCLES_CENTER + orbit, ...nodes.map((n) => n.y + n.rad)) + 2

    return { totalLabel, coreFontSize, countLabel, ringRadii, nodes, top, height: bottom - top }
  })

  const showNodeTooltip = (node: ReturnType<typeof model>['nodes'][number]) => {
    setHover(node.id)
    setTooltip({
      title: node.name,
      entries: [
        { label: 'Type', value: node.kind },
        {
          label: 'Balance',
          value: formatCurrency(node.balance, getLocalCurrency()),
          tone: node.balance < 0 ? 'negative' : 'default',
        },
      ],
      xPercent: (node.x / CIRCLES_VIEWBOX) * 100,
      yPercent: ((node.y - model().top) / model().height) * 100,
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
            viewBox={`0 ${model().top.toFixed(1)} ${CIRCLES_VIEWBOX} ${model().height.toFixed(1)}`}
            role="img"
            aria-label={`Account circles showing ${props.centerLabel ?? 'net worth'} ${model().totalLabel}`}
          >
            <For each={model().ringRadii}>
              {(r) => (
                <circle cx={CIRCLES_CENTER} cy={CIRCLES_CENTER} r={r} class={styles.orbitTrack} />
              )}
            </For>

            <text
              x={CIRCLES_CENTER}
              y={CIRCLES_CENTER - 14}
              text-anchor="middle"
              class={styles.coreValue}
              data-test-id="account-circles-total"
              style={{ 'font-size': `${model().coreFontSize}px` }}
            >
              {model().totalLabel}
            </text>
            <text
              x={CIRCLES_CENTER}
              y={CIRCLES_CENTER + 13}
              text-anchor="middle"
              class={styles.coreLabel}
            >
              {props.centerLabel === 'money' ? 'Money' : 'Net worth'}
            </text>
            <text
              x={CIRCLES_CENTER}
              y={CIRCLES_CENTER + 33}
              text-anchor="middle"
              class={styles.coreLabel}
            >
              {model().countLabel}
            </text>

            <For each={model().nodes}>
              {(node) => (
                <g
                  class={styles.circleNode}
                  classList={{ [styles.circleNodeOn]: activeHover() === node.id }}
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
                    r={node.rad.toFixed(1)}
                    class={styles.circleNodeDisc}
                  />
                  <circle
                    cx={node.x.toFixed(1)}
                    cy={node.y.toFixed(1)}
                    r={node.reach.toFixed(1)}
                    class={styles.circleNodeReach}
                  />
                  <g
                    transform={`translate(${(node.x - node.icon / 2).toFixed(1)} ${(node.y - node.icon / 2).toFixed(1)})`}
                  >
                    <TypeIcon type={node.type} size={node.icon} />
                  </g>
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
                  <TypeIcon type={node.type} size={16} />
                  <span class={styles.legendName}>{node.name}</span>
                  <span class={styles.srOnly} data-test-id="constellation-type">
                    {node.kind}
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
