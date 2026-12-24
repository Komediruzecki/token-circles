/**
 * Loans: every loan at a glance, and each loan on its own page with three tabs (plan 03).
 *
 * GIVEN a user on the Loans page
 * THEN they see what is owed in total, the monthly total, the next loan to finish, and a card per
 *   loan with the share repaid, the balance, installment, rate and payoff date
 * WHEN they click a card
 * THEN its payments open on a chart under it, today marked on it; one card's at a time
 * WHEN they pick Add an extra payment in a card's menu
 * THEN the loan's Extra payments tab opens with the amount box focused
 * WHEN they click What if on a card
 * THEN the loan's Compare tab opens on the first template's first preset: the loan as planned (A)
 *   beside the what-if (B), in figures, a sentence and one chart
 * WHEN they open a loan
 * THEN its address is #loans/<id>/<tab>, which reload, back and forward all keep, with the
 *   comparison in the query (decision R7)
 * WHEN they add, edit or delete a loan, or an extra payment
 * THEN every figure follows: the write bumps the `loans` data version and the page reloads from it
 */
import {
  batch,
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
  onMount,
  Show,
} from 'solid-js'
import { formatMoney } from '../../../shared/i18n/format'
import { apiDelete, apiHouseholdGet, errorStatus, getLocalCurrency, showToast } from '../core/api'
import { plainMessage } from '../core/apiError'
import { activeProfileId } from '../core/apiProfileScope'
import { useAppState } from '../core/appStore'
import { entityVersion, invalidateEntity } from '../core/dataVersions'
import { usePageAdds } from '../core/pageAddsRegistry'
import { markPageReady } from '../core/pageReadiness'
import { refetchOnActive } from '../core/pageVisibility'
import { spotlightActive, spotlightStep, tourSteps } from '../core/spotlightStore'
import { localToday } from '../utils/period'
import { formatsFor } from './loans/loanCopy'
import { toLoanRow } from './loans/loanData'
import LoanDetail from './loans/LoanDetail'
import { FormHost } from './loans/LoanForm'
import { paymentLinesOf } from './loans/LoanPaymentPanel'
import { currentQuery, loansHash, parseLoansHash } from './loans/loanRoute'
import styles from './loans/Loans.module.css'
import LoansOverview from './loans/LoansOverview'
import type { ListedLoan, LoanRow } from './loans/loanData'
import type { FormState } from './loans/LoanForm'
import type { AddToPlan } from './loans/LoanReview'
import type { LoansRoute } from './loans/loanRoute'
import type { ListStatus } from './loans/LoansOverview'

export default function Loans() {
  const state = useAppState()
  const [rows, setRows] = createSignal<LoanRow[]>([])
  const [status, setStatus] = createSignal<ListStatus>('loading')
  const [offline, setOffline] = createSignal(false)
  const [route, setRoute] = createSignal<LoansRoute>(
    parseLoansHash(window.location.hash) ?? { view: 'overview' }
  )
  const [pendingWhatIf, setPendingWhatIf] = createSignal<number | null>(null)
  /** Add an extra payment from a card's menu: the Extra payments tab focuses its amount box. */
  const [pendingExtra, setPendingExtra] = createSignal<number | null>(null)
  /**
   * "Add to the plan" from a loan's review, for the form of its extra payments or costs. Kept here
   * with its loan, as the message it is pressed on outlives the loan's page.
   */
  const [planItem, setPlanItem] = createSignal<{ loanId: number; item: AddToPlan } | null>(null)
  const [form, setForm] = createSignal<FormState | null>(null)
  usePageAdds('loans', { loan: () => setForm({ loan: null }) })
  /**
   * The loan whose chart is open under its card. Kept here rather than in the overview, so a
   * card's menu can open the loan's own page and Back finds the chart still open.
   */
  const [openId, setOpenId] = createSignal<number | null>(null)
  /** The day the list was last read: what its figures, and an open chart's, are worked out for. */
  const [listToday, setListToday] = createSignal(localToday())

  // Another profile, another set of loans: the chart closes, so switching back does not find it
  // open again.
  createEffect(
    on(
      () => state.currentProfile?.id,
      () => setOpenId(null),
      { defer: true }
    )
  )

  const writeProfileId = () => state.currentProfile?.id ?? activeProfileId()
  const canWrite = (row: LoanRow) => row.profile_id === writeProfileId()
  const ownerName = (row: LoanRow) =>
    state.profiles.find((p) => p.id === row.profile_id)?.name ?? 'another profile'

  // The currency is a setting, read again whenever the profile data changes.
  const currency = createMemo(
    on(
      () => state.profileVersion,
      () => getLocalCurrency()
    )
  )
  const formats = createMemo(() => formatsFor(currency()))
  const axisMoney = (amount: number) =>
    formatMoney(amount, currency(), { notation: 'compact', maximumFractionDigits: 1 })

  let listToken = 0
  const loadLoans = async () => {
    const mine = ++listToken
    try {
      const data = await apiHouseholdGet<ListedLoan[]>('/api/loans')
      if (mine !== listToken) return
      const today = localToday()
      const next = data.map((loan) => toLoanRow(loan, today, writeProfileId()))
      await paymentLinesOf(next)
      if (mine !== listToken) return
      batch(() => {
        setListToday(today)
        setRows(next)
      })
      setStatus('ready')
      markPageReady('loans')
      // An open chart goes with its loan, deleted here or elsewhere: were the loan to come back
      // into the list, its chart would come back open with it.
      const open = openId()
      if (open !== null && !next.some((row) => row.id === open)) setOpenId(null)
    } catch (err) {
      if (mine !== listToken) return
      console.error('Failed to load loans:', err)
      setOffline(!window.navigator.onLine)
      if (rows().length > 0) {
        showToast('Your loans did not refresh. The figures shown may be out of date.', 'error')
      }
      setStatus('error')
      markPageReady('loans')
    }
  }

  // Load on mount, and again on a profile change or a loan write from anywhere (resume
  // revalidation included), but only while visible: a hidden page refetches when next shown.
  // Every loan write on this page bumps `loans` through apiFetch, so none reloads by hand.
  refetchOnActive(
    'loans',
    () => [state.profileVersion, entityVersion('loans')],
    () => {
      void loadLoans()
    }
  )

  /**
   * Go to a route. A new place (a loan, a tab) is a history entry, so back and forward walk it;
   * a change of what-if replaces the entry, so back leaves the comparison rather than stepping
   * through every preset tried.
   */
  const navigate = (next: LoansRoute, options: { replace?: boolean } = {}) => {
    const target = loansHash(next, currentQuery())
    if (target === window.location.hash) {
      setRoute(next)
      return
    }
    if (options.replace) {
      history.replaceState(history.state, '', target)
      setRoute(next)
    } else {
      window.location.hash = target
    }
  }

  onMount(() => {
    const onHashChange = () => {
      const next = parseLoansHash(window.location.hash)
      if (next) setRoute(next)
    }
    window.addEventListener('hashchange', onHashChange)
    onCleanup(() => {
      window.removeEventListener('hashchange', onHashChange)
    })
  })

  /**
   * Where a loan was opened from its card: Back to the list returns to the same scroll position,
   * with focus on that loan's name. Kept until the list is drawn again.
   */
  let backTo: { loanId: number; scrollY: number } | null = null
  createEffect(
    on(
      () => route().view,
      (view, before) => {
        if (view !== 'overview' || before !== 'loan' || backTo === null) return
        const { loanId, scrollY } = backTo
        backTo = null
        // Once the list is drawn (the Show's fallback renders in this turn).
        queueMicrotask(() => {
          const name = document.querySelector<HTMLButtonElement>(`[data-loan-name="${loanId}"]`)
          name?.focus({ preventScroll: true })
          window.scrollTo(0, scrollY)
        })
      }
    )
  )

  // A tour of this page points at the overview: take it there from a loan's own page.
  createEffect(() => {
    if (!spotlightActive()) return
    const step = tourSteps()[spotlightStep()]
    if (step?.requiredPage === 'loans' && route().view === 'loan') navigate({ view: 'overview' })
  })

  // A loan another tab deleted first answers 404: gone is what was asked, so the page says so and
  // reads the list again. A failed write bumps no counter, so that read has to be asked for.
  const deleteLoan = async (row: LoanRow) => {
    const leave = () => {
      const current = route()
      if (current.view === 'loan' && current.loanId === row.id) {
        navigate({ view: 'overview' }, { replace: true })
      }
    }
    try {
      await apiDelete(`/api/loans/${row.id}`)
      showToast('Loan deleted', 'success')
      leave()
    } catch (err) {
      if (errorStatus(err) === 404) {
        showToast('That loan was already deleted.', 'info')
        invalidateEntity('loans')
        leave()
        return
      }
      console.error('Failed to delete loan:', err)
      showToast(plainMessage(err, "Couldn't delete the loan. Try again."), 'error')
    }
  }

  const loanRoute = () => {
    const r = route()
    return r.view === 'loan' ? r : null
  }

  const planTab = (item: AddToPlan) => (item.role === 'fee' ? 'costs' : 'extras')
  // Turned away before the form took it: it is not filled whenever that form is opened next.
  createEffect(
    on(loanRoute, (r) => {
      const asked = planItem()
      if (asked && (r?.loanId !== asked.loanId || r.tab !== planTab(asked.item))) setPlanItem(null)
    })
  )
  const addToPlan = (loanId: number, item: AddToPlan) => {
    setPlanItem({ loanId, item })
    const here = loanRoute()
    const { b, a } = here?.loanId === loanId ? here : { b: null, a: null }
    navigate({ view: 'loan', loanId, tab: planTab(item), b, a })
  }

  return (
    <div class={`page page-loans page-enter ${styles.loans}`}>
      <Show
        when={loanRoute()}
        fallback={
          <LoansOverview
            loans={rows()}
            status={status()}
            offline={offline()}
            canWrite={canWrite}
            ownerName={ownerName}
            openId={openId()}
            today={listToday()}
            onToggle={(row) => setOpenId(openId() === row.id ? null : row.id)}
            onOpen={(row) => {
              backTo = { loanId: row.id, scrollY: window.scrollY }
              navigate({ view: 'loan', loanId: row.id, tab: 'compare', b: null, a: null })
            }}
            onClose={() => setOpenId(null)}
            onAdd={() => setForm({ loan: null })}
            onEdit={(row) => setForm({ loan: row })}
            onDelete={deleteLoan}
            onWhatIf={(row) => {
              setPendingWhatIf(row.id)
              navigate({ view: 'loan', loanId: row.id, tab: 'compare', b: null, a: null })
            }}
            onAddExtra={(row) => {
              setPendingExtra(row.id)
              navigate({ view: 'loan', loanId: row.id, tab: 'extras', b: null, a: null })
            }}
            onSchedule={(row) => {
              navigate({ view: 'loan', loanId: row.id, tab: 'schedule', b: null, a: null })
            }}
            onRetry={() => {
              setStatus('loading')
              void loadLoans()
            }}
            formats={formats()}
            axisMoney={axisMoney}
          />
        }
      >
        {(r) => {
          const row = () => rows().find((l) => l.id === r().loanId)
          return (
            <LoanDetail
              route={r()}
              row={row()}
              listStatus={status()}
              canWrite={row() ? canWrite(row()!) : false}
              ownerName={row() ? ownerName(row()!) : ''}
              pendingWhatIf={pendingWhatIf() === r().loanId}
              onPendingDone={() => setPendingWhatIf(null)}
              pendingExtra={pendingExtra() === r().loanId}
              onPendingExtraDone={() => setPendingExtra(null)}
              planItem={planItem()?.loanId === r().loanId ? planItem()!.item : null}
              onPlanItemDone={() => setPlanItem(null)}
              onAddToPlan={addToPlan}
              navigate={navigate}
              onEdit={(loan, focusRates) => setForm({ loan, focusRates })}
              onDelete={deleteLoan}
              formats={formats()}
              axisMoney={axisMoney}
            />
          )
        }}
      </Show>

      <FormHost state={form()} onClose={() => setForm(null)} />
    </div>
  )
}
