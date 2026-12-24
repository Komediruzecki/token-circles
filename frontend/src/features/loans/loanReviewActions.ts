/**
 * What a press in the loan review does (LoanReview.tsx, and Take back on the schedule's Paid
 * sheet): it hides what it answers at once, writes, and says so in a toast whose action undoes it.
 * One press, one read: a write to /api/loans/… bumps `loans`, which reads the history again, so
 * only a refused or failed write, which bumps nothing, asks for a read. A 409, when another device
 * was faster, says the server's sentence. One press at a time.
 *
 * What a press hid stays hidden until an answer arrives whose read began after the write bumped
 * `loans` (loanHistoryApi.ts loansCounter): an answer read before it still has what was answered,
 * and would bring it back while the next press is being written.
 *
 * A toast can outlive its loan's page (the page lives on when the address moves to another loan), so
 * what it undoes or shows names the loan of the press.
 */
import { createEffect, createSignal, on } from 'solid-js'
import { showToast } from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { lingering, stopLingering } from './landing'
import { linkRun, loansCounter, takeBackPayments, takeBackRun } from './loanHistoryApi'
import { showPayments } from './loanRoute'
import type { LinkedPayment } from '../../../../shared/loanHistory/types'
import type { ToastAction } from '../../core/toastStore'
import type { HistoryLoan, LinkRequest, LoanHistory } from './loanHistoryApi'

/** The toasts of the review: a new one takes the place of the last. */
export const REVIEW_CHANNEL = 'loan-review'

export interface Done {
  message: string
  /** Undoes the press; the toast offers it as "Undo". */
  undo?: () => Promise<unknown>
  /** What the toast says once Undo is done ("12 payments unlinked."). */
  undone?: string
  /** The run just linked: the toast's "Show" opens where its payments stand. */
  run?: string
  /** A toast action in place of Undo ("Add to the plan"). */
  action?: ToastAction
  /** How long the toast stays, when not as long as any other. */
  durationMs?: number
}

export interface ActOptions {
  hide: string[]
  write: () => Promise<Done>
  failure: string
  /**
   * Called after the press hid its keys, and after each answer until one knows the write: puts
   * focus and the page back in their place (LoanReview.tsx).
   */
  settle?: () => void
}

export interface ReviewActions {
  busy: () => boolean
  /** Keys a press hid until an answer that knows its write arrives. */
  hidden: () => ReadonlySet<string>
  act: (options: ActOptions) => Promise<void>
  /** Links `links` as one run; Undo takes the run back. */
  link: (links: readonly LinkRequest[], message: string) => Promise<Done>
  /** Takes run `runId` back; Undo links its rows again. */
  takeBack: (runId: string, settle?: () => void) => void
  /** Takes linked rows back by their ids, saying `message`; Undo links them again. */
  takeBackRows: (rows: readonly LinkedPayment[], message: string, settle?: () => void) => void
}

/** The links that put `rows` back as they were, picked by the person. */
function relinks(rows: readonly LinkedPayment[]): LinkRequest[] {
  return rows.map((l) => ({
    transaction_id: l.transaction_id,
    due_date: l.stored_due_date,
    role: l.role,
    amount: l.amount,
    found_by: 'person' as const,
  }))
}

const count = (n: number) => (n === 1 ? '1 payment' : `${String(n)} payments`)

export function createReviewActions(loan: () => HistoryLoan, history: LoanHistory): ReviewActions {
  const [busy, setBusy] = createSignal(false)
  // Each hidden key, with the `loans` counter at its press: an answer read after its write bumped
  // the counter past it knows the write.
  const [hiddenAt, setHiddenAt] = createSignal<ReadonlyMap<string, number>>(new Map())
  const hidden = () => new Set(hiddenAt().keys())
  // Presses whose place is still being kept, with the counter at their press.
  let settling: { settle: () => void; at: number }[] = []

  // An answer shows what is left: a key goes once an answer read after its write arrives.
  createEffect(
    on(
      () => history.latest(),
      () => {
        const began = history.began()
        setHiddenAt((was) => new Map([...was].filter(([, at]) => at >= began)))
        const due = settling
        settling = settling.filter((one) => one.at >= began)
        queueMicrotask(() => {
          for (const one of due) {
            one.settle()
            if (!settling.includes(one)) lingering(one.settle)
          }
        })
      },
      { defer: true }
    )
  )

  const release = (keys: readonly string[]) => {
    setHiddenAt((was) => new Map([...was].filter(([key]) => !keys.includes(key))))
  }

  const undoing = (undo: () => Promise<unknown>, undone: string): ToastAction => ({
    label: 'Undo',
    onClick: () => {
      void undo()
        .then(() => {
          showToast(undone, 'success', { channel: REVIEW_CHANNEL })
        })
        .catch((err: unknown) => {
          showToast(plainMessage(err, "Couldn't undo that. Try again."), 'error', {
            channel: REVIEW_CHANNEL,
          })
          history.reload()
        })
    },
  })

  const act: ReviewActions['act'] = async ({ hide, write, failure, settle }) => {
    if (busy()) return
    setBusy(true)
    const at = loansCounter()
    const loanId = loan().id
    setHiddenAt((was) => new Map([...was, ...hide.map((key) => [key, at] as const)]))
    const keeping = settle ? { settle, at } : null
    if (keeping) {
      // The latest press owns focus and the page's place.
      stopLingering()
      settling = [keeping]
      queueMicrotask(settle!)
    }
    try {
      const done = await write()
      const { run } = done
      showToast(done.message, 'success', {
        channel: REVIEW_CHANNEL,
        also:
          run === undefined
            ? undefined
            : {
                label: 'Show',
                onClick: () => {
                  showPayments(loanId, { run })
                },
              },
        action:
          done.action ?? (done.undo ? undoing(done.undo, done.undone ?? 'Undone.') : undefined),
        durationMs: done.durationMs,
      })
    } catch (err) {
      release(hide)
      if (keeping) settling = settling.filter((one) => one !== keeping)
      showToast(plainMessage(err, failure), 'error', { channel: REVIEW_CHANNEL })
      // A refused or failed write bumps nothing: read again, so another device's answer shows.
      history.reload()
      if (settle) queueMicrotask(settle)
    } finally {
      setBusy(false)
    }
  }

  const link: ReviewActions['link'] = async (links, message) => {
    const own = loan()
    const run = await linkRun(own, links)
    const n = new Set(links.map((l) => l.transaction_id ?? `${l.due_date}|${l.role}`)).size
    return {
      message,
      run: run.run_id,
      undo: () => takeBackRun(own, run.run_id),
      undone: n === 1 ? 'Unlinked it.' : `Unlinked ${String(n)} payments.`,
    }
  }

  const takeBack: ReviewActions['takeBack'] = (runId, settle) => {
    const own = loan()
    const rows = (history.latest()?.linked ?? []).filter(
      (l) => l.source === 'loan' && l.run_id === runId
    )
    void act({
      hide: [`r:${runId}`],
      failure: "Couldn't take them back. Try again.",
      settle,
      write: async () => {
        await takeBackRun(own, runId)
        return {
          message: `Took back ${count(rows.length)}.`,
          undo: () => linkRun(own, relinks(rows)),
          undone: `${count(rows.length)} linked again.`,
        }
      },
    })
  }

  const takeBackRows: ReviewActions['takeBackRows'] = (rows, message, settle) => {
    const own = loan()
    void act({
      hide: rows.map((l) => `l:${String(l.id)}`),
      failure: "Couldn't take it back. Try again.",
      settle,
      write: async () => {
        await takeBackPayments(
          own,
          rows.map((l) => l.id)
        )
        return {
          message,
          undo: () => linkRun(own, relinks(rows)),
          undone: `${count(rows.length)} linked again.`,
        }
      },
    })
  }

  return { busy, hidden, act, link, takeBack, takeBackRows }
}
