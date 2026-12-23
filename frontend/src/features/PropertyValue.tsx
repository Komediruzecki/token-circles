/**
 * Update value: a home's or a car's worth (migration 0075). A new value is a balance check on its
 * day (account_anchors), so its history, backup and the API come with it; a property's values are
 * never checked against rows (shared/balanceAnchors.ts checksDrift), so nothing here compares,
 * flags or asks to accept a difference. The values are listed newest first, each with the change
 * from the one before.
 */
import { createResource, createSignal, createUniqueId, For, Show } from 'solid-js'
import { checkDayLabel } from '../../../shared/balanceAnchors'
import { toCents } from '../../../shared/money'
import { Writable } from '../components/WriteGate'
import { answered } from '../core/answered'
import { apiDelete, apiGet, apiPost, apiPut, formatCurrency, toast } from '../core/api'
import { plainMessage } from '../core/apiError'
import { showConfirm } from '../core/confirmStore'
import { entityVersion } from '../core/dataVersions'
import { sentAmount, writeAmount } from '../core/typedNumber'
import { useSheetViewport } from '../core/visualViewport'
import { dialogFocus } from '../utils/dialogFocus'
import { localToday } from '../utils/period'
import { signedAmount } from './BalanceCheck'
import styles from './BalanceCheck.module.css'
import type { AnchorReport, AnchorView } from '../../../shared/balanceAnchors'

const WORTH_MESSAGE = "Enter what it's worth, like 230000."

/**
 * A typed worth to the cent ("230.000" is 230000); null when it is not a number or below zero. A
 * value being changed goes back as stored while its field shows it as it opened.
 */
function readWorth(text: string, stored?: number): number | null {
  const sent = sentAmount(text, stored)
  if (typeof sent !== 'number' || sent < 0) return null
  return sent === stored ? sent : toCents(sent)
}

/** The form for a new value, or for one being changed: its worth and its day. */
function ValueForm(props: {
  accountId: number
  editing: AnchorView | null
  onSaved: () => void
  onCancel: () => void
}) {
  const id = createUniqueId()
  const [worth, setWorth] = createSignal(props.editing ? writeAmount(props.editing.balance) : '')
  // Today, or an earlier day: a valuation is often from a while ago.
  const [day, setDay] = createSignal(props.editing?.as_of_date ?? localToday())
  const [error, setError] = createSignal<string | null>(null)
  const [saving, setSaving] = createSignal(false)
  return (
    <form
      class={styles.today}
      data-test-id="property-value-form"
      onSubmit={(e) => {
        e.preventDefault()
        const balance = readWorth(worth(), props.editing?.balance)
        if (balance === null) {
          setError(WORTH_MESSAGE)
          return
        }
        setSaving(true)
        setError(null)
        const body = { as_of_date: day(), balance }
        const editing = props.editing
        const write = editing
          ? apiPut(`/api/accounts/${props.accountId}/anchors/${editing.id}`, body)
          : apiPost(`/api/accounts/${props.accountId}/anchors`, body)
        write
          .then(() => {
            toast(`Saved its worth on ${checkDayLabel(day())}.`, 'success')
            props.onSaved()
          })
          .catch((err: unknown) => setError(plainMessage(err, "Couldn't save the value.")))
          .finally(() => setSaving(false))
      }}
    >
      <label class={styles.label} for={`${id}-worth`}>
        Worth
      </label>
      <input
        id={`${id}-worth`}
        class={styles.input}
        type="text"
        inputmode="decimal"
        autocomplete="off"
        placeholder="230000"
        aria-describedby={error() ? `${id}-error` : undefined}
        aria-invalid={error() ? 'true' : undefined}
        value={worth()}
        onInput={(e) => setWorth(e.currentTarget.value)}
        data-test-id="property-value-worth"
      />
      <label class={styles.label} for={`${id}-day`}>
        On
      </label>
      <input
        id={`${id}-day`}
        class={styles.input}
        type="date"
        max={localToday()}
        required
        value={day()}
        onInput={(e) => setDay(e.currentTarget.value)}
        data-test-id="property-value-day"
      />
      <Show when={error()}>
        {(message) => (
          <p class={styles.error} id={`${id}-error`} role="alert">
            {message()}
          </p>
        )}
      </Show>
      <div class={styles.actions}>
        <button
          type="button"
          class={`${styles.button} ${styles.secondary}`}
          onClick={() => {
            props.onCancel()
          }}
        >
          Cancel
        </button>
        <button
          type="submit"
          class={`${styles.button} ${styles.primary}`}
          disabled={saving()}
          data-test-id="property-value-save"
        >
          {saving() ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  )
}

export function PropertyValueDialog(props: {
  account: { id: number; name: string }
  onClose: () => void
}) {
  useSheetViewport(() => true)
  const id = createUniqueId()
  /** Null: no form. 'new': a new value. An anchor: that value, being changed. */
  const [form, setForm] = createSignal<'new' | AnchorView | null>(null)
  const [report, { refetch }] = createResource(
    () => [props.account.id, entityVersion('accounts')].join('|'),
    () => apiGet<AnchorReport>(`/api/accounts/${props.account.id}/anchors`)
  )
  const read = () => answered(report)
  const newestFirst = () => [...(read()?.anchors ?? [])].reverse()

  const remove = async (value: AnchorView) => {
    const day = checkDayLabel(value.as_of_date)
    if (!(await showConfirm(`Delete its worth on ${day}?`, { confirmText: 'Delete' }))) return
    try {
      await apiDelete(`/api/accounts/${props.account.id}/anchors/${value.id}`)
      toast(`Deleted its worth on ${day}.`, 'success')
      await refetch()
    } catch (err) {
      toast(plainMessage(err, "Couldn't delete the value."), 'error')
    }
  }

  return (
    <div
      class={styles.overlay}
      onClick={(e) => {
        if (e.target === e.currentTarget) props.onClose()
      }}
    >
      <div
        ref={(el) => {
          dialogFocus(el, { onEscape: props.onClose })
        }}
        class={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        data-test-id="property-value"
      >
        <div class={styles.head}>
          <div class={styles.titles}>
            <h2 id={`${id}-title`} class={styles.title}>
              Update value
            </h2>
            <p class={styles.accountName}>{props.account.name}</p>
          </div>
          <button
            type="button"
            class={styles.close}
            aria-label="Close"
            data-test-id="property-value-close"
            onClick={() => {
              props.onClose()
            }}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <Show
          when={read()}
          fallback={
            <p class={styles.sub} role={report.error ? 'alert' : undefined}>
              {report.error
                ? plainMessage(report.error, "Couldn't load its values.")
                : 'Loading the values…'}
            </p>
          }
        >
          {(r) => (
            <>
              <div class={styles.now}>
                <span class={styles.label}>Worth now</span>
                <span class={styles.nowAmount} data-test-id="property-value-now">
                  {formatCurrency(r().balance)}
                </span>
              </div>

              <Writable>
                <Show
                  when={form()}
                  keyed
                  fallback={
                    <button
                      type="button"
                      class={`${styles.button} ${styles.primary} ${styles.wide}`}
                      data-test-id="property-value-add"
                      onClick={() => setForm('new')}
                    >
                      Update value
                    </button>
                  }
                >
                  {(open) => (
                    <ValueForm
                      accountId={props.account.id}
                      editing={open === 'new' ? null : open}
                      onSaved={() => {
                        setForm(null)
                        void refetch()
                      }}
                      onCancel={() => setForm(null)}
                    />
                  )}
                </Show>
              </Writable>

              <h3 class={styles.listTitle}>Values</h3>
              <ol class={styles.lines}>
                <For each={newestFirst()}>
                  {(value, i) => {
                    const before = () => newestFirst()[i() + 1]
                    const change = () => {
                      const prior = before()
                      return prior ? value.balance - prior.balance : null
                    }
                    return (
                      <li class={styles.line} data-test-id="property-value-line">
                        <div class={styles.lineHead}>
                          <span class={styles.lineDay}>{checkDayLabel(value.as_of_date)}</span>
                          <span class={styles.lineAmount}>{formatCurrency(value.balance)}</span>
                        </div>
                        <Show when={change()} keyed>
                          {(moved) => (
                            <p class={styles.sub} data-test-id="property-value-change">
                              {signedAmount(Math.round(moved * 100) / 100)}
                            </p>
                          )}
                        </Show>
                        <Show when={value.source !== 'migrated'}>
                          <Writable>
                            <div class={styles.actions}>
                              <button
                                type="button"
                                class={`${styles.button} ${styles.secondary}`}
                                data-test-id="property-value-edit"
                                onClick={() => setForm(value)}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                class={`${styles.button} ${styles.secondary}`}
                                data-test-id="property-value-delete"
                                onClick={() => void remove(value)}
                              >
                                Delete
                              </button>
                            </div>
                          </Writable>
                        </Show>
                      </li>
                    )
                  }}
                </For>
              </ol>
            </>
          )}
        </Show>
      </div>
    </div>
  )
}
