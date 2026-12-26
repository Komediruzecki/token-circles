import { HOUSEHOLD_ACCESS, PROFILE_GONE } from '../../../../shared/householdAccess'
import { SERVER_FAILURE } from '../../../../shared/serverFailure.messages'
import { validateBody } from '../validation'
import { AccountInUseError, databaseOpen, ProfileGoneError, ProfileOwnershipError } from './idb'
import * as h from './localHandlers'

// ── Route types ──────────────────────────────────────────────────────────────

interface RouteContext {
  method: string
  path: string
  params: Record<string, string>
  query: URLSearchParams
  body: unknown
  headers?: HeadersInit
}

type Handler = (ctx: RouteContext) => Promise<Response>

interface RouteDef {
  pattern: RegExp
  methods: string[]
  handler: Handler
}

// ── Response helpers ─────────────────────────────────────────────────────────

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function methodNotAllowed(method: string, path: string): Response {
  return json({ error: `Method not allowed: ${method} ${path}` }, 405)
}

function notFound(path: string): Response {
  return json({ error: `Not found: ${path}` }, 404)
}

// ── Dispatcher helper ────────────────────────────────────────────────────────

/** Create a handler that dispatches based on HTTP method to named handlers */
function dispatch(
  handlers: Partial<Record<string, (ctx: RouteContext) => Promise<Response>>>
): Handler {
  return (ctx: RouteContext) => {
    const fn = handlers[ctx.method]
    if (fn) return fn(ctx)
    return Promise.resolve(methodNotAllowed(ctx.method, ctx.path))
  }
}

// ── Route table ──────────────────────────────────────────────────────────────

const routes: RouteDef[] = [
  // ── Health ──
  {
    pattern: /^\/health$/,
    methods: ['GET'],
    handler: () => Promise.resolve(json({ status: 'ok', timestamp: new Date().toISOString() })),
  },

  // ── Auth ──
  {
    pattern: /^\/auth\/login$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.authLogin(ctx.body) }),
  },
  {
    pattern: /^\/auth\/logout$/,
    methods: ['POST'],
    handler: dispatch({ POST: () => h.authLogout() }),
  },
  {
    pattern: /^\/auth\/me$/,
    methods: ['GET'],
    handler: dispatch({ GET: () => h.authMe() }),
  },

  // ── Profiles ──
  {
    pattern: /^\/profiles$/,
    methods: ['GET', 'POST'],
    handler: dispatch({
      GET: (ctx) => h.profilesList(ctx.query),
      POST: (ctx) => h.profilesCreate(ctx.body),
    }),
  },
  {
    pattern: /^\/profiles\/(\d+)$/,
    methods: ['GET', 'PUT', 'PATCH', 'DELETE'],
    handler: dispatch({
      GET: (ctx) => h.profilesGet(ctx.params),
      PUT: (ctx) => h.profilesUpdate(ctx.params, ctx.body),
      PATCH: (ctx) => h.profilesUpdate(ctx.params, ctx.body),
      DELETE: (ctx) => h.profilesDelete(ctx.params),
    }),
  },
  {
    pattern: /^\/profile\/data$/,
    methods: ['DELETE'],
    handler: dispatch({ DELETE: (ctx) => h.profileResetData(ctx.headers) }),
  },
  {
    pattern: /^\/profiles\/reseed-demo$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.reseedDemoData(ctx.body) }),
  },

  // ── Settings ──
  {
    pattern: /^\/settings$/,
    methods: ['GET', 'PUT'],
    handler: dispatch({
      GET: () => h.settingsGet(),
      PUT: (ctx) => h.settingsUpdate(ctx.body),
    }),
  },
  {
    pattern: /^\/settings\/set-storage$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.storageModeSet(ctx.body) }),
  },
  {
    pattern: /^\/storage-mode$/,
    methods: ['GET', 'POST'],
    handler: dispatch({
      GET: () => h.storageModeGet(),
      POST: (ctx) => h.storageModeSet(ctx.body),
    }),
  },

  // ── Dashboard (LS7) ──
  {
    pattern: /^\/dashboard$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.dashboardMain(ctx.query) }),
  },
  {
    pattern: /^\/dashboard\/summary$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.dashboardSummary(ctx.query) }),
  },
  {
    pattern: /^\/dashboard\/charts$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.dashboardCharts(ctx.query) }),
  },
  {
    pattern: /^\/dashboard\/net-worth$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.dashboardNetWorth(ctx.query) }),
  },

  // ── Analytics (LS8) ──
  {
    pattern: /^\/analytics\/cash-flow$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.analyticsCashFlow(ctx.query) }),
  },
  {
    pattern: /^\/analytics\/category-trends$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.analyticsCategoryTrends(ctx.query) }),
  },
  {
    pattern: /^\/analytics\/daily-heatmap$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.analyticsDailyHeatmap(ctx.query) }),
  },
  {
    pattern: /^\/analytics\/sankey$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.analyticsSankey(ctx.query) }),
  },
  {
    pattern: /^\/analytics\/weeks$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.analyticsWeeks(ctx.query) }),
  },
  {
    pattern: /^\/analytics\/distinct-years$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.analyticsDistinctYears(ctx.query) }),
  },

  // ── Transactions ──
  {
    pattern: /^\/transactions\/summary$/,
    methods: ['GET'],
    handler: dispatch({ GET: () => h.transactionsSummary() }),
  },
  {
    pattern: /^\/transactions\/mark-loan$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.transactionsMarkLoan(ctx.body, ctx.headers) }),
  },
  {
    pattern: /^\/transactions$/,
    methods: ['GET', 'POST', 'DELETE'],
    handler: dispatch({
      GET: (ctx) => h.transactionsList(ctx.query),
      POST: (ctx) => h.transactionsCreate(ctx.body, ctx.headers),
      DELETE: (ctx) => h.deleteAllTransactions(ctx.headers),
    }),
  },
  {
    pattern: /^\/transactions\/(\d+)$/,
    methods: ['GET', 'PUT', 'DELETE'],
    handler: dispatch({
      GET: (ctx) => h.transactionsGet(ctx.params),
      PUT: (ctx) => h.transactionsUpdate(ctx.params, ctx.body, ctx.headers),
      DELETE: (ctx) => h.transactionsDelete(ctx.params, ctx.headers, ctx.query, ctx.body),
    }),
  },
  {
    pattern: /^\/transactions\/(\d+)\/unlink$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.transactionUnlink(ctx.params, ctx.body, ctx.headers) }),
  },
  {
    pattern: /^\/transactions\/(\d+)\/separate$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.transactionSeparate(ctx.params, ctx.body, ctx.headers) }),
  },
  {
    pattern: /^\/transactions\/(\d+)\/reconcile$/,
    methods: ['PATCH'],
    handler: dispatch({ PATCH: (ctx) => h.reconcileToggle(ctx.params, ctx.headers, ctx.body) }),
  },
  {
    pattern: /^\/transactions\/reconcile\/bulk$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.reconcileBulk(ctx.body, ctx.headers) }),
  },
  {
    pattern: /^\/transactions\/reconcile\/summary$/,
    methods: ['GET'],
    handler: dispatch({ GET: () => h.reconcileSummary() }),
  },
  {
    pattern: /^\/transactions\/essentials$/,
    methods: ['GET'],
    handler: dispatch({ GET: () => h.transactionEssentials() }),
  },
  {
    pattern: /^\/transactions\/reconcile-batch$/,
    methods: ['PUT'],
    handler: dispatch({ PUT: (ctx) => h.reconcileBatch(ctx.body, ctx.headers) }),
  },

  // ── Categories ──
  {
    pattern: /^\/categories$/,
    methods: ['GET', 'POST', 'DELETE'],
    handler: dispatch({
      GET: (ctx) => h.categoriesList(ctx.query),
      POST: (ctx) => h.categoriesCreate(ctx.body, ctx.headers),
      DELETE: (ctx) => h.deleteAllCategories(ctx.headers),
    }),
  },
  {
    pattern: /^\/categories\/(\d+)$/,
    methods: ['GET', 'PUT', 'DELETE'],
    handler: dispatch({
      GET: (ctx) => h.categoriesGet(ctx.params, ctx.headers),
      PUT: (ctx) => h.categoriesUpdate(ctx.params, ctx.body, ctx.headers),
      DELETE: (ctx) => h.categoriesDelete(ctx.params, ctx.headers),
    }),
  },
  {
    pattern: /^\/categories\/(\d+)\/person-rows$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.categoriesPersonRows(ctx.params, ctx.headers) }),
  },

  // ── Accounts ──
  {
    pattern: /^\/accounts$/,
    methods: ['GET', 'POST'],
    handler: dispatch({
      GET: (ctx) => h.accountsList(ctx.headers),
      POST: (ctx) => h.accountsCreate(ctx.body, ctx.headers),
    }),
  },
  // Literal path — registered before /accounts/(\d+) so it isn't shadowed (it wouldn't
  // match the numeric pattern anyway, but keep the intent explicit).
  {
    pattern: /^\/accounts\/recompute-balances$/,
    methods: ['POST'],
    handler: dispatch({ POST: () => h.accountsRecomputeBalances() }),
  },
  {
    pattern: /^\/accounts\/(\d+)$/,
    methods: ['GET', 'PUT', 'DELETE'],
    handler: dispatch({
      GET: (ctx) => h.accountsGet(ctx.params),
      PUT: (ctx) => h.accountsUpdate(ctx.params, ctx.body),
      DELETE: (ctx) => h.accountsDelete(ctx.params),
    }),
  },
  {
    pattern: /^\/accounts\/(\d+)\/history$/,
    methods: ['GET', 'POST'],
    handler: dispatch({
      GET: (ctx) => h.accountsHistory(ctx.params),
      POST: (ctx) => h.accountsHistoryRecord(ctx.params, ctx.body),
    }),
  },
  {
    pattern: /^\/accounts\/(\d+)\/history\/(\d+)$/,
    methods: ['DELETE'],
    handler: dispatch({ DELETE: (ctx) => h.accountsHistoryDelete(ctx.params) }),
  },

  // ── Balance anchors (L3) ──
  {
    pattern: /^\/accounts\/(\d+)\/anchors$/,
    methods: ['GET', 'POST'],
    handler: dispatch({
      GET: (ctx) => h.anchorsList(ctx.params),
      POST: (ctx) => h.anchorsAdd(ctx.params, ctx.body, ctx.query),
    }),
  },
  {
    pattern: /^\/accounts\/(\d+)\/anchors\/(\d+)$/,
    methods: ['PUT', 'DELETE'],
    handler: dispatch({
      PUT: (ctx) => h.anchorsEdit(ctx.params, ctx.body),
      DELETE: (ctx) => h.anchorsDelete(ctx.params),
    }),
  },
  {
    pattern: /^\/accounts\/(\d+)\/anchors\/(\d+)\/accept$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.anchorsAccept(ctx.params) }),
  },
  {
    pattern: /^\/accounts\/(\d+)\/opening$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.anchorsOpening(ctx.params, ctx.body) }),
  },
  {
    pattern: /^\/balance-checks$/,
    methods: ['GET'],
    handler: dispatch({ GET: () => h.balanceChecks() }),
  },

  // ── Budgets ──
  {
    pattern: /^\/budgets$/,
    methods: ['GET', 'POST'],
    handler: dispatch({
      GET: () => h.budgetsList(),
      POST: (ctx) => h.budgetsCreate(ctx.body, ctx.headers),
    }),
  },
  {
    pattern: /^\/budgets\/(\d+)$/,
    methods: ['PUT', 'DELETE'],
    handler: dispatch({
      PUT: (ctx) => h.budgetsUpdate(ctx.params, ctx.body, ctx.headers),
      DELETE: (ctx) => h.budgetsDelete(ctx.params, ctx.headers),
    }),
  },
  // Budget computations
  {
    pattern: /^\/budgets\/alerts$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.budgetsAlerts(ctx.query) }),
  },
  {
    pattern: /^\/budgets\/forecast$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.budgetsForecast(ctx.query) }),
  },
  {
    pattern: /^\/budgets\/history$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.budgetsHistory(ctx.query) }),
  },
  {
    pattern: /^\/budgets\/improvements$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.budgetsImprovements(ctx.query) }),
  },
  {
    pattern: /^\/budgets\/summary$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.budgetsSummary(ctx.query) }),
  },
  {
    pattern: /^\/budgets\/zero-based$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.budgetsZeroBased(ctx.query) }),
  },
  {
    pattern: /^\/budgets\/zero-based\/summary$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.budgetsZeroBasedSummary(ctx.query) }),
  },
  {
    pattern: /^\/budgets\/allocate$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.budgetsAllocate(ctx.query, ctx.body, ctx.headers) }),
  },
  {
    pattern: /^\/budgets\/duplicate-last$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.budgetsDuplicateLast(ctx.body) }),
  },
  {
    pattern: /^\/budgets\/from-expenses$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.budgetsFromExpenses(ctx.body) }),
  },
  {
    pattern: /^\/budgets\/backfill-from-spending$/,
    methods: ['POST'],
    handler: dispatch({
      POST: (ctx) => h.budgetsBackfillFromSpending(ctx.body, ctx.headers),
    }),
  },
  {
    pattern: /^\/budgets\/(\d+)\/rollover$/,
    methods: ['PUT'],
    handler: dispatch({ PUT: (ctx) => h.budgetsRollover(ctx.params, ctx.body, ctx.headers) }),
  },

  // ── Savings goals ──
  {
    pattern: /^\/savings-goals$/,
    methods: ['GET', 'POST'],
    handler: dispatch({
      GET: () => h.goalsList(),
      POST: (ctx) => h.goalsCreate(ctx.body, ctx.headers),
    }),
  },
  {
    pattern: /^\/savings-goals\/(\d+)$/,
    methods: ['PUT', 'DELETE'],
    handler: dispatch({
      PUT: (ctx) => h.goalsUpdate(ctx.params, ctx.body, ctx.headers),
      DELETE: (ctx) => h.goalsDelete(ctx.params, ctx.headers),
    }),
  },
  {
    pattern: /^\/savings-goals\/(\d+)\/contribute$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.goalsContribute(ctx.params, ctx.body, ctx.headers) }),
  },

  // ── Loans ──
  {
    pattern: /^\/loans$/,
    methods: ['GET', 'POST'],
    handler: dispatch({
      GET: () => h.loansList(),
      POST: (ctx) => h.loansCreate(ctx.body, ctx.headers),
    }),
  },
  {
    pattern: /^\/loans\/(\d+)$/,
    methods: ['GET', 'PUT', 'DELETE'],
    handler: dispatch({
      GET: (ctx) => h.loansGet(ctx.params),
      PUT: (ctx) => h.loansUpdate(ctx.params, ctx.body, ctx.headers),
      DELETE: (ctx) => h.loansDelete(ctx.params, ctx.headers),
    }),
  },
  // A loan's payment history (shared/loanHistory, worker/src/routes/loanHistory.ts)
  {
    pattern: /^\/loans\/(\d+)\/history$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.loanHistoryGet(ctx.params, ctx.headers) }),
  },
  {
    pattern: /^\/loans\/(\d+)\/payments$/,
    methods: ['POST', 'DELETE'],
    handler: dispatch({
      POST: (ctx) => h.loanPaymentsLink(ctx.params, ctx.body, ctx.headers),
      DELETE: (ctx) => h.loanPaymentsTakeBackIds(ctx.params, ctx.body, ctx.headers),
    }),
  },
  {
    pattern: /^\/loans\/(\d+)\/payments\/runs\/([^/]+)$/,
    methods: ['DELETE'],
    handler: dispatch({ DELETE: (ctx) => h.loanPaymentsTakeBack(ctx.params, ctx.headers) }),
  },
  {
    pattern: /^\/loans\/(\d+)\/not-this-loan$/,
    methods: ['POST', 'DELETE'],
    handler: dispatch({
      POST: (ctx) => h.loanNotThisLoan(ctx.params, ctx.body, ctx.headers),
      DELETE: (ctx) => h.loanNotThisLoanUndo(ctx.params, ctx.body, ctx.headers),
    }),
  },
  {
    pattern: /^\/loans\/(\d+)\/rates$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.loanRatesAdd(ctx.params, ctx.body) }),
  },
  {
    pattern: /^\/loans\/(\d+)\/rates\/(\d+)$/,
    methods: ['PUT', 'DELETE'],
    handler: dispatch({
      PUT: (ctx) => h.loanRateUpdate(ctx.params, ctx.body),
      DELETE: (ctx) => h.loanRateDelete(ctx.params),
    }),
  },
  {
    pattern: /^\/loans\/(\d+)\/prepayments$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.loanPrepaymentAdd(ctx.params, ctx.body) }),
  },
  {
    pattern: /^\/loans\/(\d+)\/prepayments\/(\d+)$/,
    methods: ['PUT', 'DELETE'],
    handler: dispatch({
      PUT: (ctx) => h.loanPrepaymentUpdate(ctx.params, ctx.body),
      DELETE: (ctx) => h.loanPrepaymentsDelete(ctx.params),
    }),
  },
  {
    pattern: /^\/loans\/(\d+)\/insurances$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.loanInsuranceAdd(ctx.params, ctx.body) }),
  },
  {
    pattern: /^\/loans\/(\d+)\/insurances\/(\d+)$/,
    methods: ['PUT', 'DELETE'],
    handler: dispatch({
      PUT: (ctx) => h.loanInsuranceUpdate(ctx.params, ctx.body),
      DELETE: (ctx) => h.loanInsuranceDelete(ctx.params),
    }),
  },
  {
    pattern: /^\/loans\/(\d+)\/fees$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.loanFeeAdd(ctx.params, ctx.body) }),
  },
  {
    pattern: /^\/loans\/(\d+)\/fees\/(\d+)$/,
    methods: ['PUT', 'DELETE'],
    handler: dispatch({
      PUT: (ctx) => h.loanFeeUpdate(ctx.params, ctx.body),
      DELETE: (ctx) => h.loanFeeDelete(ctx.params),
    }),
  },

  // ── Export / Import / Clear ──
  {
    pattern: /^\/export$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.exportAll(ctx.query, ctx.headers) }),
  },
  {
    pattern: /^\/export\/([a-z-]+)$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.exportByType(ctx.params, ctx.query, ctx.headers) }),
  },
  {
    pattern: /^\/import$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.importData(ctx.body) }),
  },
  {
    pattern: /^\/clear-all$/,
    methods: ['DELETE'],
    handler: dispatch({ DELETE: () => h.clearAll() }),
  },

  // ── Seed ──
  {
    pattern: /^\/categories\/seed$/,
    methods: ['POST'],
    handler: dispatch({ POST: () => h.seedCategories() }),
  },

  // Transactions (extra): tags, by-tag, bulk
  {
    pattern: /^\/transactions\/(\d+)\/tags$/,
    methods: ['GET', 'POST', 'PUT'],
    handler: dispatch({
      GET: (ctx) => h.transactionTagsGet(ctx.params),
      POST: (ctx) => h.transactionTagsSet(ctx.params, ctx.body),
      PUT: (ctx) => h.transactionTagsSet(ctx.params, ctx.body),
    }),
  },
  {
    pattern: /^\/transactions\/by-tag\/(\d+)$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.transactionsByTag(ctx.params, ctx.query) }),
  },
  {
    pattern: /^\/transactions\/bulk$/,
    methods: ['PUT'],
    handler: dispatch({ PUT: (ctx) => h.transactionsBulk(ctx.body, ctx.headers) }),
  },

  // Categories: mappings, auto-map
  {
    pattern: /^\/categories\/mappings$/,
    methods: ['GET', 'POST'],
    handler: dispatch({
      GET: () => h.categoryMappingsList(),
      POST: (ctx) => h.categoryMappingsCreate(ctx.body),
    }),
  },
  {
    pattern: /^\/categories\/mappings\/(\d+)$/,
    methods: ['DELETE'],
    handler: dispatch({
      DELETE: (ctx) => h.categoryMappingsDelete(ctx.params),
    }),
  },
  // The Remembered tab: words and payees the import files by (handlers/remembered.ts)
  {
    pattern: /^\/remembered$/,
    methods: ['GET', 'POST'],
    handler: dispatch({
      GET: (ctx) => h.rememberedListAll(ctx.query),
      POST: (ctx) => h.rememberedCreate(ctx.body, ctx.headers),
    }),
  },
  {
    pattern: /^\/remembered\/preview$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.rememberedPreview(ctx.body, ctx.headers) }),
  },
  {
    pattern: /^\/remembered\/teach$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.rememberedTeach(ctx.body, ctx.headers) }),
  },
  {
    pattern: /^\/remembered\/teach\/undo$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.rememberedUntaught(ctx.body, ctx.headers) }),
  },
  {
    pattern: /^\/remembered\/(\d+)$/,
    methods: ['PATCH', 'DELETE'],
    handler: dispatch({
      PATCH: (ctx) => h.rememberedEdit(ctx.params, ctx.body, ctx.headers),
      DELETE: (ctx) => h.rememberedDelete(ctx.params, ctx.headers),
    }),
  },
  {
    pattern: /^\/categories\/auto-map$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.categoriesAutoMap(ctx.body) }),
  },
  {
    pattern: /^\/categories\/apply-mappings$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.categoriesApplyMappings(ctx.body) }),
  },

  // Accounts: timeline, reconciliation-summary
  {
    pattern: /^\/accounts\/history\/timeline$/,
    methods: ['GET'],
    handler: dispatch({ GET: () => h.accountsTimeline() }),
  },
  {
    pattern: /^\/accounts\/(\d+)\/reconciliation-summary$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.accountsReconciliationSummary(ctx.params) }),
  },

  // Loans: calculate (shared/loanSchedule.ts, the engine the Worker route runs too)
  {
    pattern: /^\/loans\/(\d+)\/calculate$/,
    methods: ['POST'],
    handler: dispatch({
      POST: (ctx) => h.loansCalculate(ctx.params),
    }),
  },

  // Bills
  {
    pattern: /^\/bills$/,
    methods: ['GET', 'POST'],
    handler: dispatch({
      GET: (ctx) => h.billsList(ctx.query),
      POST: (ctx) => h.billsCreate(ctx.body, ctx.headers),
    }),
  },
  {
    pattern: /^\/bills\/(\d+)$/,
    methods: ['GET', 'PUT', 'DELETE'],
    handler: dispatch({
      GET: (ctx) => h.billsGet(ctx.params, ctx.headers),
      PUT: (ctx) => h.billsUpdate(ctx.params, ctx.body, ctx.headers),
      DELETE: (ctx) => h.billsDelete(ctx.params, ctx.headers),
    }),
  },
  {
    pattern: /^\/bills\/upcoming$/,
    methods: ['GET'],
    handler: dispatch({ GET: () => h.billsUpcoming() }),
  },
  {
    pattern: /^\/bills\/calendar$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.billsCalendar(ctx.query) }),
  },
  {
    pattern: /^\/bills\/(\d+)\/(pay|mark-paid)$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.billsPayOrMarkPaid(ctx.params, ctx.headers, ctx.body) }),
  },
  {
    pattern: /^\/bills\/(\d+)\/payments$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.billsPayments(ctx.params, ctx.headers, ctx.query) }),
  },
  {
    pattern: /^\/bills\/linked-transactions$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.billsLinkedTransactions(ctx.headers) }),
  },
  {
    pattern: /^\/bills\/payments-to-check$/,
    methods: ['GET'],
    handler: dispatch({ GET: () => h.billsPaymentsToCheck() }),
  },
  {
    pattern: /^\/bills\/(\d+)\/forget-payee$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.billsForgetPayee(ctx.params, ctx.headers) }),
  },
  {
    pattern: /^\/bills\/(\d+)\/autopay$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.billsAutopay(ctx.params, ctx.body, ctx.headers) }),
  },
  {
    pattern: /^\/bills\/(\d+)\/not-this-one$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.billsNotThisOne(ctx.params, ctx.body, ctx.headers) }),
  },
  {
    pattern: /^\/bills\/(\d+)\/mark-unpaid$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.billsMarkUnpaid(ctx.params, ctx.body, ctx.headers) }),
  },

  // Tags
  {
    pattern: /^\/tags$/,
    methods: ['GET', 'POST'],
    handler: dispatch({
      GET: () => h.tagsList(),
      POST: (ctx) => h.tagsCreate(ctx.body, ctx.headers),
    }),
  },
  // Literal segments first — /tags/(\d+) only matches digits, but keeping the same ordering as
  // the Worker routes makes the two route tables read identically.
  {
    pattern: /^\/tags\/summary$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.tagsSummary(ctx.query) }),
  },
  {
    pattern: /^\/tags\/rules$/,
    methods: ['GET', 'POST'],
    handler: dispatch({
      GET: () => h.tagRulesList(),
      POST: (ctx) => h.tagRulesCreate(ctx.body),
    }),
  },
  {
    pattern: /^\/tags\/rules\/preview$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.tagRulesPreview(ctx.body) }),
  },
  {
    pattern: /^\/tags\/rules\/(\d+)$/,
    methods: ['PUT', 'DELETE'],
    handler: dispatch({
      PUT: (ctx) => h.tagRulesUpdate(ctx.params, ctx.body),
      DELETE: (ctx) => h.tagRulesDelete(ctx.params),
    }),
  },
  {
    pattern: /^\/tags\/(\d+)\/transactions$/,
    methods: ['GET', 'POST'],
    handler: dispatch({
      GET: (ctx) => h.tagsGetTransactions(ctx.params),
      POST: (ctx) => h.tagsBulkTagTransactions(ctx.params, ctx.body),
    }),
  },
  {
    pattern: /^\/tags\/(\d+)\/summary$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.tagSummary(ctx.params, ctx.query) }),
  },
  {
    pattern: /^\/tags\/(\d+)\/apply$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.tagsApplyRules(ctx.params, ctx.body) }),
  },
  {
    pattern: /^\/tags\/(\d+)$/,
    methods: ['PUT', 'DELETE'],
    handler: dispatch({
      PUT: (ctx) => h.tagsUpdate(ctx.params, ctx.body),
      DELETE: (ctx) => h.tagsDelete(ctx.params),
    }),
  },

  // Recurring
  {
    pattern: /^\/recurring$/,
    methods: ['GET', 'POST'],
    handler: dispatch({
      GET: () => h.recurringList(),
      POST: (ctx) => h.recurringCreate(ctx.body),
    }),
  },
  {
    pattern: /^\/recurring\/(\d+)$/,
    methods: ['GET', 'PUT', 'DELETE'],
    handler: dispatch({
      GET: (ctx) => h.recurringGet(ctx.params),
      PUT: (ctx) => h.recurringUpdate(ctx.params, ctx.body),
      DELETE: (ctx) => h.recurringDelete(ctx.params),
    }),
  },
  {
    pattern: /^\/recurring\/upcoming$/,
    methods: ['GET'],
    handler: dispatch({ GET: () => h.recurringUpcoming() }),
  },
  {
    pattern: /^\/recurring\/(\d+)\/populate$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.recurringPopulate(ctx.params) }),
  },

  // Receipts
  {
    pattern: /^\/receipts\/upload$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.receiptsUpload(ctx.body) }),
  },
  {
    pattern: /^\/receipts\/transaction\/(\d+)$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.receiptsGetByTransaction(ctx.params) }),
  },
  {
    pattern: /^\/receipts\/file\/(.+)$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.receiptsGetFileByName(ctx.params) }),
  },
  {
    pattern: /^\/receipts\/(\d+)\/file$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.receiptsGetFile(ctx.params) }),
  },
  {
    pattern: /^\/receipts\/(\d+)$/,
    methods: ['GET', 'DELETE'],
    handler: dispatch({
      GET: (ctx) => h.receiptsGet(ctx.params),
      DELETE: (ctx) => h.receiptsDelete(ctx.params),
    }),
  },
  {
    pattern: /^\/receipts$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.receiptsUpload(ctx.body) }),
  },

  // Import (LS13)
  {
    pattern: /^\/import\/upload$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.importUpload(ctx.body) }),
  },
  {
    pattern: /^\/import\/googlesheet$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.importGoogleSheet(ctx.body) }),
  },
  {
    pattern: /^\/import\/file-sheet$/,
    methods: ['POST'],
    handler: dispatch({ POST: () => h.importFileSheet() }),
  },
  {
    pattern: /^\/import\/execute$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.importExecute(ctx.body, ctx.headers) }),
  },
  {
    pattern: /^\/import-logs$/,
    methods: ['GET', 'POST'],
    handler: dispatch({
      GET: () => h.importLogsList(),
      POST: (ctx) => h.importLogsCreate(ctx.body, ctx.headers),
    }),
  },
  {
    pattern: /^\/import-logs\/(\d+)$/,
    methods: ['DELETE'],
    handler: dispatch({
      DELETE: (ctx) => h.importLogsDelete(ctx.params, ctx.headers),
    }),
  },
  {
    pattern: /^\/transaction-sources\/deleted$/,
    methods: ['GET'],
    handler: dispatch({
      GET: (ctx) => h.transactionSourcesDeleted(ctx.query, ctx.headers),
    }),
  },
  {
    pattern: /^\/transaction-sources\/restore$/,
    methods: ['POST'],
    handler: dispatch({
      POST: (ctx) => h.transactionSourcesRestore(ctx.body, ctx.headers),
    }),
  },
  {
    pattern: /^\/transfer-reviews$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.transferReviewsList(ctx.headers) }),
  },
  {
    pattern: /^\/transfer-reviews\/checked-period$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.checkedPeriodList(ctx.query, ctx.headers) }),
  },
  {
    pattern: /^\/transfer-reviews\/checked-period\/import$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.checkedPeriodImport(ctx.body, ctx.headers) }),
  },
  {
    pattern: /^\/transfer-reviews\/checked-period\/skip$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.checkedPeriodSkip(ctx.body, ctx.headers) }),
  },
  {
    pattern: /^\/transfer-reviews\/scan$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.transferReviewsScan(ctx.body, ctx.headers) }),
  },
  {
    pattern: /^\/transfer-reviews\/decide-all$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.transferReviewsDecideAll(ctx.body, ctx.headers) }),
  },
  {
    pattern: /^\/transfer-reviews\/(\d+)\/decide$/,
    methods: ['POST'],
    handler: dispatch({
      POST: (ctx) => h.transferReviewsDecide(ctx.params, ctx.body, ctx.headers),
    }),
  },
  {
    pattern: /^\/import-sources$/,
    methods: ['GET', 'POST'],
    handler: dispatch({
      GET: () => h.importSourcesList(),
      POST: (ctx) => h.importSourcesCreate(ctx.body, ctx.headers),
    }),
  },
  {
    pattern: /^\/import-sources\/(\d+)$/,
    methods: ['PUT', 'DELETE'],
    handler: dispatch({
      PUT: (ctx) => h.importSourcesUpdate(ctx.params, ctx.body, ctx.headers),
      DELETE: (ctx) => h.importSourcesDelete(ctx.params, ctx.headers),
    }),
  },
  {
    pattern: /^\/import-choices$/,
    methods: ['GET', 'PUT'],
    handler: dispatch({
      GET: (ctx) => h.importChoicesGet(ctx.query, ctx.headers),
      PUT: (ctx) => h.importChoicesPut(ctx.body, ctx.headers),
    }),
  },
  {
    pattern: /^\/import-rules$/,
    methods: ['GET', 'PUT', 'DELETE'],
    handler: dispatch({
      GET: (ctx) => h.importRulesGet(ctx.headers),
      PUT: (ctx) => h.importRulesPut(ctx.body, ctx.headers),
      DELETE: (ctx) => h.importRulesDelete(ctx.headers),
    }),
  },
  {
    pattern: /^\/import-rules\/import$/,
    methods: ['POST'],
    handler: dispatch({
      POST: (ctx) => h.importRulesImport(ctx.body, ctx.query, ctx.headers),
    }),
  },
  {
    pattern: /^\/import-rules\/export$/,
    methods: ['GET'],
    handler: dispatch({
      GET: (ctx) => h.importRulesExport(ctx.query, ctx.headers),
    }),
  },

  // Exchange rates (cached from open.er-api.com)
  {
    pattern: /^\/exchange-rates$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.exchangeRates(ctx.query) }),
  },
  {
    pattern: /^\/exchange-rates\/([A-Z]{3})\/([A-Z]{3})$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.exchangeRateSingle(ctx.params) }),
  },

  // Calculators (LS10)
  {
    pattern: /^\/retirement\/projection$/,
    methods: ['GET'],
    handler: dispatch({ GET: () => h.retirementProjection() }),
  },
  {
    pattern: /^\/retirement\/settings$/,
    methods: ['GET', 'PUT', 'PATCH'],
    handler: dispatch({
      GET: () => h.retirementSettingsGet(),
      PUT: (ctx) => h.retirementSettingsUpdate(ctx.body),
      PATCH: (ctx) => h.retirementSettingsChange(ctx.body, ctx.headers),
    }),
  },
  {
    pattern: /^\/retirement-goals$/,
    methods: ['GET', 'POST'],
    handler: dispatch({
      GET: () => h.retirementGoals(),
      POST: (ctx) => h.retirementGoalCreate(ctx.body),
    }),
  },
  {
    pattern: /^\/retirement-goals\/(\d+)$/,
    methods: ['PUT', 'DELETE'],
    handler: dispatch({
      PUT: (ctx) => h.retirementGoalUpdate(ctx.params, ctx.body),
      DELETE: (ctx) => h.retirementGoalDelete(ctx.params),
    }),
  },
  {
    pattern: /^\/housing$/,
    methods: ['GET', 'POST'],
    handler: dispatch({
      GET: () => h.housingList(),
      POST: (ctx) => h.housingCreate(ctx.body),
    }),
  },
  {
    pattern: /^\/housing\/(\d+)$/,
    methods: ['PUT', 'DELETE'],
    handler: dispatch({
      PUT: (ctx) => h.housingUpdate(ctx.params, ctx.body),
      DELETE: (ctx) => h.housingDelete(ctx.params),
    }),
  },
  {
    pattern: /^\/calculator\/compound-interest$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.compoundInterest(ctx.body) }),
  },
  {
    pattern: /^\/calculator\/retire$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.retirementCalculate(ctx.body) }),
  },
  {
    pattern: /^\/calculator\/emergency-fund$/,
    methods: ['GET'],
    handler: dispatch({ GET: () => h.emergencyFund() }),
  },
  {
    pattern: /^\/calculator\/car-costs$/,
    methods: ['GET', 'PUT'],
    handler: dispatch({
      GET: (ctx) => h.carCostsGet(ctx.headers),
      PUT: (ctx) => h.carCostsSave(ctx.body, ctx.headers),
    }),
  },
  {
    pattern: /^\/calculator\/car-costs\/entries$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.carCostsEntries(ctx.headers) }),
  },

  // Reports
  {
    pattern:
      /^\/reports\/(annual-pdf|monthly-pdf|pl-summary|pl-summary-pdf|tax-summary|tax-summary-pdf)$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.reportHandler(ctx) }),
  },
  {
    pattern: /^\/reports\/custom$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.reportsCustom(ctx.body) }),
  },

  // Stats
  {
    pattern: /^\/stats\/monthly$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.statsMonthly(ctx.query) }),
  },

  // Logs
  {
    pattern: /^\/logs$/,
    methods: ['GET', 'POST'],
    handler: dispatch({
      GET: (ctx) => h.logsList(ctx.query),
      POST: (ctx) => h.logsCreate(ctx.body),
    }),
  },
  {
    pattern: /^\/logs\/clear$/,
    methods: ['POST'],
    handler: dispatch({ POST: () => h.logsClear() }),
  },

  // ── Counterparties ──
  {
    pattern: /^\/counterparties$/,
    methods: ['GET'],
    handler: dispatch({ GET: () => h.getCounterparties() }),
  },

  // ── People Ledger ("Who owes whom") ──
  {
    pattern: /^\/people$/,
    methods: ['GET', 'POST'],
    handler: dispatch({
      GET: (ctx) => h.peopleList(ctx.headers),
      POST: (ctx) => h.peopleCreate(ctx.body, ctx.headers),
    }),
  },
  // Literal path before /people/(\d+)/rows so unnamed is never shadowed.
  {
    pattern: /^\/people\/unnamed\/rows$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.peopleUnnamedRows(ctx.headers) }),
  },
  {
    pattern: /^\/people\/(\d+)\/rows$/,
    methods: ['GET'],
    handler: dispatch({ GET: (ctx) => h.peopleGetRows(ctx.params, ctx.headers) }),
  },
  {
    pattern: /^\/people\/(\d+)\/merge$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.peopleMerge(ctx.params, ctx.body, ctx.headers) }),
  },
  {
    pattern: /^\/people\/(\d+)\/forgive$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.peopleForgive(ctx.params, ctx.body, ctx.headers) }),
  },
  {
    pattern: /^\/people\/(\d+)$/,
    methods: ['PUT', 'DELETE'],
    handler: dispatch({
      PUT: (ctx) => h.peopleUpdate(ctx.params, ctx.body, ctx.headers),
      DELETE: (ctx) => h.peopleDelete(ctx.params, ctx.headers),
    }),
  },

  // ── Portfolio ──
  {
    pattern: /^\/portfolio\/holdings$/,
    methods: ['GET', 'POST'],
    handler: dispatch({
      GET: () => h.portfolioHoldingsList(),
      POST: (ctx) => h.portfolioHoldingsCreate(ctx.body),
    }),
  },
  {
    pattern: /^\/portfolio\/holdings\/(\d+)$/,
    methods: ['PUT', 'DELETE'],
    handler: dispatch({
      PUT: (ctx) => h.portfolioHoldingsUpdate(ctx.params, ctx.body),
      DELETE: (ctx) => h.portfolioHoldingsDelete(ctx.params),
    }),
  },
  {
    pattern: /^\/portfolio\/summary$/,
    methods: ['GET'],
    handler: dispatch({ GET: () => h.portfolioSummary() }),
  },
  {
    pattern: /^\/portfolio\/prices$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.portfolioPrices(ctx.body) }),
  },

  // ── Cross-profile transfers ──
  {
    pattern: /^\/transfers\/cross-profile$/,
    methods: ['POST'],
    handler: dispatch({ POST: (ctx) => h.crossProfileTransferCreate(ctx.body) }),
  },
  {
    pattern: /^\/transfers\/balances$/,
    methods: ['GET'],
    handler: dispatch({ GET: () => h.crossProfileTransferBalances() }),
  },
  {
    pattern: /^\/transfers\/cross-profile\/([^/]+)$/,
    methods: ['DELETE'],
    handler: dispatch({ DELETE: (ctx) => h.crossProfileTransferDelete(ctx.params) }),
  },
]

/** The table's patterns and methods, for the contract suite's route guard (shared/contract). */
export const localRoutes: readonly { pattern: RegExp; methods: readonly string[] }[] = routes

// ── Router ───────────────────────────────────────────────────────────────────

function extractParams(pattern: RegExp, path: string): Record<string, string> | null {
  const match = path.match(pattern)
  if (!match) return null

  const params: Record<string, string> = {}
  for (let i = 1; i < match.length; i++) {
    if (match[i] !== undefined) {
      params[`p${i}`] = match[i]
    }
  }
  return params
}

/**
 * A failure nobody wrote words for, answered as the Worker answers one (worker/src/error-response.ts):
 * the generic sentence (SERVER_FAILURE.onOurSide), with the status kept, and what went wrong in the
 * console with the method and path. The words a handler had for it were an exception's ("Failed to
 * execute 'transaction' on 'IDBDatabase'..."), which name code a person cannot act on, and a toast
 * showed them (plainMessage in core/apiError.ts). A refusal meant for a person is a 4xx, and passes
 * as it is.
 */
function failed(method: string, path: string, status: number, what: unknown): Response {
  console.error('[routeApiRequest] Failed', { method, path, status }, what)
  return json({ error: SERVER_FAILURE.onOurSide }, status)
}

export async function routeApiRequest(url: string, init?: RequestInit): Promise<Response> {
  // Every local request waits for the database a bounded time, and then fails saying why: another
  // tab holding an upgrade up, a newer one that moved the data on, or a browser that never opened
  // it (StorageBlockedError, storageTrouble.ts). Without it, a blocked upgrade held every read, and
  // the boot screen with it, for as long as the other tab stayed open.
  await databaseOpen()
  const urlObj = new URL(url, window.location.origin)
  const method = init?.method ?? 'GET'
  const path = urlObj.pathname.replace(/^\/api/, '') || '/'

  const query = urlObj.searchParams

  let body: unknown = null
  if (init?.body) {
    if (typeof init.body === 'string') {
      try {
        body = JSON.parse(init.body)
      } catch {
        body = init.body
      }
    } else {
      body = init.body
    }
  }

  for (const route of routes) {
    const params = extractParams(route.pattern, path)
    if (params === null) continue

    if (!route.methods.includes(method)) {
      return methodNotAllowed(method, `/api${path}`)
    }

    // Validate request body against Zod schemas
    if (body !== null && (method === 'POST' || method === 'PUT' || method === 'PATCH')) {
      const validationError = validateBody(method, `/api${path}`, body)
      if (validationError) {
        // Debug: log what triggered the validation failure to find the culprit
        console.error(
          '[routeApiRequest] Validation failed',
          { method, path: `/api${path}`, body },
          'Stack:',
          new Error().stack
        )
        return validationError
      }
    }

    // The target profile is resolved per-request from the request's headers inside each
    // handler (see targetProfileIdsFromHeaders) — there is deliberately NO shared mutable
    // profile state on the adapter, so concurrent requests can never clobber one another's
    // target and a Danger Zone delete always hits the profile it was issued for.
    let answer: Response
    try {
      answer = await route.handler({
        method,
        path: `/api${path}`,
        params,
        query,
        body,
        headers: init?.headers,
      })
    } catch (err) {
      // A handler (or the adapter beneath it) threw instead of returning a Response. Map known
      // domain errors to a clean status and everything else to 500 — without this the rejection
      // escapes routeApiRequest and apiFetch as an unhandled promise rejection the UI reads as a
      // generic failure. Notably a ProfileOwnershipError on a legacy cross-linked row used to
      // surface as an unhandled 500 instead of a 400 (audit H-03).
      if (err instanceof ProfileOwnershipError) return json({ error: err.message }, 400)
      if (err instanceof AccountInUseError) return json({ error: err.message }, 409)
      // The profile this tab has open is gone: refused as the Worker refuses it (idb.ts).
      if (err instanceof ProfileGoneError)
        return json({ error: HOUSEHOLD_ACCESS.profileGone, code: PROFILE_GONE }, 403)
      return failed(method, `/api${path}`, 500, err)
    }
    // Many handlers answer their own catch with the exception's text: here, once, for them all.
    if (answer.status >= 500) {
      return failed(method, `/api${path}`, answer.status, await answer.text().catch(() => ''))
    }
    return answer
  }

  return notFound(`/api${path}`)
}
