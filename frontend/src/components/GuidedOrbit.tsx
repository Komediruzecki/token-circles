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
  on,
  onCleanup,
  onMount,
  Show,
  Switch,
  untrack,
} from 'solid-js'
import { formatDate } from '../../../shared/dateFormat'
import { formatCurrency, getLocalCurrency, toast } from '../core/api'
import { plainMessage } from '../core/apiError'
import { activeProfileId } from '../core/apiProfileScope'
import { handFocusTo, isEditableTarget } from '../core/domFocus'
import { saveQuickEntry } from '../core/entryQueue'
import { MOVE } from '../core/motion'
import { quickEntrySave } from '../core/quickEntryLists'
import { leaveTransactionDraft } from '../core/transactionDraft'
import { readAmount } from '../core/typedNumber'
import { useSheetViewport } from '../core/visualViewport'
import { WORDS } from '../core/words.messages'
import { dialogFocusWhile } from '../utils/dialogFocus'
import { localToday } from '../utils/period'
import CategoryDot from './CategoryDot'
import { reducedMotion } from './dividerMotion'
import styles from './GuidedOrbit.module.css'
import { fitOrb } from './orbFit'
import addStyles from './OrbitAdd/OrbitAddEntry.module.css'
import { QUICK_ENTRY } from './quickEntry.messages'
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
      {QUICK_ENTRY.categoriesNotLoaded}
      <button
        ref={retry}
        type="button"
        class={styles.retry}
        onClick={() => {
          props.onRetry()
        }}
      >
        {WORDS.tryAgain}
      </button>
    </div>
  )
}

const todayIso = () => localToday()
/** Where the browser has no way to be asked, or refuses, its field still takes the date typed. */
const openCalendar = (field: HTMLInputElement) => {
  try {
    field.showPicker()
  } catch {
    /* It opens by itself, or not at all. */
  }
}
const lastAccountKey = () => `lastAccountId:${activeProfileId()}`
const STEPS = 3
/** The ring is round its tick and the tick is drawn (GuidedOrbit.module.css .done), and a moment more. */
const SAVED_MS = 750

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
const ARC_STROKE = 2.5
/** A tapped key's ring, px: the line of every orbit (--line-orbit). */
const FEED_LINE = 1.25
const ORB_CLEAR = 6
const ORB_GAP = 2
const AMOUNT_SIZES = [20, 16, 14, 12] as const
/** The size the hidden gauge rests at between measurements: the top of the ramp. */
const AMOUNT_GAUGE_PX = AMOUNT_SIZES[0]
const innerOf = (size: number) => size / 2 - RING_INSET - ARC_STROKE / 2
const sizeOf = (inner: number) => 2 * (inner + RING_INSET + ARC_STROKE / 2)
const ASKS = ['amount', 'category', 'confirm'] as const

export function GuidedOrbit(props: GuidedOrbitProps) {
  const [step, setStep] = createSignal(1)
  /** Which side the step on screen came in from: the next one from the right, the last from the left. */
  const [way, setWay] = createSignal<'on' | 'back' | undefined>()
  const [amountStr, setAmountStr] = createSignal('')
  const [type, setType] = createSignal<'expense' | 'income'>('expense')
  const [categoryId, setCategoryId] = createSignal<number | null>(null)
  /** The account tapped to on the confirm step, if any. */
  const [accountPick, setAccountPick] = createSignal<number | null>(null)
  const [note, setNote] = createSignal('')
  const [date, setDate] = createSignal(todayIso())
  const [submitting, setSubmitting] = createSignal(false)
  /** The entry is in: the ring closes round a tick, and then the sheet goes. */
  const [saved, setSaved] = createSignal(false)
  /** Counts the times it was opened, so that a save closes only the sheet it was made in. */
  let opened = 0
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
    setWay(undefined)
    setAmountStr('')
    setType('expense')
    setCategoryId(null)
    setAccountPick(null)
    setNote('')
    setDate(todayIso())
    setSaved(false)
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
    if (!props.isOpen()) return
    opened++
    reset()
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

  let ringWrap: HTMLDivElement | undefined
  /** A tapped digit's ring leaves it and settles into the progress ring. It is gone when it gets there. */
  const feedRing = (key: HTMLElement) => {
    if (!sheetRef || !ringWrap || typeof key.animate !== 'function' || reducedMotion()) return
    const from = key.getBoundingClientRect()
    const to = ringWrap.getBoundingClientRect()
    const sheet = sheetRef.getBoundingClientRect()
    const ring = document.createElement('i')
    ring.className = styles.feed
    ring.style.width = ring.style.height = `${to.width}px`
    ring.style.left = `${to.left - sheet.left - sheetRef.clientLeft + sheetRef.scrollLeft}px`
    ring.style.top = `${to.top - sheet.top - sheetRef.clientTop + sheetRef.scrollTop}px`
    sheetRef.append(ring)
    const across = from.left + from.width / 2 - to.left - to.width / 2
    const down = from.top + from.height / 2 - to.top - to.height / 2
    const small = Math.min(from.width, from.height) / (to.width || 1)
    const travel = ring.animate(
      [
        {
          transform: `translate(${across}px, ${down}px) scale(${small})`,
          borderWidth: `${FEED_LINE / (small || 1)}px`,
          opacity: 0.9,
        },
        { transform: 'none', borderWidth: `${FEED_LINE}px`, opacity: 0 },
      ],
      MOVE.turn
    )
    const gone = () => {
      ring.remove()
    }
    travel.finished.then(gone, gone)
  }

  const money = (n: number) => formatCurrency(n)

  const canNext = () => {
    if (step() === 1) return amount() > 0
    if (step() === 2) return categoryId() !== null
    return true
  }
  const goTo = (to: number) => {
    setWay(to > step() ? 'on' : 'back')
    setStep(to)
  }
  const next = () => {
    if (!canNext()) return
    if (step() < STEPS) goTo(step() + 1)
  }
  const back = () => {
    if (step() > 1) goTo(step() - 1)
    else props.onClose()
  }
  const pickCategory = (id: number) => {
    setCategoryId(id)
    goTo(3)
  }
  const cycleAccount = () => {
    const list = accounts()
    if (list.length < 2) return
    const at = list.findIndex((a) => a.id === account()?.id)
    setAccountPick(list[(at + 1) % list.length].id)
  }

  /** The saved ring's moment. Nothing to wait for without movement, or once the sheet has been closed. */
  const ringCloses = async () => {
    if (!props.isOpen() || typeof sheetRef?.animate !== 'function' || reducedMotion()) return
    setSaved(true)
    await new Promise((done) => setTimeout(done, SAVED_MS))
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
      goTo(2)
      toast(QUICK_ENTRY.categoryGone, 'error')
      return
    }
    // The category stands; only the accounts are another profile's. Read them again and stay on
    // this step, which shows the account the entry would now go to.
    if (!accountsCurrent) {
      props.accounts.reload()
      setAccountPick(null)
      toast(QUICK_ENTRY.accountGone, 'error')
      return
    }
    setSubmitting(true)
    const amt = amount()
    const at = opened
    // What a save says comes once the sheet has gone, not over it.
    let sheetGone = () => {}
    const afterSheet = new Promise<void>((resolve) => (sheetGone = resolve))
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
            void afterSheet.then(() => {
              props.onSave(transaction)
            })
          }
        )
        try {
          if (account()) localStorage.setItem(lastAccountKey(), String(account()!.id))
        } catch {
          // Storage full or blocked: the entry is saved all the same, and the next one starts on the
          // first account.
        }
        await ringCloses()
        if (result.kind === 'saved') props.onSave(result.transaction)
        if (at === opened) props.onClose()
      })
    } catch (err) {
      console.error('Guided orbit create failed:', err)
      // A refused entry says what to change, in the API's words.
      toast(plainMessage(err, QUICK_ENTRY.notSaved), 'error')
    } finally {
      sheetGone()
      setSubmitting(false)
    }
  }

  /*
   * One button moves on and, at the end, adds. It is as wide as its words: from one to the next its
   * right edge stays and its left one springs to its place, so the next press is where the last one was.
   */
  const mainWords = () => {
    if (step() < STEPS) return WORDS.next
    if (saved()) return QUICK_ENTRY.added
    return submitting() ? QUICK_ENTRY.adding : QUICK_ENTRY.add({ amount: money(amount()) })
  }
  let mainButton: HTMLButtonElement | undefined
  let mainWidth = 0
  let stretching: Animation | undefined
  createEffect(
    on([mainWords, props.isOpen], ([, open], before) => {
      if (!mainButton) return
      stretching?.cancel()
      const from = mainWidth
      mainWidth = mainButton.offsetWidth
      if (!open || !before?.[1] || !from || from === mainWidth) return
      if (typeof mainButton.animate !== 'function' || reducedMotion()) return
      stretching = mainButton.animate(
        [{ width: `${from}px` }, { width: `${mainWidth}px` }],
        MOVE.open
      )
    })
  )

  // "Transfer or more fields" is the door to the full Transactions form (transfers, tags,
  // exchange rates), carrying what was entered so far (core/transactionDraft.ts).
  let moreFieldsButton: HTMLButtonElement | undefined
  const openFullForm = () => {
    // The entry is on its way or already in: a draft of it would be saved a second time.
    if (submitting()) return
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
        // On a button Enter presses that button (Category, Account, Back, Close), as everywhere.
        if (document.activeElement instanceof HTMLButtonElement) return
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
  /** The questions, hidden, measured one after the other. */
  let askGauge: HTMLSpanElement | undefined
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
    if (!askLine || !askGauge || !gauge || !countLine || askLine.offsetWidth === 0) return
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
    // The widest of the three questions, so the amount keeps one size from step to step.
    const asks: Line = { width: 0, height: 0 }
    for (const asked of ASKS) {
      askGauge.textContent = QUICK_ENTRY.asks(asked)
      const line = lineOf(askGauge)
      asks.width = Math.max(asks.width, line.width)
      asks.height = Math.max(asks.height, line.height)
    }
    askGauge.textContent = ''
    const reference = measured.get(AMOUNT_GAUGE_PX)!
    const next = fitOrb({
      amountPerPx: {
        width: reference.width / AMOUNT_GAUGE_PX,
        height: reference.height / AMOUNT_GAUGE_PX,
      },
      amountAt: (px) => measured.get(px)!,
      amountSizes: AMOUNT_SIZES,
      above: [asks],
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
        aria-label={QUICK_ENTRY.title}
        data-way={way()}
        style={{ '--ring': `${ringSize()}px` }}
      >
        <div class={styles.head}>
          <h2 class={styles.heading}>{QUICK_ENTRY.title}</h2>
          <button
            class={styles.close}
            onClick={props.onClose}
            aria-label={WORDS.close}
            type="button"
          >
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
        </div>

        {/* progress orbit */}
        <div
          ref={ringWrap}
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
              stroke="var(--border-floating)"
              stroke-opacity="0.55"
              class={styles.ringRest}
            />
            <circle
              cx={ringSize() / 2}
              cy={ringSize() / 2}
              r={ringR()}
              fill="none"
              stroke="var(--action)"
              stroke-width={ARC_STROKE}
              stroke-linecap="round"
              stroke-dasharray={`${progress()} ${circ()}`}
              transform={`rotate(-90 ${ringSize() / 2} ${ringSize() / 2})`}
              class={styles.ringArc}
            />
          </svg>
          <div
            class={styles.ringCore}
            classList={{ [styles.coreGone]: saved() }}
            style={{ gap: `${ORB_GAP}px` }}
          >
            <span ref={askLine} class={styles.ringStep}>
              {QUICK_ENTRY.asks(ASKS[step() - 1]!)}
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
          <Show when={saved()}>
            <div class={styles.done} data-test-id="orbit-saved" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
                <path pathLength="1" d="M7 12.5l3.5 3.5 6.5-7.5" />
              </svg>
            </div>
          </Show>
        </div>
        {/* The fit measures the amount here, outside the ring: hidden, empty between measures. */}
        <span
          ref={amountGauge}
          class={`${styles.ringAmt} ${styles.ringGauge}`}
          style={{ 'font-size': `${AMOUNT_GAUGE_PX}px` }}
          aria-hidden="true"
        />
        <span ref={askGauge} class={`${styles.ringStep} ${styles.ringGauge}`} aria-hidden="true" />

        {/* STEP 1 — amount */}
        <Show when={step() === 1}>
          <div class={styles.body}>
            <div class={styles.typeToggle}>
              <button
                type="button"
                class={styles.typeBtn}
                classList={{ [styles.tOn]: type() === 'expense' }}
                aria-pressed={type() === 'expense'}
                onClick={() => setType('expense')}
              >
                {QUICK_ENTRY.expense}
              </button>
              <button
                type="button"
                class={styles.typeBtn}
                classList={{ [styles.tOn]: type() === 'income' }}
                aria-pressed={type() === 'income'}
                onClick={() => setType('income')}
              >
                {QUICK_ENTRY.income}
              </button>
            </div>
            <div class={styles.keypad}>
              <For each={['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫']}>
                {(k) => (
                  <button
                    type="button"
                    class={styles.key}
                    onClick={(e) => {
                      if (k === '⌫') {
                        backspace()
                        return
                      }
                      const before = amountStr()
                      press(k)
                      // Pressed from the keyboard, a key has no finger for its ring to leave.
                      if (e.detail > 0 && amountStr() !== before) feedRing(e.currentTarget)
                    }}
                    aria-label={k === '⌫' ? QUICK_ENTRY.delete : k}
                  >
                    <Show when={k === '⌫'} fallback={k}>
                      <svg
                        width="24"
                        height="24"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.75"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M9.5 5H20a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9.5a2 2 0 0 1-1.5-.7L2.500 12 8 5.700A2 2 0 0 1 9.500 5ZM12 9.500l5 5M17 9.500l-5 5" />
                      </svg>
                    </Show>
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
                  {QUICK_ENTRY.loadingCategories}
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
                    aria-pressed={categoryId() === c.id}
                    data-test-id="orbit-category"
                    onClick={() => {
                      pickCategory(c.id)
                    }}
                  >
                    <CategoryDot color={c.color} />
                    <span class={styles.catName}>{c.name}</span>
                  </button>
                )}
              </For>
              <Show when={poolCats().length === 0}>
                <p class={styles.empty} data-test-id="orbit-categories-empty">
                  {QUICK_ENTRY.noCategories(type())}
                </p>
              </Show>
            </div>
          </div>
        </Show>

        {/* STEP 3 — confirm */}
        <Show when={step() === 3}>
          <div class={styles.body}>
            <div class={styles.summary}>
              <button
                class={styles.sumRow}
                type="button"
                onClick={() => {
                  goTo(2)
                }}
              >
                <span class={styles.sumK}>{QUICK_ENTRY.category}</span>
                <span class={styles.sumV}>
                  <CategoryDot color={category()?.color} />
                  <span class={styles.catName}>{category()?.name}</span>
                </span>
              </button>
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
                <span class={styles.sumK}>{QUICK_ENTRY.account}</span>
                <span class={styles.sumV}>
                  {/* One of several: a tap goes to the next. */}
                  <Show when={accounts().length > 1}>
                    <svg
                      class={styles.oneOf}
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M8 9.5l4-4 4 4M8 14.5l4 4 4-4" />
                    </svg>
                  </Show>
                  <span class={styles.catName}>
                    <Switch fallback={account()?.name ?? QUICK_ENTRY.noAccount}>
                      <Match when={props.accounts.status() === 'loading'}>
                        {QUICK_ENTRY.loadingAccounts}
                      </Match>
                      <Match when={props.accounts.status() === 'error'}>
                        {QUICK_ENTRY.accountsNotLoaded}
                      </Match>
                    </Switch>
                  </span>
                </span>
              </button>
              {/* A label, so the field is named by the word beside it and a tap anywhere on the
                  row lands in it. */}
              <label class={`${styles.sumRow} ${styles.dateRow}`}>
                <span class={styles.sumK}>{QUICK_ENTRY.date}</span>
                <span class={styles.sumV} aria-hidden="true">
                  {formatDate(date())}
                </span>
                {/* The browser's own field lies over the row unseen: a press anywhere opens its calendar. */}
                <input
                  class={styles.dateInput}
                  type="date"
                  aria-label={QUICK_ENTRY.date}
                  value={date()}
                  onChange={(e) => setDate(e.currentTarget.value || todayIso())}
                  onClick={(e) => {
                    openCalendar(e.currentTarget)
                  }}
                />
              </label>
              <label class={styles.sumRow}>
                <span class={styles.sumK}>{QUICK_ENTRY.note}</span>
                <input
                  class={styles.noteInput}
                  type="text"
                  placeholder={QUICK_ENTRY.addNote}
                  value={note()}
                  onInput={(e) => setNote(e.currentTarget.value)}
                />
              </label>
            </div>
          </div>
        </Show>

        {/* nav */}
        <div class={styles.nav}>
          <button class={styles.navBack} onClick={back} type="button">
            {step() === 1 ? WORDS.cancel : QUICK_ENTRY.back}
          </button>
          <button
            ref={mainButton}
            class={styles.navNext}
            type="button"
            disabled={step() < STEPS ? !canNext() : submitting() || listsLoading()}
            onClick={(e) => {
              if (step() < STEPS) next()
              // The second half of a double click on Next saves nothing.
              else if (e.detail < 2) void submit()
            }}
          >
            {mainWords()}
          </button>
        </div>
        <button
          ref={moreFieldsButton}
          class={addStyles.moreFields}
          type="button"
          data-test-id="orbit-more-fields"
          onClick={openFullForm}
        >
          {QUICK_ENTRY.more}
        </button>
      </div>
    </div>
  )
}

export default function GuidedOrbitDefault(props: GuidedOrbitProps) {
  return <GuidedOrbit {...props} />
}
