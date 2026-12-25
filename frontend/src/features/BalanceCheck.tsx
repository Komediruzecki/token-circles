/**
 * An account's balance checks (L3; design 7.3 and section 8, "Account page: Balance check"): the
 * balance the app counts now, "Enter today's balance", and every check as a dated line. A check is
 * a balance the person (or a statement) gave for the end of a day; the app compares it with what
 * it counted from the check before, and the difference is that period's drift.
 *
 * A check off by more than the account allows shows the reset view (7.3 steps 3 and 4): what the
 * app counted, the person's balance, the difference and the period, with Accept. Accepting keeps
 * the difference on record on that check; no transaction is written for it. Rows added to explain
 * it shrink it first. The opening check every account was given (source `migrated`) is where the
 * app starts counting, and is never flagged.
 *
 * Balance checks (BalanceChecksList) lists the flagged checks across the profile, on the Accounts
 * page. Both read the anchors API (worker/src/routes/anchors.ts, the local router's twin).
 *
 * The rows an import left out because they are dated inside one of the account's checks wait here
 * too, by check, with Import anyway and Skip (L4a, WaitingRows.tsx), so they can be found again
 * after a reload.
 *
 * An account with no starting balance, no starting date and no opening works its balance back from
 * its first check (shared/balanceAnchors.ts worksBackFromFirstCheck). The dialog says so, and
 * offers to add the day the account opened with its balance that day or later (POST
 * /api/accounts/:id/opening), so the account adds up from that day on.
 */
import { createResource, createSignal, createUniqueId, For, Show } from 'solid-js'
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
import InfoTip, { InfoTipRow } from '../components/InfoTip'
import { Writable } from '../components/WriteGate'
import { answered } from '../core/answered'
import { apiGet, apiPost, formatCurrency, toast } from '../core/api'
import { plainMessage } from '../core/apiError'
import { listWaiting, waitingBlocks } from '../core/checkedPeriod'
import { entityVersion } from '../core/dataVersions'
import { readAmount } from '../core/typedNumber'
import { useSheetViewport } from '../core/visualViewport'
import { WORDS } from '../core/words.messages'
import { dialogFocus } from '../utils/dialogFocus'
import { BALANCE_CHECK } from './balanceCheck.messages'
import styles from './BalanceCheck.module.css'
import { WaitingRows } from './WaitingRows'
import type { AnchorReport, AnchorView } from '../../../shared/balanceAnchors'
import type { CheckedPeriodList } from '../../../shared/checkedPeriod'

/** A flagged check as GET /api/balance-checks lists it: the check, and its account's name. */
export type BalanceCheckItem = AnchorView & { account_name: string }

export interface BalanceCheckAccount {
  id: number
  name: string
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

/** An amount with its sign, for a difference: +12.40, -3.00. */
export function signedAmount(amount: number): string {
  return `${amount > 0 ? '+' : ''}${formatCurrency(amount)}`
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
  return (
    <li
      class={`${styles.line} ${anchor().flagged ? styles.flagged : ''}`}
      data-test-id="balance-check-line"
      data-source={anchor().source}
    >
      <div class={styles.lineHead}>
        <span class={styles.lineDay}>{day()}</span>
        <span class={styles.lineWho}>{givenBy(anchor().source)}</span>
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
      <Show when={status()} fallback={null}>
        {(text) => <p class={styles.sub}>{text()}</p>}
      </Show>
      <Show when={anchor().flagged && anchor().drift !== null}>
        <div class={styles.reset} data-test-id="balance-check-reset">
          <dl class={styles.figures}>
            <div>
              <dt>{BALANCE_CHECK.counted}</dt>
              <dd data-test-id="balance-check-computed">
                {formatCurrency(anchor().computed ?? 0)}
              </dd>
            </div>
            <div>
              <dt>{BALANCE_CHECK.yourBalance}</dt>
              <dd>{formatCurrency(anchor().balance)}</dd>
            </div>
            <div>
              <dt>{BALANCE_CHECK.difference}</dt>
              <dd data-test-id="balance-check-difference">{signedAmount(anchor().drift ?? 0)}</dd>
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
                class={`${styles.button} ${styles.primary}`}
                data-test-id="balance-check-accept"
                aria-label={BALANCE_CHECK.acceptOn({ day: day() })}
                disabled={accepting()}
                onClick={() => {
                  setAccepting(true)
                  void props.onAccept(anchor()).finally(() => setAccepting(false))
                }}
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

/** Today's balance, saved as a check for today (POST /api/accounts/:id/history). */
function TodayForm(props: { accountId: number; onSaved: () => void; onCancel: () => void }) {
  const id = createUniqueId()
  const [text, setText] = createSignal('')
  const [error, setError] = createSignal<(() => string) | null>(null)
  const [saving, setSaving] = createSignal(false)
  return (
    <form
      class={styles.today}
      data-test-id="balance-check-today-form"
      onSubmit={(e) => {
        e.preventDefault()
        const balance = readBalance(text())
        if (balance === null) {
          setError(() => () => ANCHOR_MESSAGES.balance)
          return
        }
        setSaving(true)
        setError(null)
        apiPost(`/api/accounts/${props.accountId}/history`, { balance })
          .then(() => {
            toast(BALANCE_CHECK.todaySaved, 'success')
            props.onSaved()
          })
          .catch((err: unknown) =>
            setError(() => () => plainMessage(err, BALANCE_CHECK.todayNotSaved))
          )
          .finally(() => setSaving(false))
      }}
    >
      <label class={styles.label} for={`${id}-balance`}>
        {BALANCE_CHECK.bankNow}
      </label>
      <input
        id={`${id}-balance`}
        class={styles.input}
        type="text"
        inputmode="decimal"
        autocomplete="off"
        placeholder={formatFixed(1250, 2)}
        aria-describedby={error() ? `${id}-error` : undefined}
        aria-invalid={error() ? 'true' : undefined}
        value={text()}
        onInput={(e) => setText(e.currentTarget.value)}
        data-test-id="balance-check-today-input"
      />
      <Show when={error()}>
        {(message) => (
          <p class={styles.error} id={`${id}-error`} role="alert">
            {message()()}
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
          {WORDS.cancel}
        </button>
        <button
          type="submit"
          class={`${styles.button} ${styles.primary}`}
          disabled={saving()}
          data-test-id="balance-check-today-save"
        >
          {saving() ? BALANCE_CHECK.saving : WORDS.save}
        </button>
      </div>
    </form>
  )
}

/**
 * The opening day and balance of an account that works back from its first check
 * (POST /api/accounts/:id/opening): the balance on the opening day, or on a later day up to the
 * first check, from which the app works back.
 */
function OpeningForm(props: {
  accountId: number
  firstDay: string
  onSaved: () => void
  onCancel: () => void
}) {
  const id = createUniqueId()
  const [opened, setOpened] = createSignal('')
  const [text, setText] = createSignal('')
  const [balanceDay, setBalanceDay] = createSignal('')
  const [error, setError] = createSignal<(() => string) | null>(null)
  const [saving, setSaving] = createSignal(false)
  const lastOpenDay = () => dayBefore(props.firstDay) ?? undefined
  return (
    <form
      class={styles.today}
      data-test-id="balance-check-opening-form"
      onSubmit={(e) => {
        e.preventDefault()
        const balance = readBalance(text())
        if (opened() === '') {
          setError(() => () => BALANCE_CHECK.enterOpened)
          return
        }
        if (balance === null) {
          setError(() => () => ANCHOR_MESSAGES.balance)
          return
        }
        setSaving(true)
        setError(null)
        apiPost(`/api/accounts/${props.accountId}/opening`, {
          as_of_date: opened(),
          balance,
          balance_date: balanceDay() || null,
        })
          .then(() => {
            toast(BALANCE_CHECK.openingSaved({ day: checkDayLabel(opened()) }), 'success')
            props.onSaved()
          })
          .catch((err: unknown) =>
            setError(() => () => plainMessage(err, BALANCE_CHECK.openingNotSaved))
          )
          .finally(() => setSaving(false))
      }}
    >
      <label class={styles.label} for={`${id}-opened`}>
        {BALANCE_CHECK.openedOn}
      </label>
      <input
        id={`${id}-opened`}
        class={styles.input}
        type="date"
        max={lastOpenDay()}
        value={opened()}
        onInput={(e) => setOpened(e.currentTarget.value)}
        data-test-id="balance-check-opening-day"
      />
      <label class={styles.label} for={`${id}-balance`}>
        {BALANCE_CHECK.balance}
      </label>
      <input
        id={`${id}-balance`}
        class={styles.input}
        type="text"
        inputmode="decimal"
        autocomplete="off"
        placeholder={formatFixed(1250, 2)}
        value={text()}
        onInput={(e) => setText(e.currentTarget.value)}
        data-test-id="balance-check-opening-balance"
      />
      <div class={styles.label}>
        <label for={`${id}-on`}>{BALANCE_CHECK.balanceOn}</label>
        <InfoTip
          text={BALANCE_CHECK.balanceOnInfo({ day: checkDayLabel(props.firstDay) })}
          testId="balance-check-opening-info"
          onLabel
        />
      </div>
      <input
        id={`${id}-on`}
        class={styles.input}
        type="date"
        min={opened() || undefined}
        max={props.firstDay}
        value={balanceDay()}
        onInput={(e) => setBalanceDay(e.currentTarget.value)}
        data-test-id="balance-check-opening-balance-day"
      />
      <Show when={error()}>
        {(message) => (
          <p class={styles.error} role="alert" data-test-id="balance-check-opening-error">
            {message()()}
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
          {WORDS.cancel}
        </button>
        <button
          type="submit"
          class={`${styles.button} ${styles.primary}`}
          disabled={saving()}
          data-test-id="balance-check-opening-save"
        >
          {saving() ? BALANCE_CHECK.saving : WORDS.save}
        </button>
      </div>
    </form>
  )
}

/**
 * How an account with no starting balance or date counts the days before its first check, and the
 * offer to add its opening day and balance so it adds up from then on.
 */
function WorksBack(props: {
  accountId: number
  firstDay: string
  /** Open with the form showing: the account drawer's Add opening balance. */
  startOpen?: boolean
  onSaved: () => void
}) {
  const id = createUniqueId()
  const [adding, setAdding] = createSignal(props.startOpen === true)
  const day = () => checkDayLabel(props.firstDay)
  return (
    <section
      class={styles.opening}
      aria-labelledby={`${id}-title`}
      data-test-id="balance-check-works-back"
    >
      <InfoTipRow>
        <h3 id={`${id}-title`} class={styles.listTitle}>
          {BALANCE_CHECK.beforeFirst}
        </h3>
        <InfoTip
          text={BALANCE_CHECK.beforeFirstInfo({ day: day() })}
          testId="balance-check-works-back-info"
        />
      </InfoTipRow>
      <p class={styles.sub}>{BALANCE_CHECK.worksBack({ day: day() })}</p>
      <Writable>
        <Show
          when={adding()}
          fallback={
            <button
              type="button"
              class={`${styles.button} ${styles.secondary} ${styles.wide}`}
              data-test-id="balance-check-add-opening"
              onClick={() => setAdding(true)}
            >
              {BALANCE_CHECK.addOpening}
            </button>
          }
        >
          <OpeningForm
            accountId={props.accountId}
            firstDay={props.firstDay}
            onSaved={() => {
              setAdding(false)
              props.onSaved()
            }}
            onCancel={() => setAdding(false)}
          />
        </Show>
      </Writable>
    </section>
  )
}

/** The dialog: an account's balance now, today's balance to enter, and its checks. */
export function BalanceCheckDialog(props: {
  account: BalanceCheckAccount
  /** Open with the opening form showing, for an account that works back from its first check. */
  opening?: boolean
  onClose: () => void
}) {
  useSheetViewport(() => true)
  const id = createUniqueId()
  const [entering, setEntering] = createSignal(false)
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

  const accept = async (anchor: AnchorView) => {
    try {
      await apiPost(`/api/accounts/${props.account.id}/anchors/${anchor.id}/accept`, {})
      toast(BALANCE_CHECK.accepted({ day: checkDayLabel(anchor.as_of_date) }), 'success')
      await refetch()
    } catch (err) {
      toast(plainMessage(err, BALANCE_CHECK.notAccepted), 'error')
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
        data-test-id="balance-check"
      >
        <div class={styles.head}>
          <div class={styles.titles}>
            <h2 id={`${id}-title`} class={styles.title}>
              {BALANCE_CHECK.title}
            </h2>
            <p class={styles.accountName}>{props.account.name}</p>
          </div>
          <button
            type="button"
            class={styles.close}
            aria-label={WORDS.close}
            data-test-id="balance-check-close"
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

              <Writable>
                <Show
                  when={entering()}
                  fallback={
                    <button
                      type="button"
                      class={`${styles.button} ${styles.primary} ${styles.wide}`}
                      data-test-id="balance-check-enter-today"
                      onClick={() => setEntering(true)}
                    >
                      {BALANCE_CHECK.enterToday}
                    </button>
                  }
                >
                  <TodayForm
                    accountId={props.account.id}
                    onSaved={() => {
                      setEntering(false)
                      void refetch()
                    }}
                    onCancel={() => setEntering(false)}
                  />
                </Show>
              </Writable>

              <Show when={r().drift_check === 0}>
                <p class={styles.sub} data-test-id="balance-check-off">
                  {BALANCE_CHECK.driftOff}
                </p>
              </Show>

              <Show when={(waitingRows()?.total ?? 0) > 0 ? waitingRows() : null}>
                {(list) => (
                  <section
                    class={styles.waiting}
                    aria-labelledby={`${id}-waiting`}
                    data-test-id="balance-check-waiting"
                  >
                    <InfoTipRow>
                      <h3 id={`${id}-waiting`} class={styles.listTitle}>
                        {BALANCE_CHECK.waiting}
                      </h3>
                      <InfoTip
                        text={BALANCE_CHECK.waitingInfo}
                        testId="balance-check-waiting-info"
                      />
                    </InfoTipRow>
                    <Show
                      when={waitingBlocks(list()).find(
                        (block) => block.account_id === props.account.id
                      )}
                    >
                      {(block) => (
                        <WaitingRows
                          lines={block().lines}
                          items={block().items}
                          account={block().account}
                          all={{ account_id: props.account.id }}
                          onActed={() => refetchWaiting()}
                          testId="balance-check-waiting-group"
                        />
                      )}
                    </Show>
                  </section>
                )}
              </Show>

              <Show when={r().works_back_from} keyed>
                {(firstDay) => (
                  <WorksBack
                    accountId={props.account.id}
                    firstDay={firstDay}
                    startOpen={props.opening}
                    onSaved={() => void refetch()}
                  />
                )}
              </Show>

              <h3 class={styles.listTitle}>{BALANCE_CHECK.checks}</h3>
              <Show
                when={newestFirst().length > 0}
                fallback={<p class={styles.sub}>{BALANCE_CHECK.noChecks}</p>}
              >
                <ol class={styles.lines}>
                  <For each={newestFirst()}>
                    {(anchor) => (
                      <CheckLine
                        anchor={anchor}
                        tolerance={r().drift_tolerance}
                        onAccept={accept}
                      />
                    )}
                  </For>
                </ol>
              </Show>
            </>
          )}
        </Show>
      </div>
    </div>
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
