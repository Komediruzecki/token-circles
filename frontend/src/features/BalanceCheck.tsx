/**
 * An account's balance checks (L3; design 7.3 and section 8, "Account page: Balance check"): the
 * balance the app counts now, every check as a dated line, and "Enter today's balance". A check is
 * a balance the person (or a statement) gave for the end of a day; the app compares it with what
 * it counted from the check before, and the difference is that period's drift.
 *
 * A check off by more than the account allows says by how much and which way, and under that what the
 * app counted, what the account allows and the period, with Accept (7.3 steps 3 and 4). Accepting keeps
 * the difference on record on that check; no transaction is written for it. Rows added to explain
 * it shrink it first. The opening check every account was given (source `migrated`) is where the
 * app starts counting, and is never flagged.
 *
 * Balance checks (BalanceChecksList) lists the flagged checks across the profile, on the Accounts
 * page. Both read the anchors API (worker/src/routes/anchors.ts, the local router's twin).
 *
 * The rows an import left out because they are dated inside one of the account's checks wait here
 * too, by check, with Import anyway and Skip (L4a, WaitingRows.tsx), so they can be found again
 * after a reload. Their question comes before today's balance, which is a word at the foot then.
 *
 * An account with no starting balance, no starting date and no opening works its balance back from
 * its first check (shared/balanceAnchors.ts worksBackFromFirstCheck). The dialog says so, and
 * offers to add the day the account opened with its balance that day or later (POST
 * /api/accounts/:id/opening), so the account adds up from that day on.
 *
 * One form is open at a time. While one is, the foot is its Cancel and Save, and the rows that wait
 * stand aside with what was answered in them kept.
 */
import {
  createResource,
  createSignal,
  createUniqueId,
  For,
  Index,
  Match,
  Show,
  Switch,
} from 'solid-js'
import {
  ANCHOR_MESSAGES,
  checkDayLabel,
  dayBefore,
  overTolerance,
} from '../../../shared/balanceAnchors'
import { addDays } from '../../../shared/calendarMonths'
import { dayOfMoment, formatDate } from '../../../shared/dateFormat'
import { formatFixed } from '../../../shared/i18n/format'
import { toCents } from '../../../shared/money'
import { waitingFigures } from '../../../shared/waitingQuestion'
import BelowZero, { cardAhead } from '../components/BelowZero'
import { createForm, Field, FormNotice } from '../components/form'
import InfoTip, { InfoTipRow } from '../components/InfoTip'
import { Writable } from '../components/WriteGate'
import { answered } from '../core/answered'
import { apiGet, apiPost, formatCurrency, toast } from '../core/api'
import { plainMessage } from '../core/apiError'
import { listWaiting, waitingBlocks } from '../core/checkedPeriod'
import { entityVersion } from '../core/dataVersions'
import { readAmount } from '../core/typedNumber'
import { AccountSheet, FormFoot, MoneyInput, openInPlace } from './AccountSheet'
import { BALANCE_CHECK } from './balanceCheck.messages'
import styles from './BalanceCheck.module.css'
import { WaitingRows } from './WaitingRows'
import type { AnchorReport, AnchorView } from '../../../shared/balanceAnchors'
import type { CheckedPeriodList } from '../../../shared/checkedPeriod'
import type { FieldErrors } from '../../../shared/refusal'
import type { FieldControl, Form } from '../components/form'

/** A flagged check as GET /api/balance-checks lists it: the check, and its account's name. */
export type BalanceCheckItem = AnchorView & { account_name: string }

export interface BalanceCheckAccount {
  id: number
  name: string
  type?: string
}

/** Who gave a check's balance. */
function givenBy(source: string): string {
  switch (source) {
    case 'you':
      return BALANCE_CHECK.byYou
    case 'statement':
      return BALANCE_CHECK.byStatement
    case 'bank_api':
      return BALANCE_CHECK.byBank
    case 'migrated':
      return BALANCE_CHECK.opening
    default:
      return BALANCE_CHECK.byOther
  }
}

/**
 * By how much a check is off, and which way. Drift is the person's balance less the app's count, and of
 * what is owed, by both of them, it says how much more or less that is.
 */
function offBy({ balance, computed, drift }: AnchorView): string {
  const off = drift ?? 0
  const amount = formatCurrency(Math.abs(off))
  if (balance < 0 && (computed ?? 0) < 0) {
    return off < 0 ? BALANCE_CHECK.owesMore({ amount }) : BALANCE_CHECK.owesLess({ amount })
  }
  return off < 0
    ? BALANCE_CHECK.lessThanCounted({ amount })
    : BALANCE_CHECK.moreThanCounted({ amount })
}

/** "15 Oct to 30 Nov 2026, 23 rows": the days a check's period covers, and its rows. */
export function periodLabel(period: AnchorView['period']): string {
  const to = checkDayLabel(period.to)
  if (period.from === null) return BALANCE_CHECK.periodUpTo(period.rows, { day: to })
  const first = addDays(period.from, 1)
  if (first === period.to) return BALANCE_CHECK.periodDay(period.rows, { day: to })
  // The year once, when both days are in it.
  const from =
    first.slice(0, 4) === period.to.slice(0, 4)
      ? formatDate(first, 'dayMonth')
      : checkDayLabel(first)
  return BALANCE_CHECK.periodDays(period.rows, { from, to })
}

/** A typed balance to the cent; null when it is not a number. */
function readBalance(text: string): number | null {
  const value = readAmount(text)
  return value === null ? null : toCents(value)
}

/** One check, as a dated line: who gave it, and how it compares with the app's count. */
function CheckLine(props: {
  anchor: AnchorView
  tolerance: number
  onAccept: (anchor: AnchorView) => Promise<void>
}) {
  let line!: HTMLLIElement
  const [accepting, setAccepting] = createSignal(false)
  const anchor = () => props.anchor
  const day = () => checkDayLabel(anchor().as_of_date)
  const status = () => {
    const a = anchor()
    if (a.source === 'migrated') return BALANCE_CHECK.startsHere
    if (a.drift === null) return BALANCE_CHECK.firstCheck
    if (a.accepted) {
      // The day it was accepted on the person's calendar: accepted_at is a UTC instant.
      const amount = formatCurrency(Math.abs(a.drift))
      return a.accepted_at
        ? BALANCE_CHECK.offAccepted({ amount, day: checkDayLabel(dayOfMoment(a.accepted_at)) })
        : BALANCE_CHECK.off({ amount })
    }
    if (a.drift === 0) return BALANCE_CHECK.matches
    if (a.flagged) return null
    // Within what the account allows is said of the drift the check was saved with, the one that
    // decides `flagged`. Rows deleted since (Delete all, an undone import) can make the drift now
    // larger, so that one is given beside it.
    const amount = formatCurrency(Math.abs(a.drift))
    const saved = a.drift_at_save
    if (saved === null || overTolerance(saved, props.tolerance))
      return BALANCE_CHECK.off({ amount })
    if (Math.abs(saved - a.drift) < 0.005) return BALANCE_CHECK.offWithin({ amount })
    if (saved === 0) return BALANCE_CHECK.offNowMatched({ amount })
    return BALANCE_CHECK.offNowWithin({ amount, saved: formatCurrency(Math.abs(saved)) })
  }
  const accept = () => {
    if (accepting()) return
    setAccepting(true)
    void props.onAccept(anchor()).finally(() => {
      setAccepting(false)
      // Accept went with the difference. Whoever pressed it by key stays on the check.
      if (document.activeElement === document.body) line.focus({ preventScroll: true })
    })
  }
  return (
    <li
      ref={line}
      class={styles.line}
      tabindex="-1"
      data-test-id="balance-check-line"
      data-source={anchor().source}
    >
      <div class={styles.lineHead}>
        <span class={styles.lineWhen}>
          <span class={styles.lineDay}>{day()}</span>{' '}
          <span class={styles.lineWho}>{givenBy(anchor().source)}</span>
        </span>
        <span class={styles.lineAmount}>{formatCurrency(anchor().balance)}</span>
      </div>
      <Show when={anchor().available !== null && anchor().holds !== null}>
        <p class={styles.sub} data-test-id="balance-check-holds">
          {BALANCE_CHECK.holds({
            available: formatCurrency(anchor().available ?? 0),
            held: formatCurrency(anchor().holds ?? 0),
          })}
        </p>
      </Show>
      <Show when={status()}>{(text) => <p class={styles.sub}>{text()}</p>}</Show>
      <Show when={anchor().flagged && anchor().drift !== null}>
        <div data-test-id="balance-check-reset">
          <p class={styles.offBy} data-test-id="balance-check-difference">
            {offBy(anchor())}
          </p>
          <dl class={styles.figures}>
            <div>
              <dt>{BALANCE_CHECK.counted}</dt>
              <dd data-test-id="balance-check-computed">
                {formatCurrency(anchor().computed ?? 0)}
              </dd>
            </div>
            <div>
              <dt>{BALANCE_CHECK.allowed}</dt>
              <dd data-test-id="balance-check-allowed">{formatCurrency(props.tolerance)}</dd>
            </div>
            <div>
              <dt>{BALANCE_CHECK.period}</dt>
              <dd>{periodLabel(anchor().period)}</dd>
            </div>
          </dl>
          <Writable>
            <div class={styles.acceptLine}>
              <button
                type="button"
                class={styles.step}
                data-test-id="balance-check-accept"
                aria-label={BALANCE_CHECK.acceptOn({ day: day() })}
                aria-disabled={accepting() ? 'true' : undefined}
                onClick={accept}
              >
                {accepting() ? BALANCE_CHECK.accepting : BALANCE_CHECK.accept}
              </button>
              <InfoTip text={BALANCE_CHECK.acceptInfo} testId="balance-check-accept-info" />
            </div>
          </Writable>
        </div>
      </Show>
    </li>
  )
}

interface TodayValues {
  balance: string
}

/** Today's balance, saved as a check for today (POST /api/accounts/:id/history). */
function createTodayForm(accountId: number, onSaved: () => void): Form<TodayValues> {
  return createForm<TodayValues>({
    initial: { balance: '' },
    check: ({ balance }): FieldErrors =>
      readBalance(balance) === null ? { balance: ANCHOR_MESSAGES.balance } : {},
    send: async ({ balance }) => {
      await apiPost(`/api/accounts/${accountId}/history`, { balance: readBalance(balance) })
      toast(BALANCE_CHECK.todaySaved, 'success')
    },
    saved: onSaved,
    failure: () => BALANCE_CHECK.todayNotSaved,
  })
}

/** Its fields are named as the route names them, so that a refusal finds its field. */
interface OpeningValues {
  as_of_date: string
  balance: string
  balance_date: string
}

/**
 * The opening day and balance of an account that works back from its first check
 * (POST /api/accounts/:id/opening): the balance on the opening day, or on a later day up to the
 * first check, from which the app works back.
 */
function createOpeningForm(
  accountId: number,
  of: {
    firstDay: () => string | null
    /** The day of the balance is half typed: the browser gives no value for it then. */
    halfTyped: () => boolean
    onSaved: () => void
  }
): Form<OpeningValues> {
  return createForm<OpeningValues>({
    initial: { as_of_date: '', balance: '', balance_date: '' },
    check: ({ as_of_date: opened, balance, balance_date: on }) => {
      const fields: FieldErrors = {}
      const firstDay = of.firstDay()
      if (opened === '') fields.as_of_date = BALANCE_CHECK.enterOpened
      else if (firstDay && opened >= firstDay) fields.as_of_date = ANCHOR_MESSAGES.openingDay
      if (readBalance(balance) === null) fields.balance = ANCHOR_MESSAGES.balance
      if (of.halfTyped()) fields.balance_date = ANCHOR_MESSAGES.date
      else if (on !== '' && (on < opened || (firstDay && on > firstDay)))
        fields.balance_date = ANCHOR_MESSAGES.openingBalanceDay
      return fields
    },
    send: async ({ as_of_date, balance, balance_date }) => {
      await apiPost(`/api/accounts/${accountId}/opening`, {
        as_of_date,
        balance: readBalance(balance),
        balance_date: balance_date || null,
      })
      toast(BALANCE_CHECK.openingSaved({ day: checkDayLabel(as_of_date) }), 'success')
    },
    saved: of.onSaved,
    failure: () => BALANCE_CHECK.openingNotSaved,
  })
}

/** A balance typed: in the account's currency, with the button that puts it below zero. */
function BalanceField(props: {
  control: FieldControl
  type: string | undefined
  value: string
  onInput: (value: string) => void
  testId: string
}) {
  let field: HTMLInputElement | undefined
  return (
    <>
      <MoneyInput
        control={props.control}
        ref={(el) => {
          field = el
        }}
        placeholder={formatFixed(1250, 2)}
        value={props.value}
        onInput={props.onInput}
        testId={props.testId}
      />
      <BelowZero
        type={props.type}
        value={props.value}
        onInput={props.onInput}
        field={() => field}
        testId={`${props.testId}-below`}
      />
    </>
  )
}

/** The day the account opened, its balance, and that balance's day where it is a later one. */
function OpeningFields(props: {
  form: Form<OpeningValues>
  /** The account's type. */
  type: string | undefined
  /** The day of its first check, which the opening comes before. */
  firstDay: string
  balanceDay: (el: HTMLInputElement) => void
}) {
  return (
    <>
      <FormNotice form={props.form} testId="balance-check-opening-error" />
      <Field
        form={props.form}
        name="as_of_date"
        label={BALANCE_CHECK.openedOn}
        class={styles.field}
        labelClass={styles.label}
      >
        {(control) => (
          <input
            {...control}
            class={styles.input}
            type="date"
            max={dayBefore(props.firstDay) ?? undefined}
            value={props.form.values.as_of_date}
            onInput={(e) => props.form.set('as_of_date', e.currentTarget.value)}
            data-test-id="balance-check-opening-day"
          />
        )}
      </Field>
      <Field
        form={props.form}
        name="balance"
        label={BALANCE_CHECK.balance}
        hint={cardAhead(props.type, props.form.values.balance)}
        hintClass={styles.ahead}
        class={`${styles.field} ${styles.balance}`}
        labelClass={styles.label}
      >
        {(control) => (
          <BalanceField
            control={control}
            type={props.type}
            value={props.form.values.balance}
            onInput={(balance) => props.form.set('balance', balance)}
            testId="balance-check-opening-balance"
          />
        )}
      </Field>
      <Field
        form={props.form}
        name="balance_date"
        label={BALANCE_CHECK.balanceOn}
        class={styles.field}
        labelClass={styles.label}
        info={BALANCE_CHECK.balanceOnInfo({ day: checkDayLabel(props.firstDay) })}
        infoTestId="balance-check-opening-info"
      >
        {(control) => (
          <input
            ref={(el) => {
              props.balanceDay(el)
            }}
            {...control}
            class={styles.input}
            type="date"
            min={props.form.values.as_of_date || undefined}
            max={props.firstDay}
            value={props.form.values.balance_date}
            onInput={(e) => props.form.set('balance_date', e.currentTarget.value)}
            data-test-id="balance-check-opening-balance-day"
          />
        )}
      </Field>
    </>
  )
}

/** The dialog: an account's balance now, its checks, and today's balance to enter. */
export function BalanceCheckDialog(props: {
  account: BalanceCheckAccount
  /** Open with the opening form showing, for an account that works back from its first check. */
  opening?: boolean
  onClose: () => void
}) {
  const id = createUniqueId()
  const [report, { refetch }] = createResource(
    () => [props.account.id, entityVersion('accounts'), entityVersion('transactions')].join('|'),
    () => apiGet<AnchorReport>(`/api/accounts/${props.account.id}/anchors`)
  )
  // The rows waiting at this account's checks: none when the list can't be read. A check saved
  // here changes the balance their question starts from, so the list follows the accounts too.
  const [waiting, { refetch: refetchWaiting }] = createResource(
    () =>
      [
        props.account.id,
        entityVersion('transfer-reviews'),
        entityVersion('transactions'),
        entityVersion('accounts'),
      ].join('|'),
    () => listWaiting(props.account.id).catch((): CheckedPeriodList | null => null)
  )
  // Read without suspending (core/answered.ts): opening the checks used to put "Loading..." in the
  // page's place, and a first read that failed took the page with it, not this dialog's line.
  const checks = () => answered(report)
  const waitingRows = () => answered(waiting)
  const newestFirst = () => [...(checks()?.anchors ?? [])].reverse()
  const latest = () => newestFirst()[0] as AnchorView | undefined
  const waitingBlock = () => {
    const list = waitingRows()
    if (!list || list.total === 0) return undefined
    return waitingBlocks(list).find((block) => block.account_id === props.account.id)
  }
  /** The rows that wait ask what the bank shows now, with a filled button of their own. */
  const rowsAsk = () => {
    const block = waitingBlock()
    return !!block?.account && waitingFigures(block.account, block.items) !== null
  }

  const accept = async (anchor: AnchorView) => {
    try {
      await apiPost(`/api/accounts/${props.account.id}/anchors/${anchor.id}/accept`, {})
      toast(BALANCE_CHECK.accepted({ day: checkDayLabel(anchor.as_of_date) }), 'success')
      await refetch()
    } catch (err) {
      toast(plainMessage(err, BALANCE_CHECK.notAccepted), 'error')
    }
  }

  const [opened, setOpened] = createSignal<'today' | 'opening' | null>(
    props.opening ? 'opening' : null
  )
  /** The day an opening comes before; null for an account that has one, or no check yet. */
  const firstDay = () => checks()?.works_back_from ?? null
  /** The form that is open. */
  const form = () => (opened() === 'opening' && firstDay() === null ? null : opened())
  let enterToday: HTMLButtonElement | undefined
  let addOpening: HTMLButtonElement | undefined
  let balanceDay: HTMLInputElement | undefined
  const shut = () => {
    setOpened(null)
    today.reset()
    opening.reset()
  }
  const saved = async () => {
    shut()
    await refetch()
    // The part an opening was added in goes with it, and so does the button focus went back to.
    if (document.activeElement === document.body) enterToday?.focus({ preventScroll: true })
  }
  const today = createTodayForm(props.account.id, () => void saved())
  const opening = createOpeningForm(props.account.id, {
    firstDay,
    halfTyped: () => balanceDay?.validity.badInput === true,
    onSaved: () => void saved(),
  })

  return (
    <AccountSheet
      title={BALANCE_CHECK.title}
      account={props.account.name}
      testId="balance-check"
      onClose={props.onClose}
      foot={
        <Show when={checks()}>
          <Writable>
            <Switch
              fallback={
                <div class={styles.foot}>
                  <button
                    ref={(el) => {
                      enterToday = el
                    }}
                    type="button"
                    class={rowsAsk() ? styles.word : styles.main}
                    data-test-id="balance-check-enter-today"
                    onClick={() => setOpened('today')}
                  >
                    {BALANCE_CHECK.enterToday}
                  </button>
                </div>
              }
            >
              <Match when={form() === 'today'}>
                <FormFoot
                  form={today}
                  formId={`${id}-today`}
                  saveTestId="balance-check-today-save"
                  onCancel={shut}
                />
              </Match>
              <Match when={form() === 'opening'}>
                <FormFoot
                  form={opening}
                  formId={`${id}-opening`}
                  saveTestId="balance-check-opening-save"
                  onCancel={shut}
                />
              </Match>
            </Switch>
          </Writable>
        </Show>
      }
    >
      <Show
        when={checks()}
        fallback={
          <p class={styles.sub} role={report.error ? 'alert' : undefined}>
            {report.error
              ? plainMessage(report.error, BALANCE_CHECK.didNotLoad)
              : BALANCE_CHECK.loading}
          </p>
        }
      >
        {(r) => (
          <>
            <div class={styles.now}>
              <span class={styles.label}>{BALANCE_CHECK.now}</span>
              <span class={styles.nowAmount} data-test-id="balance-check-now">
                {formatCurrency(r().balance)}
              </span>
              <p class={styles.sub}>
                {latest() && latest()?.source !== 'migrated'
                  ? BALANCE_CHECK.nowFromCheck({ day: checkDayLabel(latest()!.as_of_date) })
                  : BALANCE_CHECK.nowFromOpening}
              </p>
            </div>

            <Show when={form() === 'today'}>
              <form
                ref={(el) => {
                  openInPlace(el, shut, () => enterToday)
                }}
                id={`${id}-today`}
                class={styles.form}
                data-test-id="balance-check-today-form"
                {...today.attrs}
              >
                <FormNotice form={today} />
                <Field
                  form={today}
                  name="balance"
                  label={BALANCE_CHECK.bankNow}
                  hint={cardAhead(props.account.type, today.values.balance)}
                  hintClass={styles.ahead}
                  class={`${styles.field} ${styles.balance}`}
                  labelClass={styles.label}
                >
                  {(control) => (
                    <BalanceField
                      control={control}
                      type={props.account.type}
                      value={today.values.balance}
                      onInput={(balance) => today.set('balance', balance)}
                      testId="balance-check-today-input"
                    />
                  )}
                </Field>
              </form>
            </Show>

            <Show when={r().drift_check === 0}>
              <p class={styles.sub} data-test-id="balance-check-off">
                {BALANCE_CHECK.driftOff}
              </p>
            </Show>

            <Show when={waitingBlock()}>
              {(block) => (
                <section
                  class={styles.part}
                  hidden={form() !== null}
                  aria-labelledby={`${id}-waiting`}
                  data-test-id="balance-check-waiting"
                >
                  <InfoTipRow class={styles.partHead}>
                    <h3 id={`${id}-waiting`} class={styles.partTitle}>
                      {BALANCE_CHECK.waiting}
                    </h3>
                    <InfoTip text={BALANCE_CHECK.waitingInfo} testId="balance-check-waiting-info" />
                  </InfoTipRow>
                  <WaitingRows
                    lines={block().lines}
                    items={block().items}
                    account={block().account}
                    all={{ account_id: props.account.id }}
                    onActed={() => refetchWaiting()}
                    testId="balance-check-waiting-group"
                  />
                </section>
              )}
            </Show>

            <Show when={firstDay()}>
              {(first) => (
                <section
                  class={styles.part}
                  aria-labelledby={`${id}-opening-title`}
                  data-test-id="balance-check-works-back"
                >
                  <InfoTipRow class={styles.partHead}>
                    <h3 id={`${id}-opening-title`} class={styles.partTitle}>
                      {BALANCE_CHECK.beforeFirst}
                    </h3>
                    <InfoTip
                      text={BALANCE_CHECK.beforeFirstInfo({ day: checkDayLabel(first()) })}
                      testId="balance-check-works-back-info"
                    />
                  </InfoTipRow>
                  <p class={styles.sub}>
                    {BALANCE_CHECK.worksBack({ day: checkDayLabel(first()) })}
                  </p>
                  <Writable>
                    <Show when={form() === null}>
                      <button
                        ref={(el) => {
                          addOpening = el
                        }}
                        type="button"
                        class={styles.step}
                        data-test-id="balance-check-add-opening"
                        onClick={() => setOpened('opening')}
                      >
                        {BALANCE_CHECK.addOpening}
                      </button>
                    </Show>
                    <Show when={form() === 'opening'}>
                      <form
                        ref={(el) => {
                          openInPlace(el, shut, () => addOpening)
                        }}
                        id={`${id}-opening`}
                        class={styles.form}
                        data-test-id="balance-check-opening-form"
                        {...opening.attrs}
                      >
                        <OpeningFields
                          form={opening}
                          type={props.account.type}
                          firstDay={first()}
                          balanceDay={(el) => {
                            balanceDay = el
                          }}
                        />
                      </form>
                    </Show>
                  </Writable>
                </section>
              )}
            </Show>

            <Show
              when={newestFirst().length > 0}
              fallback={<p class={styles.sub}>{BALANCE_CHECK.noChecks}</p>}
            >
              <section class={styles.part} aria-labelledby={`${id}-checks`}>
                <h3 id={`${id}-checks`} class={styles.partTitle}>
                  {BALANCE_CHECK.checks}
                </h3>
                <ol class={styles.lines}>
                  <Index each={newestFirst()}>
                    {(anchor) => (
                      <CheckLine
                        anchor={anchor()}
                        tolerance={r().drift_tolerance}
                        onAccept={accept}
                      />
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

/**
 * Balance checks: every check off by more than its account allows, across the profile, the newest
 * first. Shown on the Accounts page only while there are some.
 */
export function BalanceChecksList(props: {
  checks: readonly BalanceCheckItem[]
  onOpen: (check: BalanceCheckItem) => void
}) {
  const id = createUniqueId()
  return (
    <Show when={props.checks.length > 0}>
      <section class={styles.checks} aria-labelledby={`${id}-title`} data-test-id="balance-checks">
        <h2 id={`${id}-title`} class={styles.checksTitle}>
          {BALANCE_CHECK.offTitle}
        </h2>
        <p class={styles.sub}>{BALANCE_CHECK.offCount(props.checks.length)}</p>
        <ul class={styles.checkList}>
          <For each={props.checks}>
            {(check) => (
              <li class={styles.checkItem} data-test-id="balance-checks-item">
                <div class={styles.checkText}>
                  <span class={styles.checkAccount}>{check.account_name}</span>
                  <span class={styles.sub}>
                    {BALANCE_CHECK.offOne({
                      day: checkDayLabel(check.as_of_date),
                      amount: formatCurrency(Math.abs(check.drift ?? 0)),
                    })}
                  </span>
                </div>
                <button
                  type="button"
                  class={`${styles.button} ${styles.secondary}`}
                  aria-label={BALANCE_CHECK.openFor({ account: check.account_name })}
                  data-test-id="balance-checks-open"
                  onClick={() => {
                    props.onOpen(check)
                  }}
                >
                  {BALANCE_CHECK.open}
                </button>
              </li>
            )}
          </For>
        </ul>
      </section>
    </Show>
  )
}
