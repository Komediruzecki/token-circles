/**
 * GuidedOrbit — direction D of the entry system: a one-question-at-a-time
 * entry flow for touch and first-run. Big targets, smart defaults as one-tap
 * chips, and an orbit ring that fills as you go. Three steps — amount, then
 * category, then a confirm — reusing the same defaults as the command bar
 * (today, currency, last-used account). The gentle face of the same engine.
 */
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  Match,
  onCleanup,
  onMount,
  Show,
  Switch,
  untrack,
} from 'solid-js'
import { getLocalCurrency, toast } from '../core/api'
import { plainMessage } from '../core/apiError'
import { activeProfileId } from '../core/apiProfileScope'
import { handFocusTo, isEditableTarget } from '../core/domFocus'
import { saveQuickEntry } from '../core/entryQueue'
import { quickEntrySave } from '../core/quickEntryLists'
import { leaveTransactionDraft } from '../core/transactionDraft'
import { readAmount } from '../core/typedNumber'
import { useSheetViewport } from '../core/visualViewport'
import { dialogFocusWhile } from '../utils/dialogFocus'
import { localToday } from '../utils/period'
import styles from './GuidedOrbit.module.css'
import { fitOrb } from './orbFit'
import addStyles from './OrbitAdd/OrbitAddEntry.module.css'
import type { QuickAccount, QuickCategory, QuickEntryList } from '../core/quickEntryLists'
import type { Line, OrbFit } from './orbFit'

export interface GuidedOrbitProps {
  isOpen: () => boolean
  onClose: () => void
  /** The active profile's categories, current when shown (App, core/quickEntryLists.ts). */
  categories: QuickEntryList<QuickCategory>
  /** The active profile's accounts, from the same place. */
  accounts: QuickEntryList<QuickAccount>
  onSave: (transaction: unknown) => void
}

/**
 * Step 2 when the categories did not load: says so, with a Try again. The retry takes this away;
 * when its button held focus (a keyboard press), focus goes to `focusTarget` rather than falling
 * to the page.
 */
function CategoriesDidNotLoad(props: {
  onRetry: () => void
  focusTarget: () => HTMLElement | undefined
}) {
  let retry: HTMLButtonElement | undefined
  onCleanup(() => {
    handFocusTo(props.focusTarget(), retry)
  })
  return (
    <div class={styles.empty} data-test-id="orbit-categories-error">
      Your categories didn't load.
      <button
        ref={retry}
        type="button"
        class={styles.retry}
        onClick={() => {
          props.onRetry()
        }}
      >
        Try again
      </button>
    </div>
  )
}

const todayIso = () => localToday()
const lastAccountKey = () => `lastAccountId:${activeProfileId()}`
const STEPS = 3

/*
 * The orb: the step's question, the amount and the step count, inside a ring that fills as you
 * answer (orbFit.ts). Every line keeps ORB_CLEAR px from the ring's inner edge. The amount steps
 * down the type ramp to fit; when even 12 px does not, the ring grows instead.
 */
/** The ring's box at its usual size, px. */
const ORB_SIZE = 132
/** From the box's edge to the ring's centre line, px: room for the arc's round caps. */
const RING_INSET = 8
/** The progress arc, the thicker of the two strokes, px. */
const ARC_STROKE = 6
const ORB_CLEAR = 6
const ORB_GAP = 2
const AMOUNT_SIZES = [20, 16, 14, 12] as const
/** The size the hidden gauge rests at between measurements: the top of the ramp. */
const AMOUNT_GAUGE_PX = AMOUNT_SIZES[0]
const innerOf = (size: number) => size / 2 - RING_INSET - ARC_STROKE / 2
const sizeOf = (inner: number) => 2 * (inner + RING_INSET + ARC_STROKE / 2)
const STEP_QUESTION = ['HOW MUCH?', 'CATEGORY', 'CONFIRM'] as const

export function GuidedOrbit(props: GuidedOrbitProps) {
  const [step, setStep] = createSignal(1)
  const [amountStr, setAmountStr] = createSignal('')
  const [type, setType] = createSignal<'expense' | 'income'>('expense')
  const [categoryId, setCategoryId] = createSignal<number | null>(null)
  /** The account tapped to on the confirm step, if any. */
  const [accountPick, setAccountPick] = createSignal<number | null>(null)
  const [note, setNote] = createSignal('')
  const [date, setDate] = createSignal(todayIso())
  const [submitting, setSubmitting] = createSignal(false)
  /** Step 2's live region: it announces the category states, and takes focus from a retry. */
  let categoryStatus: HTMLDivElement | undefined

  // The keypad writes digits and one '.', at most two decimals after it ("12.", "1150.5").
  const amount = () => readAmount(amountStr()) ?? 0
  const poolCats = createMemo(() => props.categories.items().filter((c) => c.type === type()))
  const category = () => props.categories.items().find((c) => c.id === categoryId()) || null
  const accounts = () => props.accounts.items()
  /** Where the entry goes: the account tapped to, else the last one used here, else the first. */
  const account = createMemo(() => {
    const list = accounts()
    const picked = list.find((a) => a.id === accountPick())
    if (picked) return picked
    const stored = parseInt(localStorage.getItem(lastAccountKey()) || '', 10)
    return list.find((a) => a.id === stored) ?? list[0] ?? null
  })
  /** On the category step with no categories to show yet: loading, or failed. */
  const categoriesPending = () => step() === 2 && props.categories.status() !== 'ready'
  /** Nothing is offered, and nothing can be added, until both lists are in for this profile. */
  const listsLoading = () =>
    props.categories.status() === 'loading' || props.accounts.status() === 'loading'

  const reset = () => {
    setStep(1)
    setAmountStr('')
    setType('expense')
    setCategoryId(null)
    setAccountPick(null)
    setNote('')
    setDate(todayIso())
  }

  // Open, focus starts in the sheet; shut, it goes back to what had it before: the shut sheet is
  // inert, and focus left inside it would be lost (dialogFocusWhile).
  let sheetRef: HTMLDivElement | undefined
  useSheetViewport(props.isOpen)
  dialogFocusWhile(props.isOpen, () => sheetRef, {
    onEscape: () => {
      props.onClose()
    },
  })
  createEffect(() => {
    if (props.isOpen()) reset()
  })

  // keypad
  const press = (d: string) => {
    setAmountStr((s) => {
      if (d === '.' && s.includes('.')) return s
      if (d === '.' && s === '') return '0.'
      // limit to 2 decimals
      if (s.includes('.') && s.split('.')[1]?.length >= 2 && d !== '.') return s
      if (s === '0' && d !== '.') return d
      return (s + d).slice(0, 12)
    })
  }
  const backspace = () => setAmountStr((s) => s.slice(0, -1))

  const money = (n: number) =>
    new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: getLocalCurrency(),
      maximumFractionDigits: 2,
    }).format(n)

  const canNext = () => {
    if (step() === 1) return amount() > 0
    if (step() === 2) return categoryId() !== null
    return true
  }
  const next = () => {
    if (!canNext()) return
    if (step() < STEPS) setStep(step() + 1)
  }
  const back = () => {
    if (step() > 1) setStep(step() - 1)
    else props.onClose()
  }
  const pickCategory = (id: number) => {
    setCategoryId(id)
    setStep(3)
  }
  const cycleAccount = () => {
    const list = accounts()
    if (list.length < 2) return
    const at = list.findIndex((a) => a.id === account()?.id)
    setAccountPick(list[(at + 1) % list.length].id)
  }

  const submit = async () => {
    if (submitting() || listsLoading() || amount() <= 0 || categoryId() === null) return
    // The save files the entry under the active profile as it is now, and refuses a category or
    // account of any other. If the lists are no longer that profile's (it was switched in another
    // tab) or the category has gone, read again and ask for the category again instead.
    const categoriesCurrent = props.categories.isCurrent()
    const accountsCurrent = props.accounts.status() !== 'ready' || props.accounts.isCurrent()
    if (!categoriesCurrent || !category()) {
      if (!categoriesCurrent) props.categories.reload()
      if (!accountsCurrent) props.accounts.reload()
      setCategoryId(null)
      setStep(2)
      toast("That category isn't in this profile anymore. Pick one again.", 'error')
      return
    }
    // The category stands; only the accounts are another profile's. Read them again and stay on
    // this step, which shows the account the entry would now go to.
    if (!accountsCurrent) {
      props.accounts.reload()
      setAccountPick(null)
      toast(
        "That account isn't in this profile anymore. Check the account and add it again.",
        'error'
      )
      return
    }
    setSubmitting(true)
    const amt = amount()
    try {
      // The save closes the orb: the lists read what it changed on the next open, not now.
      await quickEntrySave(async () => {
        // Signed in, the entry is kept on this device and sent from there (core/entryQueue.ts),
        // so this closes at once; onSave hears of the save when its answer comes.
        const result = await saveQuickEntry(
          {
            description: note() || category()?.name || 'Quick entry',
            amount: amt,
            date: date(),
            beneficiary: '',
            payor: '',
            category_id: categoryId(),
            currency: getLocalCurrency(),
            amount_local: amt,
            exchange_rate: 1,
            type: type(),
            notes: '',
            account_id: account()?.id ?? null,
          },
          (transaction) => {
            props.onSave(transaction)
          }
        )
        if (account()) localStorage.setItem(lastAccountKey(), String(account()!.id))
        if (result.kind === 'saved') props.onSave(result.transaction)
        props.onClose()
      })
    } catch (err) {
      console.error('Guided orbit create failed:', err)
      // A refused entry says what to change, in the API's words.
      toast(plainMessage(err, "Couldn't save the entry. Try again."), 'error')
    } finally {
      setSubmitting(false)
    }
  }

  // "Transfer or more fields" is the door to the full Transactions form (transfers, tags,
  // exchange rates), carrying what was entered so far (core/transactionDraft.ts).
  let moreFieldsButton: HTMLButtonElement | undefined
  const openFullForm = () => {
    leaveTransactionDraft({
      type: type(),
      amount: amountStr(),
      categoryId: categoryId(),
      accountId: account()?.id ?? null,
      date: date(),
      note: note(),
      profileId: props.categories.profileId(),
    })
    props.onClose()
    window.location.hash = 'transactions'
  }

  // Desktop keyboard support: this modal shows on desktop too, so typing digits
  // should go straight to the amount instead of forcing clicks on the on-screen
  // keypad. Active only while open; the confirm step's text/date inputs keep
  // their own typing. Escape closes it through dialogFocusWhile above.
  createEffect(() => {
    if (!props.isOpen()) return
    const onKey = (e: KeyboardEvent) => {
      // Never hijack keyboard shortcuts (⌘K, Ctrl+digit tab-switch, …) — only
      // plain keystrokes drive the amount.
      if (e.ctrlKey || e.metaKey || e.altKey) return
      // Enter on "Transfer or more fields" presses it, on every step: it must not move on or save.
      if (e.key === 'Enter' && moreFieldsButton && document.activeElement === moreFieldsButton) {
        return
      }
      const inField = isEditableTarget(document.activeElement)
      if (step() === 1 && !inField) {
        if (e.key >= '0' && e.key <= '9') {
          e.preventDefault()
          press(e.key)
        } else if (e.key === '.' || e.key === ',') {
          e.preventDefault()
          press('.')
        } else if (e.key === 'Backspace') {
          e.preventDefault()
          backspace()
        } else if (e.key === 'Enter') {
          e.preventDefault()
          next()
        }
      } else if (step() === 3 && e.key === 'Enter' && !inField) {
        e.preventDefault()
        void submit()
      }
    }
    document.addEventListener('keydown', onKey)
    onCleanup(() => {
      document.removeEventListener('keydown', onKey)
    })
  })

  // The orb's fit, measured from the lines as drawn: the browser's own fonts and text size.
  const [orb, setOrb] = createSignal<OrbFit>({
    amountPx: AMOUNT_SIZES[0],
    inner: innerOf(ORB_SIZE),
  })
  let askLine: HTMLSpanElement | undefined
  /** The amount, hidden, measured at each size on the ramp: what the fit measures it by. */
  let amountGauge: HTMLSpanElement | undefined
  /** The amount as drawn: watched for a late font, never measured. */
  let amountLine: HTMLSpanElement | undefined
  let countLine: HTMLSpanElement | undefined
  // Widths are rounded to whole px when read; the extra px keeps a rounded-down line from fitting
  // by less than it seems.
  const lineOf = (el: HTMLElement): Line => ({ width: el.offsetWidth + 1, height: el.offsetHeight })
  /*
   * The fit depends on the text and the fonts only, never on its own last result, so a second
   * refit with nothing changed finds the same fit. It used to measure the amount as drawn, at the
   * size the last fit chose, and text does not scale linearly with its size (glyph advances snap to
   * whole px): a fit made at 16 px could measure as wanting 14 px and at 14 px as wanting 16 px,
   * and the effect below, which also read the fit, re-ran itself until the stack ran out. Now the
   * hidden gauge holds the amount at each size on the ramp in turn. The labels are one line each
   * (white-space: nowrap), so the ring's size does not change them either.
   */
  const refit = () => {
    const gauge = amountGauge
    if (!askLine || !gauge || !countLine || askLine.offsetWidth === 0) return
    // The gauge holds the amount only while it is measured, so the sheet never carries a second
    // copy of it, for a find on the page or a test that looks for the amount by its text.
    gauge.textContent = amountText()
    const measured = new Map<number, Line>()
    for (const px of AMOUNT_SIZES) {
      gauge.style.fontSize = `${px}px`
      measured.set(px, lineOf(gauge))
    }
    gauge.style.fontSize = `${AMOUNT_GAUGE_PX}px`
    gauge.textContent = ''
    const reference = measured.get(AMOUNT_GAUGE_PX)!
    const next = fitOrb({
      amountPerPx: {
        width: reference.width / AMOUNT_GAUGE_PX,
        height: reference.height / AMOUNT_GAUGE_PX,
      },
      amountAt: (px) => measured.get(px)!,
      amountSizes: AMOUNT_SIZES,
      above: [lineOf(askLine)],
      below: [lineOf(countLine)],
      gap: ORB_GAP,
      clear: ORB_CLEAR,
      baseInner: innerOf(ORB_SIZE),
    })
    // Untracked: the effect that refits must not run again because the fit it wrote changed.
    const now = untrack(orb)
    if (next.amountPx !== now.amountPx || next.inner !== now.inner) setOrb(next)
  }
  const amountText = () => (amount() > 0 ? money(amount()) : '—')
  createEffect(() => {
    amountText()
    step()
    refit()
  })
  // A font arriving late, or the browser drawing text larger, changes a line's size. The amount as
  // drawn is watched too, for its own font: a refit that its new size sets off finds the same fit.
  onMount(() => {
    void document.fonts?.ready.then(refit)
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(refit)
    for (const el of [askLine, amountLine, countLine]) if (el) watch.observe(el)
    onCleanup(() => {
      watch.disconnect()
    })
  })
  const ringSize = () => sizeOf(orb().inner)
  const ringR = () => ringSize() / 2 - RING_INSET
  const circ = () => 2 * Math.PI * ringR()
  const progress = () => (step() / STEPS) * circ()

  return (
    <div
      class={styles.overlay}
      classList={{ [styles.open]: props.isOpen() }}
      // Mounted while shut so it can fade, and inert then: out of the accessibility tree and the
      // tab order, so no screen reader finds a modal dialog nobody can see.
      inert={!props.isOpen()}
      onClick={(e) => {
        if (e.target === e.currentTarget) props.onClose()
      }}
    >
      {/* Modal only while open: the sheet stays in the page when closed, and an open dialog is
          what sends a phone's toasts to the top, clear of the keypad (Toast.module.css). */}
      <div
        ref={sheetRef}
        class={styles.sheet}
        role="dialog"
        aria-modal={props.isOpen() ? 'true' : undefined}
        aria-label="Add transaction"
      >
        <h2 class={styles.heading}>Add transaction</h2>
        <button class={styles.close} onClick={props.onClose} aria-label="Close" type="button">
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          >
            <path stroke-linecap="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>

        {/* progress orbit */}
        <div
          class={styles.ringWrap}
          style={{ width: `${ringSize()}px`, height: `${ringSize()}px` }}
        >
          <svg
            width={ringSize()}
            height={ringSize()}
            viewBox={`0 0 ${ringSize()} ${ringSize()}`}
            aria-hidden="true"
          >
            <circle
              cx={ringSize() / 2}
              cy={ringSize() / 2}
              r={ringR()}
              fill="none"
              stroke="var(--budget-bar-bg)"
              stroke-width="4"
              stroke-dasharray="2 7"
              stroke-linecap="round"
            />
            <circle
              cx={ringSize() / 2}
              cy={ringSize() / 2}
              r={ringR()}
              fill="none"
              stroke="var(--primary)"
              stroke-width={ARC_STROKE}
              stroke-linecap="round"
              stroke-dasharray={`${progress()} ${circ()}`}
              transform={`rotate(-90 ${ringSize() / 2} ${ringSize() / 2})`}
              class={styles.ringArc}
            />
          </svg>
          <div class={styles.ringCore} style={{ gap: `${ORB_GAP}px` }}>
            <span ref={askLine} class={styles.ringStep}>
              {STEP_QUESTION[step() - 1]}
            </span>
            <span
              ref={amountLine}
              class={styles.ringAmt}
              style={{ 'font-size': `${orb().amountPx}px` }}
            >
              {amountText()}
            </span>
            <span ref={countLine} class={styles.ringStep}>
              {step()}/{STEPS}
            </span>
          </div>
        </div>
        {/* The fit measures the amount here, outside the ring: hidden, empty between measures. */}
        <span
          ref={amountGauge}
          class={`${styles.ringAmt} ${styles.ringGauge}`}
          style={{ 'font-size': `${AMOUNT_GAUGE_PX}px` }}
          aria-hidden="true"
        />

        {/* STEP 1 — amount */}
        <Show when={step() === 1}>
          <div class={styles.body}>
            <div class={styles.typeToggle}>
              <button
                type="button"
                classList={{ [styles.tOn]: type() === 'expense' }}
                onClick={() => setType('expense')}
              >
                Expense
              </button>
              <button
                type="button"
                classList={{ [styles.tOn]: type() === 'income' }}
                onClick={() => setType('income')}
              >
                Income
              </button>
            </div>
            <div class={styles.keypad}>
              <For each={['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫']}>
                {(k) => (
                  <button
                    type="button"
                    class={styles.key}
                    onClick={() => {
                      if (k === '⌫') backspace()
                      else press(k)
                    }}
                    aria-label={k === '⌫' ? 'Delete' : k}
                  >
                    {k}
                  </button>
                )}
              </For>
            </div>
          </div>
        </Show>

        {/* STEP 2 — category. Its loading and failed states are written into a live region that
            is always on the page: a screen reader announces a change inside one, not a node that
            arrives with its text already in it. The chips are outside it: they are not news. */}
        <div
          ref={categoryStatus}
          aria-live="polite"
          tabindex="-1"
          data-test-id="orbit-categories-status"
          classList={{ [styles.body]: categoriesPending() }}
        >
          <Show when={categoriesPending()}>
            <Switch>
              <Match when={props.categories.status() === 'loading'}>
                <p class={styles.empty} data-test-id="orbit-categories-loading">
                  Loading your categories…
                </p>
              </Match>
              <Match when={props.categories.status() === 'error'}>
                <CategoriesDidNotLoad
                  onRetry={() => {
                    props.categories.reload()
                  }}
                  focusTarget={() => categoryStatus}
                />
              </Match>
            </Switch>
          </Show>
        </div>
        <Show when={step() === 2 && props.categories.status() === 'ready'}>
          <div class={styles.body}>
            <div class={styles.catGrid}>
              <For each={poolCats()}>
                {(c) => (
                  <button
                    type="button"
                    class={styles.catChip}
                    classList={{ [styles.catOn]: categoryId() === c.id }}
                    data-test-id="orbit-category"
                    onClick={() => {
                      pickCategory(c.id)
                    }}
                  >
                    <span
                      class={styles.catDot}
                      style={{ background: c.color || 'var(--primary)' }}
                    />
                    <span class={styles.catName}>{c.name}</span>
                  </button>
                )}
              </For>
              <Show when={poolCats().length === 0}>
                <p class={styles.empty} data-test-id="orbit-categories-empty">
                  No {type()} categories yet. Add one on the Categories page.
                </p>
              </Show>
            </div>
          </div>
        </Show>

        {/* STEP 3 — confirm */}
        <Show when={step() === 3}>
          <div class={styles.body}>
            <div class={styles.summary}>
              <div class={styles.sumRow}>
                <span class={styles.sumK}>Category</span>
                <span class={styles.sumV}>
                  <span
                    class={styles.catDot}
                    style={{ background: category()?.color || 'var(--primary)' }}
                  />
                  {category()?.name}
                </span>
              </div>
              <button
                class={styles.sumRow}
                type="button"
                onClick={() => {
                  if (props.accounts.status() === 'error') props.accounts.reload()
                  else cycleAccount()
                }}
                // aria-disabled, not disabled: a tap to try again starts a read that leaves one
                // account or none to cycle through, and a control that turns disabled drops focus to
                // the page. A tap with nothing to cycle does nothing (cycleAccount).
                aria-disabled={
                  props.accounts.status() !== 'error' && accounts().length <= 1 ? 'true' : undefined
                }
              >
                <span class={styles.sumK}>Account</span>
                <span class={styles.sumV}>
                  <Switch fallback={account()?.name ?? 'None'}>
                    <Match when={props.accounts.status() === 'loading'}>Loading…</Match>
                    <Match when={props.accounts.status() === 'error'}>
                      Didn't load. Tap to try again.
                    </Match>
                  </Switch>
                  <Show when={accounts().length > 1}>
                    <span class={styles.tapHint}>tap to change</span>
                  </Show>
                </span>
              </button>
              {/* A label, so the field is named by the word beside it and a tap anywhere on the
                  row lands in it. */}
              <label class={styles.sumRow}>
                <span class={styles.sumK}>Date</span>
                <input
                  class={styles.dateInput}
                  type="date"
                  value={date()}
                  onChange={(e) => setDate(e.currentTarget.value || todayIso())}
                />
              </label>
              <label class={styles.sumRow}>
                <span class={styles.sumK}>Note</span>
                <input
                  class={styles.noteInput}
                  type="text"
                  placeholder={category()?.name ?? 'optional'}
                  value={note()}
                  onInput={(e) => setNote(e.currentTarget.value)}
                />
              </label>
            </div>
            <button
              class={styles.addBtn}
              onClick={() => void submit()}
              disabled={submitting() || listsLoading()}
              type="button"
            >
              {submitting() ? 'Adding…' : `Add ${money(amount())}`}
            </button>
          </div>
        </Show>

        {/* nav */}
        <div class={styles.nav}>
          <button class={styles.navBack} onClick={back} type="button">
            {step() === 1 ? 'Cancel' : 'Back'}
          </button>
          <Show when={step() < STEPS}>
            <button class={styles.navNext} onClick={next} disabled={!canNext()} type="button">
              Next
            </button>
          </Show>
        </div>
        <button
          ref={moreFieldsButton}
          class={addStyles.moreFields}
          type="button"
          data-test-id="orbit-more-fields"
          onClick={openFullForm}
        >
          Transfer or more fields
        </button>
      </div>
    </div>
  )
}

export default function GuidedOrbitDefault(props: GuidedOrbitProps) {
  return <GuidedOrbit {...props} />
}
