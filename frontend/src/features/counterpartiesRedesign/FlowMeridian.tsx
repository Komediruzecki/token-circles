/**
 * FlowMeridian: fixed-typography directional cash-flow chart for Counterparties.
 *
 * Renders up to 7 top entities (5 on a phone) on a crisp CSS grid with flat bar tracks extending
 * left for net Paid out and right for net Received, sized proportionally with
 * entry-count dots and zero SVG viewBox blowup or neon blur filters.
 *
 * On a phone each row is a 44 px touch target, and seven of them with the header and the footer
 * were 362 px tall at 360 and 390 px wide, past the 360 px the card has
 * (flow-meridian-phone.spec.ts). Five rows fit, and the footer counts the rest.
 */
import { createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js'
import { compareText } from '../../../../shared/i18n/format'
import { slots, withSlots } from '../../core/richText'
import { COUNTERPARTIES } from './counterparties.messages'
import styles from './CounterpartiesRedesign.module.css'
import { fmtCompactSigned, fmtExact } from './counterpartyData'
import type { CounterpartyEntity } from './counterpartyData'

export interface FlowMeridianProps {
  rows: readonly CounterpartyEntity[]
  totalPoolCount: number
  selectedName: string | null
  onSelect: (name: string) => void
}

const MAX_ROWS = 7
const PHONE_ROWS = 5

/** Whether the screen is phone-sized, as the stylesheet's 768 px breakpoint reads it. */
function createPhoneWidth() {
  const [phone, setPhone] = createSignal(false)
  onMount(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(max-width: 768px)')
    const sync = () => setPhone(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    onCleanup(() => {
      mq.removeEventListener('change', sync)
    })
  })
  return phone
}

export default function FlowMeridian(props: FlowMeridianProps) {
  const [hoveredName, setHoveredName] = createSignal<string | null>(null)
  const phone = createPhoneWidth()

  const plotted = createMemo(() =>
    [...props.rows]
      .filter((r) => Math.abs(r.net) >= 0.01)
      .sort((a, b) => Math.abs(b.net) - Math.abs(a.net) || compareText(a.name, b.name))
      .slice(0, phone() ? PHONE_ROWS : MAX_ROWS)
  )

  const scales = createMemo(() => {
    const list = plotted()
    const maxIn = list.reduce((m, r) => (r.net > 0 ? Math.max(m, r.net) : m), 0) || 1
    const maxOut = list.reduce((m, r) => (r.net < 0 ? Math.max(m, Math.abs(r.net)) : m), 0) || 1
    const maxTx = list.reduce((m, r) => Math.max(m, r.count), 1)
    return { maxIn, maxOut, maxTx }
  })

  const hoveredRow = createMemo(() => {
    const name = hoveredName()
    if (!name) return null
    return plotted().find((r) => r.name === name) ?? null
  })

  const extraCount = () => Math.max(0, props.totalPoolCount - plotted().length)

  return (
    <div class={styles.meridianGraphic} data-test-id="flow-meridian">
      <div class={styles.meridianHead} aria-hidden="true">
        <span class={styles.meridianAxisCol}>{COUNTERPARTIES.entity}</span>
        <div class={styles.meridianAxisPair}>
          <span class={styles.meridianAxisLeft}>{COUNTERPARTIES.paidOut}</span>
          <span />
          <span class={styles.meridianAxisRight}>{COUNTERPARTIES.received}</span>
        </div>
        <span class={`${styles.meridianAxisCol} ${styles.meridianAxisColRight}`}>
          {COUNTERPARTIES.net}
        </span>
      </div>

      <Show
        when={plotted().length > 0}
        fallback={
          <div class={styles.emptyFilterState} data-test-id="meridian-empty">
            <p class={styles.emptyFilterCopy}>{COUNTERPARTIES.noFlow}</p>
          </div>
        }
      >
        <div class={styles.meridianList}>
          <For each={plotted()}>
            {(row) => {
              const isPos = () => row.net > 0
              const pct = () => {
                const { maxIn, maxOut } = scales()
                const ratio = Math.abs(row.net) / (isPos() ? maxIn : maxOut)
                return Math.max(16, Math.min(92, Math.round(14 + Math.pow(ratio, 0.55) * 78)))
              }
              const dotSize = () => {
                const { maxTx } = scales()
                return Math.round(7 + Math.sqrt(row.count / maxTx) * 5)
              }
              const isActive = () => props.selectedName === row.name
              const isDim = () => hoveredName() !== null && hoveredName() !== row.name

              return (
                <div
                  class={styles.meridianRow}
                  classList={{
                    [styles.meridianRowActive]: isActive(),
                    [styles.meridianRowDim]: isDim(),
                  }}
                  data-test-id="meridian-row"
                  onMouseEnter={() => setHoveredName(row.name)}
                  onMouseLeave={() => setHoveredName(null)}
                  onClick={() => {
                    props.onSelect(row.name)
                  }}
                >
                  <button
                    type="button"
                    class={styles.meridianNameBtn}
                    title={row.name}
                    data-test-id="meridian-row-btn"
                    data-read-only-ok=""
                    onClick={(e) => {
                      e.stopPropagation()
                      props.onSelect(row.name)
                    }}
                  >
                    {row.name}
                  </button>

                  <span class={styles.meridianTrack} aria-hidden="true">
                    <span class={`${styles.meridianHalf} ${styles.meridianHalfLeft}`}>
                      <span class={styles.meridianBaseline} />
                      <Show when={!isPos()}>
                        <span
                          class={`${styles.meridianBar} ${styles.meridianBarExpense}`}
                          style={{ width: `${pct()}%` }}
                        >
                          <span
                            class={styles.meridianDot}
                            style={{ width: `${dotSize()}px`, height: `${dotSize()}px` }}
                          />
                        </span>
                      </Show>
                    </span>
                    <span class={styles.meridianAxisLine} />
                    <span class={`${styles.meridianHalf} ${styles.meridianHalfRight}`}>
                      <span class={styles.meridianBaseline} />
                      <Show when={isPos()}>
                        <span
                          class={`${styles.meridianBar} ${styles.meridianBarIncome}`}
                          style={{ width: `${pct()}%` }}
                        >
                          <span
                            class={styles.meridianDot}
                            style={{ width: `${dotSize()}px`, height: `${dotSize()}px` }}
                          />
                        </span>
                      </Show>
                    </span>
                  </span>

                  <span
                    class={styles.meridianVal}
                    classList={{
                      [styles.toneIncome]: isPos(),
                      [styles.toneExpense]: !isPos(),
                    }}
                  >
                    {fmtCompactSigned(row.net)}
                  </span>
                </div>
              )
            }}
          </For>
        </div>
      </Show>

      <div class={styles.meridianFooter} data-test-id="meridian-footer">
        <Show
          when={hoveredRow()}
          fallback={
            <>
              <span>{COUNTERPARTIES.dotSize}</span>
              <Show when={extraCount() > 0}>
                <span>{COUNTERPARTIES.moreInList({ n: String(extraCount()) })}</span>
              </Show>
            </>
          }
        >
          {(row) => (
            <span class={styles.meridianHoverDetail}>
              {withSlots(
                COUNTERPARTIES.hovered(row().count, {
                  ...slots('name'),
                  n: String(row().count),
                  received: fmtExact(row().incoming),
                  paid: fmtExact(row().outgoing),
                }),
                { name: () => <strong>{row().name}</strong> }
              )}
            </span>
          )}
        </Show>
      </div>
    </div>
  )
}
