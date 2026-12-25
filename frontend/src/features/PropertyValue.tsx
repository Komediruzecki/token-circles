/**
 * Update value: a home's or a car's worth (migration 0075). A new value is a balance check on its
 * day (account_anchors), so its history, backup and the API come with it; a property's values are
 * never checked against rows (shared/balanceAnchors.ts checksDrift), so nothing here compares,
 * flags or asks to accept a difference. The values are listed newest first, each with the change
 * from the one before, and with three dots that change or delete it.
 */
import { createResource, createSignal, createUniqueId, Index, Show } from 'solid-js'
import { checkDayLabel } from '../../../shared/balanceAnchors'
import { formatFixed } from '../../../shared/i18n/format'
import { toCents } from '../../../shared/money'
import { createForm, Field, FormNotice } from '../components/form'
import { MENU_ICONS } from '../components/menuIcon'
import SheetMenu from '../components/SheetMenu'
import { Writable } from '../components/WriteGate'
import { answered } from '../core/answered'
import { apiDelete, apiGet, apiPost, apiPut, formatCurrency, toast } from '../core/api'
import { plainMessage } from '../core/apiError'
import { showConfirm } from '../core/confirmStore'
import { entityVersion } from '../core/dataVersions'
import { sentAmount, writeAmount } from '../core/typedNumber'
import { WORDS } from '../core/words.messages'
import { localToday } from '../utils/period'
import { AccountSheet, FormFoot, openInPlace } from './AccountSheet'
import styles from './BalanceCheck.module.css'
import { PROPERTY_VALUE } from './propertyValue.messages'
import type { AnchorReport, AnchorView } from '../../../shared/balanceAnchors'
import type { FieldErrors } from '../../../shared/refusal'
import type { Form } from '../components/form'

/** What a value moved by, with its sign: +€15,000.00, -€5,500.00. */
function moved(value: AnchorView, before: AnchorView | undefined): string | null {
  if (!before) return null
  const by = toCents(value.balance - before.balance)
  if (by === 0) return null
  return `${by > 0 ? '+' : ''}${formatCurrency(by)}`
}

/**
 * A typed worth to the cent ("230.000" is 230000); null when it is not a number or below zero. A
 * value being changed goes back as stored while its field shows it as it opened.
 */
function readWorth(text: string, stored?: number): number | null {
  const sent = sentAmount(text, stored)
  if (typeof sent !== 'number' || sent < 0) return null
  return sent === stored ? sent : toCents(sent)
}

/** Its fields are named as the route names them, so that a refusal finds its field. */
interface ValueValues {
  balance: string
  as_of_date: string
}

/** A new value, or `editing()` changed: what it's worth, and on which day. */
function createValueForm(
  accountId: number,
  editing: () => AnchorView | null,
  onSaved: () => void
): Form<ValueValues> {
  return createForm<ValueValues>({
    initial: { balance: '', as_of_date: localToday() },
    check: ({ balance, as_of_date }) => {
      const fields: FieldErrors = {}
      if (readWorth(balance, editing()?.balance) === null)
        fields.balance = PROPERTY_VALUE.enterWorth
      if (as_of_date === '') fields.as_of_date = PROPERTY_VALUE.enterDay
      else if (as_of_date > localToday()) fields.as_of_date = PROPERTY_VALUE.dayAhead
      return fields
    },
    send: async ({ balance, as_of_date }) => {
      const value = editing()
      const body = { as_of_date, balance: readWorth(balance, value?.balance) }
      if (value) await apiPut(`/api/accounts/${accountId}/anchors/${value.id}`, body)
      else await apiPost(`/api/accounts/${accountId}/anchors`, body)
      toast(PROPERTY_VALUE.saved({ day: checkDayLabel(as_of_date) }), 'success')
    },
    saved: onSaved,
    failure: () => PROPERTY_VALUE.notSaved,
  })
}

export function PropertyValueDialog(props: {
  account: { id: number; name: string }
  onClose: () => void
}) {
  const id = createUniqueId()
  const [report, { refetch }] = createResource(
    () => [props.account.id, entityVersion('accounts')].join('|'),
    () => apiGet<AnchorReport>(`/api/accounts/${props.account.id}/anchors`)
  )
  const read = () => answered(report)
  const newestFirst = () => [...(read()?.anchors ?? [])].reverse()

  /** Null: no form. 'new': a new value. An anchor: that value, being changed. */
  const [writing, setWriting] = createSignal<'new' | AnchorView | null>(null)
  let update: HTMLButtonElement | undefined
  const form = createValueForm(
    props.account.id,
    () => {
      const open = writing()
      return open === 'new' ? null : open
    },
    () => {
      setWriting(null)
      void refetch()
    }
  )
  const write = (value: 'new' | AnchorView) => {
    form.reset(
      value === 'new'
        ? // Today, or an earlier day: a valuation is often from a while ago.
          { balance: '', as_of_date: localToday() }
        : { balance: writeAmount(value.balance), as_of_date: value.as_of_date }
    )
    setWriting(value)
  }
  const cancel = () => {
    setWriting(null)
    form.reset()
  }

  const remove = async (value: AnchorView) => {
    const day = checkDayLabel(value.as_of_date)
    const sure = await showConfirm([], {
      title: PROPERTY_VALUE.deleteQuestion({ day }),
      confirmText: PROPERTY_VALUE.delete,
      danger: true,
    })
    if (!sure) return
    try {
      await apiDelete(`/api/accounts/${props.account.id}/anchors/${value.id}`)
      toast(PROPERTY_VALUE.deleted({ day }), 'success')
      await refetch()
      // The three dots of the last value go with it, and leave the keyboard on the sheet (SheetMenu).
      const at = document.activeElement
      if (at === document.body || at?.getAttribute('role') === 'dialog') update?.focus()
    } catch (err) {
      toast(plainMessage(err, PROPERTY_VALUE.notDeleted), 'error')
    }
  }

  return (
    <AccountSheet
      title={PROPERTY_VALUE.title}
      account={props.account.name}
      testId="property-value"
      onClose={props.onClose}
      foot={
        <Show when={read()}>
          <Writable>
            <Show
              when={writing() === null}
              fallback={
                <FormFoot
                  form={form}
                  formId={`${id}-form`}
                  saveTestId="property-value-save"
                  onCancel={cancel}
                />
              }
            >
              <div class={styles.foot}>
                <button
                  ref={(el) => {
                    update = el
                  }}
                  type="button"
                  class={styles.main}
                  data-test-id="property-value-add"
                  onClick={() => {
                    write('new')
                  }}
                >
                  {PROPERTY_VALUE.title}
                </button>
              </div>
            </Show>
          </Writable>
        </Show>
      }
    >
      <Show
        when={read()}
        fallback={
          <p class={styles.sub} role={report.error ? 'alert' : undefined}>
            {report.error
              ? plainMessage(report.error, PROPERTY_VALUE.didNotLoad)
              : PROPERTY_VALUE.loading}
          </p>
        }
      >
        {(r) => (
          <>
            <div class={styles.now}>
              <span class={styles.label}>{PROPERTY_VALUE.now}</span>
              <span class={styles.nowAmount} data-test-id="property-value-now">
                {formatCurrency(r().balance)}
              </span>
            </div>

            <Show when={writing()} keyed>
              <form
                ref={(el) => {
                  openInPlace(el, cancel, () => update)
                }}
                id={`${id}-form`}
                class={styles.form}
                data-test-id="property-value-form"
                {...form.attrs}
              >
                <FormNotice form={form} />
                <Field
                  form={form}
                  name="balance"
                  label={PROPERTY_VALUE.worth}
                  class={styles.field}
                  labelClass={styles.label}
                >
                  {(control) => (
                    <input
                      {...control}
                      class={styles.input}
                      type="text"
                      inputmode="decimal"
                      autocomplete="off"
                      placeholder={formatFixed(230000, 0)}
                      value={form.values.balance}
                      onInput={(e) => form.set('balance', e.currentTarget.value)}
                      data-test-id="property-value-worth"
                    />
                  )}
                </Field>
                <Field
                  form={form}
                  name="as_of_date"
                  label={PROPERTY_VALUE.on}
                  class={styles.field}
                  labelClass={styles.label}
                >
                  {(control) => (
                    <input
                      {...control}
                      class={styles.input}
                      type="date"
                      max={localToday()}
                      required
                      value={form.values.as_of_date}
                      onInput={(e) => form.set('as_of_date', e.currentTarget.value)}
                      data-test-id="property-value-day"
                    />
                  )}
                </Field>
              </form>
            </Show>

            <Show when={newestFirst().length > 0}>
              <section class={styles.part} aria-labelledby={`${id}-values`}>
                <h3 id={`${id}-values`} class={styles.partTitle}>
                  {PROPERTY_VALUE.values}
                </h3>
                <ol class={styles.lines}>
                  <Index each={newestFirst()}>
                    {(value, i) => (
                      <li class={styles.line} data-test-id="property-value-line">
                        <div class={styles.lineHead}>
                          <span class={styles.lineWhen}>
                            <span class={styles.lineDay}>{checkDayLabel(value().as_of_date)}</span>
                          </span>
                          <span class={styles.lineAmount}>
                            {formatCurrency(value().balance)}
                            <Show when={moved(value(), newestFirst()[i + 1])}>
                              {(by) => (
                                <span class={styles.lineMoved} data-test-id="property-value-change">
                                  {by()}
                                </span>
                              )}
                            </Show>
                          </span>
                          <span class={styles.lineMore}>
                            <Show when={value().source !== 'migrated'}>
                              <Writable>
                                <SheetMenu
                                  label={PROPERTY_VALUE.moreFor({
                                    day: checkDayLabel(value().as_of_date),
                                  })}
                                  testId="property-value-more"
                                  items={[
                                    {
                                      label: WORDS.edit,
                                      icon: MENU_ICONS.edit,
                                      testId: 'property-value-edit',
                                      // What is typed in the open form would be lost.
                                      disabled: writing() !== null,
                                      onSelect: () => {
                                        write(value())
                                      },
                                    },
                                    {
                                      label: PROPERTY_VALUE.delete,
                                      icon: MENU_ICONS.delete,
                                      danger: true,
                                      testId: 'property-value-delete',
                                      disabled: writing() !== null,
                                      onSelect: () => void remove(value()),
                                    },
                                  ]}
                                />
                              </Writable>
                            </Show>
                          </span>
                        </div>
                      </li>
                    )}
                  </Index>
                </ol>
              </section>
            </Show>
          </>
        )}
      </Show>
    </AccountSheet>
  )
}
