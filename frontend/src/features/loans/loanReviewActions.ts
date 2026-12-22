/**
 * What a press in the loan review does (LoanReview.tsx, and Take back in the schedule's Paid
 * column): it hides what it answers at once, writes, reads the proposal again and says so in a
 * toast whose action undoes it. A 409, when another device was faster, says the server's sentence
 * and reads the proposal again. One press at a time.
 */
import { createEffect, createSignal, on } from 'solid-js'
import { showToast } from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { linkRun, takeBackRun } from './loanHistoryApi'
import type { ToastAction } from '../../core/toastStore'
import type { HistoryLoan, LinkRequest, LoanHistory } from './loanHistoryApi'

export interface Done {
  message: string
  /** Undoes the press; the toast offers it as "Undo". */
  undo?: () => Promise<unknown>
  /** A toast action in place of Undo ("Add to the plan"). */
  action?: ToastAction
}

export interface ReviewActions {
  busy: () => boolean
  /** Keys a press hid until the proposal is read again. */
  hidden: () => ReadonlySet<string>
  /** The last result, for the polite live region. */
  said: () => string
  act: (options: { hide: string[]; write: () => Promise<Done>; failure: string }) => Promise<void>
  /** Links `links` as one run; Undo takes the run back. */
  link: (links: readonly LinkRequest[], message: string) => Promise<Done>
  /** Takes run `runId` back; Undo links its rows again. */
  takeBack: (runId: string) => void
}

export function createReviewActions(loan: () => HistoryLoan, history: LoanHistory): ReviewActions {
  const [busy, setBusy] = createSignal(false)
  const [hidden, setHidden] = createSignal<ReadonlySet<string>>(new Set())
  const [said, setSaid] = createSignal('')
  // A new answer shows what is left: what was hidden for it is gone from it, or back on a failure.
  createEffect(
    on(
      () => history.latest(),
      () => setHidden(new Set<string>()),
      { defer: true }
    )
  )

  const undoing = (undo: () => Promise<unknown>): ToastAction => ({
    label: 'Undo',
    onClick: () => {
      void undo()
        .then(() => {
          setSaid('Undone.')
        })
        .catch((err: unknown) => {
          showToast(plainMessage(err, "Couldn't undo that. Try again."), 'error')
        })
        .finally(() => {
          history.reload()
        })
    },
  })

  const act: ReviewActions['act'] = async ({ hide, write, failure }) => {
    if (busy()) return
    setBusy(true)
    setHidden((was) => new Set([...was, ...hide]))
    try {
      const done = await write()
      setSaid(done.message)
      showToast(done.message, 'success', {
        channel: 'loan-review',
        action: done.action ?? (done.undo ? undoing(done.undo) : undefined),
      })
    } catch (err) {
      setHidden((was) => new Set([...was].filter((key) => !hide.includes(key))))
      const message = plainMessage(err, failure)
      setSaid(message)
      showToast(message, 'error')
    } finally {
      setBusy(false)
      history.reload()
    }
  }

  const link: ReviewActions['link'] = async (links, message) => {
    const run = await linkRun(loan(), links)
    return { message, undo: () => takeBackRun(loan(), run.run_id) }
  }

  const takeBack = (runId: string) => {
    const rows = (history.latest()?.linked ?? []).filter(
      (l) => l.source === 'loan' && l.run_id === runId
    )
    void act({
      hide: [`r:${runId}`, ...rows.map((l) => `p:${l.due_date}`)],
      failure: "Couldn't take them back. Try again.",
      write: async () => {
        await takeBackRun(loan(), runId)
        return {
          message:
            rows.length === 1
              ? 'Took back 1 payment.'
              : `Took back ${String(rows.length)} payments.`,
          undo: () =>
            linkRun(
              loan(),
              rows.map((l) => ({
                transaction_id: l.transaction_id,
                due_date: l.stored_due_date,
                role: l.role,
                amount: l.amount,
                found_by: 'person' as const,
              }))
            ),
        }
      },
    })
  }

  return { busy, hidden, said, act, link, takeBack }
}
