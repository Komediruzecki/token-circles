/**
 * The Loans page: the overview with a card for each loan (LoansOverview.tsx), a loan's own page
 * (LoanDetail.tsx), and the chart under a card (LoanChartPanel.tsx, LoanPayoffChart.tsx). Each tab of
 * a loan's page has a file of its own.
 */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  // The overview.
  add: 'Add loan',
  addALoan: 'Add a loan',
  allLoans: 'All loans',
  owedInTotal: 'Owed in total',
  paidEachMonth: 'Paid each month',
  acrossLoans: plural({ one: 'for {n} loan', other: 'across {n} loans' }),
  nextToFinish: 'Next to finish',
  finishesIn: 'in {when}',
  allPaidOff: 'All paid off',
  noDueDates: 'No due dates',
  yourLoans: 'Your loans',
  loadingAll: 'Loading your loans',
  offline: 'You are offline, so your loans cannot load. They will once you reconnect.',
  notLoadedAll: 'Your loans did not load. Try again in a moment.',
  notRefreshed: 'Your loans did not refresh. The figures shown may be out of date.',
  noLoans: 'No loans yet',
  noLoansWhy: 'Add one to see what is left to pay, when it ends and what it costs in interest.',
  everyPaidOff: 'Every loan here is paid off.',

  // A card.
  paidOff: 'Paid off',
  paidOffIn: 'Paid off in {when}',
  doneIn: 'Done in {when}',
  noStartDate: 'No due dates: the start date cannot be read',
  belongsTo: 'Belongs to {name}',
  /** Who a loan belongs to when that profile has no name here: "Belongs to another profile". */
  anotherProfile: 'another profile',
  moreActions: 'More actions for {loan}',
  addExtra: 'Add an extra payment',
  seeEvery: 'See every payment',
  owed: 'Owed',
  installment: 'Installment',
  rate: 'Rate',
  /** "44% repaid: €8,800.00 of €20,000.00"; {share} is the text under it. */
  repaidOf: '{share}: {repaid} of {principal}',
  shareRepaid: '{percent} repaid',
  whatIf: 'What if',
  showChart: 'Show chart: {loan}',
  hideChart: 'Hide chart: {loan}',

  // Deleting one.
  delete: 'Delete',
  deleteAsk:
    'Delete {loan}? Its extra payments and rate periods go with it. This cannot be undone.',
  deleted: 'Loan deleted',
  alreadyDeleted: 'That loan was already deleted.',
  notDeleted: "Couldn't delete the loan. Try again.",

  // A loan's page.
  loading: 'Loading the loan',
  notHere: 'This loan is not here',
  notHereWhy:
    'It may have been deleted, or it belongs to a profile that is not selected. Your other loans are on the overview.',
  backToAll: 'Back to all loans',
  /** The facts under the name, each with its figure in bold. */
  factOwed: '{amount} owed',
  factMonthly: '{amount} a month',
  factRate: '{rate} rate',
  nextPayment: 'Next payment {day}',
  someoneElses: 'This loan belongs to {name}. Switch to {name} to change it.',
  tab: select({
    compare: 'Compare',
    schedule: 'Month by month',
    extras: 'Extra payments',
    costs: 'Costs',
  }),
  paymentsNotLoaded: "This loan's payments did not load. Try again in a moment.",
  loadingPayments: "Loading the loan's payments",

  // The chart under a card.
  overTime: '{loan}: payments over time',
  repaidSoFar: 'Repaid so far',
  stillOwed: 'Still owed',
  monthsLeft: 'Months left',
  lastPayment: 'Last payment',
  neverAtThisRate: 'Never at this rate',
  chart: 'What is owed, from the first payment to the last',
  chartExtra: select({
    made: 'Extra payment of {amount} with payment {n}, {when}',
    planned: 'Planned extra payment of {amount} with payment {n}, {when}',
  }),
  neverRepaidAtThisRate: 'Never repaid at this rate',
  today: 'Today',
} as const

export type LoansMessages = typeof EN
export const LOANS = /* @__PURE__ */ defineCopy('i18n:loans', EN)
