/**
 * Marking entries as reconciled, each time with a question first: the ticked ones, from the bar over the
 * selection, or every one that is left, from the page's menu (TransactionTools.tsx).
 */
import { formatNumber } from '../../../../shared/i18n/format'
import { api, toast } from '../../core/api'
import { isAnswerLost, plainMessage } from '../../core/apiError'
import { activeProfileId } from '../../core/apiProfileScope'
import { getProfiles } from '../../core/appStore'
import { showConfirm } from '../../core/confirmStore'
import { TOOLS } from './transactionTools.messages'

/** The days "all" goes over, whatever the period and the filters show. */
const FIRST_DAY = '2000-01-01'
const LAST_DAY = '2099-12-31'

/** Asks, marks while the question stays up, and says how many it was. */
async function ask(
  n: number,
  about: readonly string[],
  mark: () => Promise<{ marked: number | null }>
): Promise<void> {
  const count = { n: formatNumber(n) }
  await showConfirm(about, {
    title: TOOLS.sure(n, count),
    confirmText: TOOLS.mark,
    onConfirm: async (report) => {
      report({ label: TOOLS.marking(n, count) })
      try {
        const { marked } = await mark()
        toast(
          marked === null ? TOOLS.markedAll : TOOLS.marked(marked, { n: formatNumber(marked) }),
          'success'
        )
      } catch (error) {
        throw new Error(plainMessage(error, TOOLS.notMarked), { cause: error })
      }
    },
  })
}

/** The ticked entries, and no other. */
export async function askToReconcile(ids: readonly number[]): Promise<void> {
  if (ids.length === 0) return
  await ask(ids.length, [], async () => {
    const answer = await api.reconcileByIds([...ids])
    return { marked: isAnswerLost(answer) ? null : answer.updated }
  })
}

/**
 * Every entry of the open profile that isn't marked yet. The count is made of what the write goes over:
 * the open profile alone, however many are shown, in its own days. The summary the API has counts every
 * profile shown when the data is kept in this browser, and entries of any year.
 */
export async function askToReconcileAll(): Promise<void> {
  let left = 0
  let already = 0
  /** Not marked, and dated where the write does not go. */
  let outside = 0
  try {
    for (const entry of await api.getTransactionEssentials()) {
      if (entry.reconciled) already += 1
      else if (entry.date >= FIRST_DAY && entry.date <= LAST_DAY) left += 1
      else outside += 1
    }
  } catch (error) {
    toast(plainMessage(error, TOOLS.notCounted), 'error')
    return
  }
  const stay = outside > 0 ? TOOLS.outside(outside, { n: formatNumber(outside) }) : null
  if (left === 0) {
    toast(stay ?? TOOLS.noneLeft, 'info')
    return
  }
  const profiles = getProfiles()
  const name =
    profiles.length > 1 ? profiles.find((p) => p.id === activeProfileId())?.name : undefined
  const about = [
    TOOLS.everyOne,
    ...(name ? [TOOLS.profile({ name })] : []),
    ...(already > 0 ? [TOOLS.already(already, { n: formatNumber(already) })] : []),
    ...(stay ? [stay] : []),
  ]
  await ask(left, about, async () => {
    const answer = await api.reconcileByDateRange(FIRST_DAY, LAST_DAY)
    return { marked: isAnswerLost(answer) ? null : answer.count }
  })
}
