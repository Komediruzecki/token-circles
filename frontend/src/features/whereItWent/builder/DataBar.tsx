import { For, Show } from 'solid-js'
import deck from '../../../components/deck/Deck.module.css'
import { onRadioGroupKey } from '../../../components/deck/DeckParts'
import { markCardReturn } from '../../../core/cardReturn'
import { setStorageMode } from '../../../core/storage/storageFactory'
import { formatMonthLabel } from '../copy'
import { saveDraft } from '../draft'
import styles from '../WhereItWent.module.css'
import type { CardStore } from '../createCard'

export function DataBar(props: { store: CardStore; onFilled?: () => void }) {
  const real = () => props.store.realState()
  const avail = () => real().availability
  const profiles = () => props.store.profiles()

  const openSignIn = () => {
    if (!props.store.isExample() && !props.store.input().realPeriod) {
      saveDraft(props.store.input())
    }
    markCardReturn()
    const av = avail()
    if (av?.kind === 'none' && av.workspace !== 'unknown') {
      setStorageMode('self-hosted')
    }
    window.location.href = '/'
  }

  const statusText = () => {
    const rp = props.store.input().realPeriod
    if (!rp) return ''
    const period = props.store.input().period
    const counts =
      period === 'year' ? rp.yearCounts : period === 'month' ? rp.monthCounts : rp.bothCounts
    let base: string
    if (period === 'year') {
      base = `${rp.rangeLabel}, ${rp.yearCounts.entries} entries`
    } else if (period === 'month') {
      base = `${formatMonthLabel(rp.month)}, ${rp.monthCounts.entries} entries`
    } else {
      base = `${formatMonthLabel(rp.month)} (${rp.monthCounts.entries}) and ${rp.rangeLabel} (${rp.yearCounts.entries} entries)`
    }
    const notes: string[] = []
    if (counts.transfersLeftOut > 0) notes.push(`${counts.transfersLeftOut} transfers left out`)
    if (counts.estimated > 0) notes.push(`${counts.estimated} converted at estimate`)
    return notes.length > 0 ? `${base} (${notes.join(', ')})` : base
  }

  const hasProfiles = () => {
    const av = avail()
    return av !== null && (av.kind === 'cloud' || av.kind === 'local')
  }

  return (
    <div class={styles.dataBar} data-test-id="where-it-went-data-bar">
      <Show
        when={avail() !== null}
        fallback={<div class={styles.dataBarPlaceholder} aria-hidden="true" />}
      >
        <Show
          when={hasProfiles()}
          fallback={
            <Show
              when={avail()?.kind === 'unanswered'}
              fallback={
                <Show
                  when={avail()?.kind === 'totals-only'}
                  fallback={
                    <div class={styles.dataBarEmpty}>
                      <button
                        type="button"
                        class={styles.signInLink}
                        data-test-id="wiw-signin-link"
                        onClick={openSignIn}
                      >
                        Sign in to fill this from your entries
                      </button>
                    </div>
                  }
                >
                  <p class={styles.dataStatus}>
                    Your profiles are set to Totals only, so individual entries aren&apos;t
                    available here.
                  </p>
                </Show>
              }
            >
              <div class={styles.dataBarMeta}>
                <p class={styles.dataStatus}>
                  {avail()?.kind === 'unanswered' &&
                  (avail() as { kind: 'unanswered'; why: 'network' | 'server' }).why === 'network'
                    ? "Couldn't reach Token Circles. Check your connection."
                    : "Token Circles isn't answering right now."}
                </p>
                <button
                  type="button"
                  class={styles.textLink}
                  onClick={() => {
                    void props.store.discoverEntries()
                  }}
                >
                  Try again
                </button>
              </div>
            </Show>
          }
        >
          <Show
            when={real().active}
            fallback={
              <div class={styles.dataBarReady}>
                <Show when={profiles().length > 1}>
                  <select
                    class={styles.compactSelect}
                    aria-label="Profile"
                    disabled={real().loading}
                    value={String(real().profileId ?? '')}
                    onChange={(e) => {
                      const id = Number.parseInt(e.currentTarget.value, 10)
                      if (Number.isInteger(id)) {
                        void props.store.fillFromEntries(id).then(() => {
                          if (props.store.realState().active) props.onFilled?.()
                        })
                      }
                    }}
                  >
                    <For each={profiles()}>
                      {(p) => (
                        <option
                          value={String(p.id)}
                          selected={String(p.id) === String(real().profileId ?? '')}
                        >
                          {p.name}
                        </option>
                      )}
                    </For>
                  </select>
                </Show>
                <button
                  type="button"
                  class={deck.btnSecondary}
                  data-test-id="wiw-fill-entries"
                  disabled={real().loading}
                  onClick={() => {
                    void props.store.fillFromEntries().then(() => {
                      if (props.store.realState().active) props.onFilled?.()
                    })
                  }}
                >
                  {real().loading ? 'Reading entries...' : 'Fill from my entries'}
                </button>
              </div>
            }
          >
            <div class={styles.dataBarActive}>
              <div class={styles.dataBarControls}>
                <Show when={profiles().length > 1}>
                  <select
                    class={styles.compactSelect}
                    aria-label="Profile"
                    disabled={real().loading}
                    value={String(real().profileId ?? '')}
                    onChange={(e) => {
                      const id = Number.parseInt(e.currentTarget.value, 10)
                      if (Number.isInteger(id)) {
                        void props.store.fillFromEntries(id).then(() => {
                          if (props.store.realState().active) props.onFilled?.()
                        })
                      }
                    }}
                  >
                    <For each={profiles()}>
                      {(p) => (
                        <option
                          value={String(p.id)}
                          selected={String(p.id) === String(real().profileId ?? '')}
                        >
                          {p.name}
                        </option>
                      )}
                    </For>
                  </select>
                </Show>

                <Show when={real().months.length > 0 && props.store.input().period !== 'year'}>
                  <select
                    class={styles.compactSelect}
                    aria-label="Month"
                    disabled={real().loading}
                    value={real().selectedMonth}
                    onChange={(e) => {
                      props.store.selectRealMonth(e.currentTarget.value)
                    }}
                  >
                    <For each={real().months}>
                      {(ym) => <option value={ym}>{formatMonthLabel(ym)}</option>}
                    </For>
                  </select>
                </Show>

                <Show when={real().years.length > 0 && props.store.input().period !== 'month'}>
                  <select
                    class={styles.compactSelect}
                    aria-label="Year"
                    disabled={real().loading}
                    value={String(real().selectedYear)}
                    onChange={(e) => {
                      const yr = Number.parseInt(e.currentTarget.value, 10)
                      if (Number.isInteger(yr)) props.store.selectRealYear(yr)
                    }}
                  >
                    <For each={real().years}>{(y) => <option value={String(y)}>{y}</option>}</For>
                  </select>
                </Show>
              </div>

              <div class={styles.dataBarMeta}>
                <div
                  class={deck.chipRow}
                  role="radiogroup"
                  aria-label="Label mode"
                  onKeyDown={onRadioGroupKey(
                    ['groups', 'categories'] as const,
                    () => props.store.input().grouping,
                    (next) => {
                      props.store.setGrouping(next)
                    }
                  )}
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={props.store.input().grouping === 'groups'}
                    class={deck.chip}
                    classList={{ [deck.chipOn]: props.store.input().grouping === 'groups' }}
                    onClick={() => {
                      props.store.setGrouping('groups')
                    }}
                  >
                    Groups
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={props.store.input().grouping === 'categories'}
                    class={deck.chip}
                    classList={{ [deck.chipOn]: props.store.input().grouping === 'categories' }}
                    onClick={() => {
                      props.store.setGrouping('categories')
                    }}
                  >
                    My categories
                  </button>
                </div>

                <button
                  type="button"
                  class={styles.textLink}
                  onClick={() => {
                    props.store.clearRealData()
                  }}
                >
                  Use custom numbers
                </button>
              </div>

              <p class={styles.dataStatus}>{statusText()}</p>
            </div>
          </Show>
        </Show>

        <Show when={real().error}>
          <p class={styles.fieldError} role="alert">
            {real().error}
          </p>
        </Show>
      </Show>
    </div>
  )
}
