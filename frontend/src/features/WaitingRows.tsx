/**
 * Rows waiting at a balance check (L4a, shared/checkedPeriod.ts), one block per account: an import
 * left them out because each is dated inside a check that counts, and importing it would change
 * that check.
 *
 * Where it can be true (6.1.0, shared/waitingQuestion.ts), the block asks one question: what does
 * the bank show now? One figure keeps the checks (the balance now), the other moves them with the
 * rows (the balance now plus the rows). The figures follow the rows: skip one, or say Another
 * payment on a row that looks like a transaction already in the app, and both change at once.
 * Import N rows sends the answer, so nothing asks again. Another amount takes the nearer figure,
 * imports, and saves the typed amount as today's balance, as Enter today's balance does.
 *
 * Where it can't (a statement's or the bank's check, a move between two accounts that both wait,
 * an amount whose value isn't known), the rows keep Import anyway, under the soft lock's question,
 * and Skip. Skip keeps a row out of later imports too, as a deleted row is.
 *
 * Shown after an import (ImportAfter.tsx), in an account's Balance check (BalanceCheck.tsx), in its
 * drawer (AccountDetailDrawer.tsx) and on Transfers to check (TransferReviews.tsx).
 */
import { createMemo, createSignal, createUniqueId, For, Show } from 'solid-js'
import { ANCHOR_MESSAGES, checkDayLabel } from '../../../shared/balanceAnchors'
import { shortSymbol } from '../../../shared/i18n/format'
import { toCents } from '../../../shared/money'
import {
  checkShortLabel,
  nearerFigure,
  waitingCheckLine,
  waitingFigures,
  waitingQuestion,
} from '../../../shared/waitingQuestion'
import BelowZero, { cardAhead } from '../components/BelowZero'
import FloatingInput from '../components/form/FloatingInput'
import { Writable } from '../components/WriteGate'
import { apiPost, formatCurrency, toast } from '../core/api'
import { isAnswerLost, plainMessage } from '../core/apiError'
import {
  balanceNowLine,
  importAnswered,
  importedLine,
  importWaiting,
  skippedLine,
  skipWaiting,
  stillWaitingLine,
} from '../core/checkedPeriod'
import { WAITING_OUTCOMES } from '../core/checkedPeriod.messages'
import { slots, withSlots } from '../core/richText'
import { getLocalCurrency } from '../core/shownCurrency'
import { readAmount } from '../core/typedNumber'
import { localToday } from '../utils/period'
import { WAITING_ROWS } from './waitingRows.messages'
import styles from './WaitingRows.module.css'
import type { CheckedPeriodItemView, CheckedPeriodResult } from '../../../shared/checkedPeriod'
import type { WaitingAccountView } from '../../../shared/waitingQuestion'
import type { WaitingChoice } from '../core/checkedPeriod'

/** The accounts a row moves money between, as it reads: "Everyday", "Everyday to Jar". */
export function waitingAccounts(item: CheckedPeriodItemView): string {
  if (item.from_account && item.to_account) {
    return WAITING_ROWS.route({ from: item.from_account, to: item.to_account })
  }
  return item.from_account ?? item.to_account ?? ''
}

/** The row's amount with the sign of its account's side: money out, money in, or a move. */
export function waitingAmount(item: CheckedPeriodItemView): string {
  const amount = formatCurrency(item.amount, item.currency || undefined)
  if (item.from_account_id !== null && item.to_account_id === null) return `-${amount}`
  if (item.to_account_id !== null && item.from_account_id === null) return `+${amount}`
  return amount
}

/** An amount with its sign, as Balance checks writes a difference: +12.40, -3.00. */
function signedAmount(amount: number): string {
  const cents = toCents(amount)
  return `${cents > 0 ? '+' : cents < 0 ? '-' : ''}${formatCurrency(Math.abs(cents))}`
}

/** What is running: one row's Import anyway or Skip (`import:7`), or one for all the rows. */
type Busy = string | null

/** The answer picked: one of the two figures, or another amount. */
type Picked = 'keep' | 'move' | 'other'

export function WaitingRows(props: {
  /** One line per check the rows wait at: "2 rows wait at your 30 Nov 2026 check on Everyday." */
  lines: readonly string[]
  /** The rows still waiting, oldest first. */
  items: readonly CheckedPeriodItemView[]
  /** The account the rows wait at, from the list's `accounts`: what the question asks about. */
  account?: WaitingAccountView | null
  /** Which rows Import all anyway takes where nothing is asked. */
  all: WaitingChoice
  /**
   * The ids whose wait an action ended. What it returns is waited for before the buttons work
   * again: the list read once more, so no figure is one from before the action.
   */
  onActed: (ids: number[]) => unknown
  testId: string
}) {
  const id = createUniqueId()
  let root: HTMLDivElement | undefined
  const [busy, setBusy] = createSignal<Busy>(null)
  /** Rows with a twin the person said are another payment, while the block is on screen. */
  const [another, setAnother] = createSignal<ReadonlySet<number>>(new Set())
  const [picked, setPicked] = createSignal<Picked | null>(null)
  const [typed, setTyped] = createSignal('')

  /** A row whose twin is still to be told apart: it is in no sum and imports with nothing. */
  const twinOpen = (item: CheckedPeriodItemView) => item.twin !== null && !another().has(item.id)
  const settled = () => props.items.filter((item) => !twinOpen(item))
  const figures = createMemo(() =>
    props.account ? waitingFigures(props.account, settled()) : null
  )
  const asking = () => {
    const f = figures()
    return f !== null && !f.same
  }
  /** Rows the figures count: Import N rows takes them, and they show Skip alone. */
  const counted = () => new Set(figures()?.counted ?? [])
  const ownButtons = (item: CheckedPeriodItemView) => !twinOpen(item) && !counted().has(item.id)

  const typedAmount = () => readAmount(typed())
  /** Something typed that is no amount. A minus alone waits for its digits, as an empty field does. */
  const unread = () => typedAmount() === null && /[^\s+−-]/.test(typed())
  /** What a card's balance above zero means. */
  const ahead = () => cardAhead(props.account?.type, typed())
  /** The figure the answer stands for: a picked one, or the one another amount is nearer. */
  const answer = (): 'keep' | 'move' | null => {
    const choice = picked()
    const f = figures()
    if (choice === null || f === null) return null
    if (choice !== 'other') return choice
    const amount = typedAmount()
    return amount === null ? null : nearerFigure(f, amount)
  }
  const options = () => {
    const f = figures()
    if (!f) return []
    const both = [
      { key: 'keep' as const, amount: f.keep },
      { key: 'move' as const, amount: f.move },
    ]
    return both.sort((a, b) => a.amount - b.amount)
  }
  const order = (): Picked[] => [...options().map((o) => o.key), 'other']
  const radios: Partial<Record<Picked, HTMLButtonElement>> = {}
  let otherAmount: HTMLInputElement | undefined
  const onKey = (event: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
    if (step === undefined) return
    event.preventDefault()
    const list = order()
    const from = picked() ?? (step > 0 ? list[list.length - 1] : list[0])!
    const next = list[(list.indexOf(from) + step + list.length) % list.length]!
    setPicked(next)
    radios[next]?.focus()
  }

  /** After an action: focus stays somewhere sensible when the rows it took were the last. */
  const afterAction = (emptied: boolean) => {
    const host = root?.parentElement?.closest('section, [role="dialog"], [data-waiting-host]')
    queueMicrotask(() => {
      if (!emptied && root?.isConnected && root.contains(document.activeElement)) return
      const stillHere = root?.isConnected
        ? root.querySelector<HTMLElement>('button:not(:disabled)')
        : null
      const target =
        (!emptied && stillHere) ||
        host?.querySelector<HTMLElement>('[data-waiting-focus]') ||
        host?.querySelector<HTMLElement>('h2, h3') ||
        null
      if (!target) return
      if (!target.matches('button, a, input, [tabindex]')) target.setAttribute('tabindex', '-1')
      target.focus()
    })
  }

  /** Has the list read again. One that can't be read says so itself. */
  const readAgain = async (ids: number[]) => {
    try {
      await props.onActed(ids)
    } catch {
      // The rows stay as the list last had them.
    }
  }

  const tell = async (ids: number[]) => {
    afterAction(ids.length > 0 && props.items.every((item) => ids.includes(item.id)))
    await readAgain(ids)
  }

  /** Said, and the list read again: a refused row was often decided on another device. */
  const failed = async (err: unknown, fallback: string) => {
    toast(plainMessage(err, fallback), 'error')
    await readAgain([])
  }

  const done = async (result: CheckedPeriodResult, line: string) => {
    toast(line, 'success')
    const still = stillWaitingLine(result)
    if (still) toast(still, 'warning')
    await tell(result.items.map((item) => item.id))
  }

  /** Saved with its answer lost (core/apiError.ts): no counts to say, and the list is read again. */
  const doneWithoutAnswer = async (line: string) => {
    toast(line, 'success')
    await tell([])
  }

  const importRows = async (choice: WaitingChoice, mark: Busy) => {
    setBusy(mark)
    try {
      const result = await importWaiting(choice)
      if (result.kept) toast(WAITING_OUTCOMES.kept, 'info')
      else if (isAnswerLost(result.value)) await doneWithoutAnswer(WAITING_ROWS.imported)
      else await done(result.value, importedLine(result.value))
    } catch (err) {
      await failed(err, WAITING_ROWS.notImported)
    } finally {
      setBusy(null)
    }
  }

  const skipRows = async (choice: WaitingChoice, mark: Busy) => {
    setBusy(mark)
    try {
      const result = await skipWaiting(choice)
      if (isAnswerLost(result)) await doneWithoutAnswer(WAITING_ROWS.skipped)
      else await done(result, skippedLine(result))
    } catch (err) {
      await failed(err, WAITING_ROWS.notSkipped)
    } finally {
      setBusy(null)
    }
  }

  /** Import N rows: the counted rows with the answer, and another amount as today's balance. */
  const importAnswer = async () => {
    const f = figures()
    const check = f?.same ? 'move' : answer()
    const account = props.account
    if (!f || !check || !account) return
    const today = picked() === 'other' ? typedAmount() : null
    setBusy('answer')
    try {
      const result = await importAnswered(f.counted, check)
      if (isAnswerLost(result)) {
        await doneWithoutAnswer(WAITING_ROWS.imported)
        return
      }
      const now = balanceNowLine(result, account.account_id)
      toast(`${importedLine(result)}${now ? ` ${now}` : ''}`, 'success')
      const still = stillWaitingLine(result)
      if (still) toast(still, 'warning')
      if (today !== null && result.items.length > 0) {
        try {
          await apiPost(`/api/accounts/${account.account_id}/history`, { balance: today })
          const difference = toCents(today - (check === 'move' ? f.move : f.keep))
          toast(
            difference === 0
              ? WAITING_ROWS.todayMatches
              : WAITING_ROWS.todayDiffers({ amount: signedAmount(difference) }),
            'success'
          )
        } catch (err) {
          toast(
            WAITING_ROWS.todayNotSaved({ why: plainMessage(err, WAITING_ROWS.notSent) }),
            'error'
          )
        }
      }
      setPicked(null)
      setTyped('')
      await tell(result.items.map((item) => item.id))
    } catch (err) {
      await failed(err, WAITING_ROWS.notImported)
    } finally {
      setBusy(null)
    }
  }

  const today = localToday()
  const checkLines = () => {
    const f = figures()
    if (!f) return []
    const choice = answer()
    return f.checks.map((line) => ({
      text: waitingCheckLine(line, choice ?? 'move', (n) => formatCurrency(n), today),
      shown: choice !== null,
    }))
  }
  const importLabel = () => WAITING_ROWS.importCounted(figures()?.counted.length ?? 0)
  const plainImportIds = () =>
    props.items.filter((item) => !twinOpen(item) && ownButtons(item)).map((item) => item.id)

  return (
    <div ref={root} class={styles.block} data-test-id={props.testId}>
      <ul class={styles.lines}>
        <For each={props.lines}>
          {(line) => (
            <li class={styles.line} data-test-id="waiting-line">
              {line}
            </li>
          )}
        </For>
      </ul>
      <ul class={styles.list}>
        <For each={props.items}>
          {(item) => {
            const name = () => item.description || WAITING_ROWS.noDescription
            const day = () => checkDayLabel(item.date)
            const said = () => ({ row: name(), day: day() })
            return (
              <li class={styles.row} data-test-id="waiting-row">
                <div class={styles.text}>
                  <span class={styles.description}>{name()}</span>
                  <span class={styles.meta}>
                    <span class={styles.nowrap}>{day()}</span>
                    <Show when={waitingAccounts(item)}>
                      {(accounts) => (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span>{accounts()}</span>
                        </>
                      )}
                    </Show>
                  </span>
                </div>
                <span class={styles.amount}>{waitingAmount(item)}</span>
                <Writable>
                  <div class={styles.actions}>
                    <Show when={ownButtons(item)}>
                      <button
                        type="button"
                        class={styles.button}
                        disabled={busy() !== null}
                        aria-label={WAITING_ROWS.importAnywayOf(said())}
                        data-test-id="waiting-row-import"
                        onClick={() => void importRows({ ids: [item.id] }, `import:${item.id}`)}
                      >
                        {busy() === `import:${item.id}`
                          ? WAITING_ROWS.working
                          : WAITING_ROWS.importAnyway}
                      </button>
                    </Show>
                    <button
                      type="button"
                      class={styles.button}
                      disabled={busy() !== null}
                      aria-label={WAITING_ROWS.skipOf(said())}
                      data-test-id="waiting-row-skip"
                      onClick={() => void skipRows({ ids: [item.id] }, `skip:${item.id}`)}
                    >
                      {busy() === `skip:${item.id}` ? WAITING_ROWS.working : WAITING_ROWS.skip}
                    </button>
                  </div>
                </Writable>
                <Show when={twinOpen(item) ? item.twin : null}>
                  {(twin) => (
                    <div class={styles.twin} data-test-id="waiting-twin">
                      <span class={styles.twinText}>
                        {withSlots(
                          WAITING_ROWS.alreadyIn({
                            row: twin().description || WAITING_ROWS.noDescription,
                            ...slots('day'),
                          }),
                          {
                            day: () => (
                              <span class={styles.nowrap}>
                                {checkShortLabel(twin().date, today)}
                              </span>
                            ),
                          }
                        )}
                      </span>
                      <Writable>
                        <div class={styles.actions}>
                          <button
                            type="button"
                            class={styles.button}
                            disabled={busy() !== null}
                            aria-label={WAITING_ROWS.sameOf(said())}
                            data-test-id="waiting-twin-same"
                            onClick={() => void skipRows({ ids: [item.id] }, `skip:${item.id}`)}
                          >
                            {busy() === `skip:${item.id}`
                              ? WAITING_ROWS.working
                              : WAITING_ROWS.same}
                          </button>
                          <button
                            type="button"
                            class={styles.button}
                            disabled={busy() !== null}
                            aria-label={WAITING_ROWS.anotherOf(said())}
                            data-test-id="waiting-twin-another"
                            onClick={() => setAnother(new Set([...another(), item.id]))}
                          >
                            {WAITING_ROWS.another}
                          </button>
                        </div>
                      </Writable>
                    </div>
                  )}
                </Show>
              </li>
            )
          }}
        </For>
      </ul>

      <Show when={asking()}>
        <Writable>
          <div class={styles.question} data-test-id="waiting-question">
            <p class={styles.ask} id={`${id}-ask`}>
              {waitingQuestion(props.account?.type ?? null)}
            </p>
            <div
              class={styles.figures}
              role="radiogroup"
              aria-labelledby={`${id}-ask`}
              onKeyDown={onKey}
            >
              <For each={options()}>
                {(option) => (
                  <button
                    ref={(el) => {
                      radios[option.key] = el
                    }}
                    type="button"
                    role="radio"
                    class={styles.figure}
                    aria-checked={picked() === option.key}
                    tabindex={
                      picked() === option.key ||
                      (picked() === null && options()[0]?.key === option.key)
                        ? 0
                        : -1
                    }
                    disabled={busy() !== null}
                    data-test-id={`waiting-figure-${option.key}`}
                    onClick={() => setPicked(option.key)}
                  >
                    {formatCurrency(option.amount)}
                  </button>
                )}
              </For>
              <button
                ref={(el) => {
                  radios.other = el
                }}
                type="button"
                role="radio"
                class={styles.figure}
                aria-checked={picked() === 'other'}
                tabindex={picked() === 'other' ? 0 : -1}
                disabled={busy() !== null}
                data-test-id="waiting-figure-other"
                onClick={() => setPicked('other')}
              >
                {WAITING_ROWS.anotherAmount}
              </button>
            </div>
            <Show when={picked() === 'other'}>
              <div class={styles.other}>
                <FloatingInput
                  label={
                    props.account?.type === 'cash' ? WAITING_ROWS.cashNow : WAITING_ROWS.bankNow
                  }
                  inputmode="decimal"
                  sign={shortSymbol(getLocalCurrency())}
                  describedby={ahead() && `${id}-ahead`}
                  value={typed()}
                  onInput={setTyped}
                  testId="waiting-other-amount"
                  ref={(el) => {
                    otherAmount = el
                  }}
                />
                <div class={styles.below}>
                  <BelowZero
                    type={props.account?.type}
                    value={typed()}
                    onInput={setTyped}
                    field={() => otherAmount}
                    testId="waiting-other-below"
                  />
                  <Show when={ahead()}>
                    {(said) => (
                      <span id={`${id}-ahead`} class={styles.ahead}>
                        {said()}
                      </span>
                    )}
                  </Show>
                </div>
                <Show when={unread()}>
                  <p class={styles.error} role="alert">
                    {ANCHOR_MESSAGES.balance}
                  </p>
                </Show>
              </div>
            </Show>
            <ul class={styles.checkLines} aria-live="polite" data-test-id="waiting-check-lines">
              <For each={checkLines()}>
                {(line) => (
                  <li
                    class={styles.checkLine}
                    classList={{ [styles.reserved]: !line.shown }}
                    aria-hidden={line.shown ? undefined : 'true'}
                  >
                    {line.text}
                  </li>
                )}
              </For>
            </ul>
          </div>
        </Writable>
      </Show>

      <Writable>
        <Show
          when={figures()}
          fallback={
            <Show when={props.items.length > 1}>
              <div class={`${styles.actions} ${styles.all}`}>
                <Show when={plainImportIds().length > 0}>
                  <button
                    type="button"
                    class={styles.button}
                    disabled={busy() !== null}
                    data-test-id="waiting-import-all"
                    onClick={() =>
                      void importRows(
                        plainImportIds().length === props.items.length
                          ? props.all
                          : { ids: plainImportIds() },
                        'import-all'
                      )
                    }
                  >
                    {busy() === 'import-all' ? WAITING_ROWS.working : WAITING_ROWS.importAll}
                  </button>
                </Show>
                <button
                  type="button"
                  class={styles.button}
                  disabled={busy() !== null}
                  data-test-id="waiting-skip-all"
                  onClick={() =>
                    void skipRows({ ids: props.items.map((item) => item.id) }, 'skip-all')
                  }
                >
                  {busy() === 'skip-all' ? WAITING_ROWS.working : WAITING_ROWS.skipAll}
                </button>
              </div>
            </Show>
          }
        >
          <div class={`${styles.actions} ${styles.all}`}>
            <button
              type="button"
              class={`${styles.button} ${styles.primary}`}
              disabled={busy() !== null || (asking() && answer() === null)}
              data-test-id="waiting-import-answer"
              onClick={() => void importAnswer()}
            >
              {busy() === 'answer' ? WAITING_ROWS.working : importLabel()}
            </button>
            <Show when={props.items.length > 1}>
              <button
                type="button"
                class={styles.button}
                disabled={busy() !== null}
                data-test-id="waiting-skip-all"
                onClick={() =>
                  void skipRows({ ids: props.items.map((item) => item.id) }, 'skip-all')
                }
              >
                {busy() === 'skip-all' ? WAITING_ROWS.working : WAITING_ROWS.skipAll}
              </button>
            </Show>
          </div>
        </Show>
      </Writable>
    </div>
  )
}
