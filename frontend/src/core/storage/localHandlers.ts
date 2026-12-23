/**
 * Local API Handlers — barrel re-export from domain handler modules
 *
 * All handler implementations live in src/core/storage/handlers/.
 * This file re-exports them for the local API router.
 */

// Auth
export { authLogin, authLogout, authMe } from './handlers/auth'

// Profiles
export {
  profileResetData,
  profilesCreate,
  profilesDelete,
  profilesGet,
  profilesList,
  profilesUpdate,
} from './handlers/profiles'

// Car Costs
export { carCostsEntries, carCostsGet, carCostsSave } from './handlers/carCosts'

// Settings
export { settingsGet, settingsUpdate, storageModeGet, storageModeSet } from './handlers/settings'

// Transactions
export {
  reconcileBatch,
  reconcileBulk,
  reconcileSummary,
  transactionEssentials,
  reconcileToggle,
  transactionsBulk,
  transactionsCreate,
  transactionsDelete,
  transactionsGet,
  transactionsList,
  transactionsMarkLoan,
  transactionsSummary,
  transactionsUpdate,
} from './handlers/transactions'

// Categories
export {
  categoriesApplyMappings,
  categoriesAutoMap,
  categoriesCreate,
  categoriesDelete,
  categoriesGet,
  categoriesList,
  categoriesPersonRows,
  categoriesUpdate,
} from './handlers/categories'

// Accounts
export {
  accountsCreate,
  accountsDelete,
  accountsGet,
  accountsHistory,
  accountsHistoryDelete,
  accountsHistoryRecord,
  accountsList,
  accountsReconciliationSummary,
  accountsRecomputeBalances,
  accountsTimeline,
  accountsUpdate,
} from './handlers/accounts'
export {
  anchorsAccept,
  anchorsAdd,
  anchorsDelete,
  anchorsEdit,
  anchorsList,
  anchorsOpening,
  balanceChecks,
} from './handlers/anchors'

// Goals
export { goalsContribute, goalsCreate, goalsDelete, goalsList, goalsUpdate } from './handlers/goals'

// A loan's payment history
export {
  loanHistoryGet,
  loanNotThisLoan,
  loanNotThisLoanUndo,
  loanPaymentsLink,
  loanPaymentsTakeBack,
  loanPaymentsTakeBackIds,
} from './handlers/loanHistory'

// Loans
export {
  loanFeeAdd,
  loanFeeDelete,
  loanFeeUpdate,
  loanInsuranceAdd,
  loanInsuranceDelete,
  loanInsuranceUpdate,
  loanPrepaymentAdd,
  loanPrepaymentsDelete,
  loanPrepaymentUpdate,
  loanRateDelete,
  loanRatesAdd,
  loanRateUpdate,
  loansCalculate,
  loansCreate,
  loansDelete,
  loansGet,
  loansList,
  loansUpdate,
} from './handlers/loans'

// Housing
export { housingCreate, housingDelete, housingList, housingUpdate } from './handlers/housing'

// Bills
export {
  billsCalendar,
  billsCreate,
  billsDelete,
  billsForgetPayee,
  billsGet,
  billsLinkedTransactions,
  billsList,
  billsPayOrMarkPaid,
  billsPayments,
  billsMarkUnpaid,
  billsNotThisOne,
  billsAutopay,
  billsPaymentsToCheck,
  billsUpcoming,
  billsUpdate,
} from './handlers/bills'

// Tags
export {
  tagsCreate,
  tagsDelete,
  tagsGetTransactions,
  tagsList,
  tagsUpdate,
  transactionsByTag,
  transactionTagsGet,
  transactionTagsSet,
} from './handlers/tags'

// Tag rules (saved filters that attach a tag to matching transactions)
export {
  tagRulesCreate,
  tagRulesDelete,
  tagRulesList,
  tagRulesPreview,
  tagRulesUpdate,
  tagsApplyRules,
  tagsBulkTagTransactions,
  tagSummary,
  tagsSummary,
} from './handlers/tagRules'

// Remembered words and payees
export {
  rememberedCreate,
  rememberedDelete,
  rememberedEdit,
  rememberedListAll,
  rememberedPreview,
} from './handlers/remembered'
export { rememberedTeach, rememberedUntaught } from './handlers/teach'

// Category Mappings
export {
  categoryMappingsCreate,
  categoryMappingsDelete,
  categoryMappingsList,
} from './handlers/categoryMappings'

// Recurring
export {
  recurringCreate,
  recurringDelete,
  recurringGet,
  recurringList,
  recurringPopulate,
  recurringUpcoming,
  recurringUpdate,
} from './handlers/recurring'

// Import / Export / Dashboard
export {
  clearAll,
  dashboardCharts,
  dashboardMain,
  dashboardNetWorth,
  dashboardSummary,
  deleteAllCategories,
  deleteAllTransactions,
  exportAll,
  exportByType,
  importData,
  reseedDemoData,
} from './handlers/importExport'

// Analytics
export {
  analyticsCashFlow,
  analyticsCategoryTrends,
  analyticsDailyHeatmap,
  analyticsDistinctYears,
  analyticsSankey,
  analyticsWeeks,
  seedCategories,
  statsMonthly,
} from './handlers/analytics'

// Calculators
export {
  compoundInterest,
  emergencyFund,
  retirementCalculate,
  retirementGoalCreate,
  retirementGoalDelete,
  retirementGoalUpdate,
  retirementGoals,
  retirementProjection,
  retirementSettingsChange,
  retirementSettingsGet,
  retirementSettingsUpdate,
} from './handlers/calculators'

// Receipts
export {
  receiptsDelete,
  receiptsGet,
  receiptsGetByTransaction,
  receiptsGetFile,
  receiptsGetFileByName,
  receiptsUpload,
} from './handlers/receipts'

// Reports
export { reportHandler, reportsCustom } from './handlers/reports'

// Import Flow
export {
  importExecute,
  importFileSheet,
  importGoogleSheet,
  importUpload,
} from './handlers/importFlow'

// Import session logs
export { importLogsCreate, importLogsDelete, importLogsList } from './handlers/importLogs'

// The sources of deleted rows: listed, and restored so the next import brings the rows back
export { transactionSourcesDeleted, transactionSourcesRestore } from './handlers/transactionSources'
export {
  transactionUnlink,
  transferReviewsDecide,
  transferReviewsDecideAll,
  transferReviewsList,
  transferReviewsScan,
} from './handlers/transferReviews'
export { transactionSeparate } from './handlers/joinedLines'
export {
  checkedPeriodImport,
  checkedPeriodListHandler as checkedPeriodList,
  checkedPeriodSkip,
} from './handlers/checkedPeriod'
export {
  importSourcesCreate,
  importSourcesDelete,
  importSourcesList,
  importSourcesUpdate,
} from './handlers/importSources'
export { importChoicesGet, importChoicesPut } from './handlers/importChoices'
export {
  importRulesDelete,
  importRulesExport,
  importRulesGet,
  importRulesImport,
  importRulesPut,
} from './handlers/importRules'

// Exchange Rates
export { exchangeRates, exchangeRateSingle } from './handlers/exchangeRates'

// Portfolio
export {
  portfolioHoldingsCreate,
  portfolioHoldingsDelete,
  portfolioHoldingsList,
  portfolioHoldingsUpdate,
  portfolioPrices,
  portfolioSummary,
} from './handlers/portfolio'

// Counterparties
export { getCounterparties } from './handlers/counterparties'

// People Ledger ("Who owes whom")
export {
  peopleCreate,
  peopleDelete,
  peopleForgive,
  peopleGetRows,
  peopleList,
  peopleMerge,
  peopleUnnamedRows,
  peopleUpdate,
} from './handlers/people'

// Budgets (split module)
export {
  budgetsAlerts,
  budgetsAllocate,
  budgetsCreate,
  budgetsBackfillFromSpending,
  budgetsDelete,
  budgetsDuplicateLast,
  budgetsForecast,
  budgetsFromExpenses,
  budgetsHistory,
  budgetsImprovements,
  budgetsList,
  budgetsRollover,
  budgetsSummary,
  budgetsUpdate,
  budgetsZeroBased,
  budgetsZeroBasedSummary,
} from './handlers/budgets'

// Logs (split module)
export { logsClear, logsCreate, logsList } from './handlers/logs'

// Cross-profile transfers
export {
  crossProfileTransferBalances,
  crossProfileTransferCreate,
  crossProfileTransferDelete,
} from './handlers/transfers'
