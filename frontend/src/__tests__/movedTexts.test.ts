/**
 * A part of the app whose texts have moved to messages files (docs/languages.md) keeps none of its own:
 * one written into the page again would stay English in every language, and nothing else notices.
 *
 * It reads the source with the English diff's own eyes (scripts/i18n-english-diff.mjs), so what that
 * calls a text is one here. Add a part to MOVED once `i18n-english-diff.mjs` is content with its move.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path comes from the list below, not
   from anything outside this file. */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { englishOf, isEnglishMessages, readsEnglish } from '../../scripts/i18n-english-diff.mjs'

const SRC = join(import.meta.dirname, '..')

/** Folders, and single files, from src/, and from shared/ those with texts of their own. */
const MOVED = [
  'App.tsx',
  'components/AccountDeletion.tsx',
  'components/AccountSelect.tsx',
  'components/AutoCategorizeModal.tsx',
  'components/BadgeRail.tsx',
  'components/BelowZero.tsx',
  'components/BillingPlans.tsx',
  'components/CaptchaCheck.tsx',
  'components/captchaGate.ts',
  'components/categoryIcons.tsx',
  'components/ChangelogModal.tsx',
  'components/charts',
  'components/CheckInbox.tsx',
  'components/codeEntry.tsx',
  'components/CommandBar.tsx',
  'components/ConfirmButton.tsx',
  'components/ConfirmDialog.tsx',
  'components/ConfirmEmailScreen.tsx',
  'components/ConnectionNotice.tsx',
  'components/DangerZone.tsx',
  'components/Dashboard',
  'components/DataScopeInfo.tsx',
  'components/EmailCodeLogin.tsx',
  'components/ErrorBoundary.tsx',
  'components/ExampleDataBanner.tsx',
  'components/FinishSignUp.tsx',
  'components/form',
  'components/GettingStarted.tsx',
  'components/GlobalUtility/GlobalHeaderActions.tsx',
  'components/GlobalUtility/GlobalUtilityHost.tsx',
  'components/GlobalUtility/ProfilePanel.tsx',
  'components/guidance/AboutThisSpace.tsx',
  'components/guidance/ArticleLink.tsx',
  'components/guidance/BenchmarkCards.tsx',
  'components/guidance/CircleAnswers.tsx',
  'components/guidance/CircleDetails.tsx',
  'components/guidance/CircleGlyph.tsx',
  'components/guidance/CircleQuestions.tsx',
  'components/guidance/DashboardNextStep.tsx',
  'components/guidance/NextStepCard.tsx',
  'components/guidance/questionParts.tsx',
  'components/guidance/regionWords.ts',
  'components/guidance/SpaceQuestions.tsx',
  'components/guidance/stepAnswer.ts',
  'components/guidance/WorkingOut.tsx',
  'components/GuidedOrbit.tsx',
  'components/HomeScreenNotice.tsx',
  'components/HouseholdManager.tsx',
  'components/InstallAppButton.tsx',
  'components/KeyboardShortcutsModal.tsx',
  'components/LegalLinks.tsx',
  'components/lineForm',
  'components/LoginScreen.tsx',
  'components/LogViewer.tsx',
  'components/MonthMenus.tsx',
  'components/MultiSelectDropdown.tsx',
  'components/onboarding',
  'components/OrbitAdd',
  'components/OrbitRail/OrbitRail.tsx',
  'components/OrbitRail/RailDrawer.tsx',
  'components/OrbitRail/RailFailed.tsx',
  'components/OrbitRail/RailGroup.tsx',
  'components/OrbitRail/RailHousehold.tsx',
  'components/OrbitRail/railModel.ts',
  'components/OrbitRail/RailPin.tsx',
  'components/OrbitSpinner.tsx',
  'components/PageFailure.tsx',
  'components/PasskeyNudge.tsx',
  'components/PasskeySettings.tsx',
  'components/PeriodBar.tsx',
  'components/PeriodOrbit.tsx',
  'components/ProfileModal.tsx',
  'components/ProfileOwnerBadge.tsx',
  'components/ReauthDialog.tsx',
  'components/RenewalCycle.tsx',
  'components/ResendVerification.tsx',
  'components/ResetPassword.tsx',
  'components/ScanCharges.tsx',
  'components/SignedInDevices.tsx',
  'components/signInForm.ts',
  'components/Spotlight.tsx',
  'components/SubscriptionCatalogModal.tsx',
  'components/SubscriptionScan.tsx',
  'components/SupportContact.tsx',
  'components/ToastContainer.tsx',
  'components/TotalsOnlyPage.tsx',
  'components/tours',
  'components/TourSelectionModal.tsx',
  'components/TraceDrawer.tsx',
  'components/traceFacts.ts',
  'components/Turnstile.tsx',
  'components/TwofaChallenge.tsx',
  'components/TwofaSettings.tsx',
  'components/UpdatingOverlay.tsx',
  'components/VerifyEmailBanner.tsx',
  'components/WaitingEntriesDialog.tsx',
  'components/waitingEntryStatus.ts',
  'components/WidgetBoundary.tsx',
  'components/WriteGate.tsx',
  'core/accessCleared.ts',
  'core/accessClearedNotice.ts',
  'core/accountTypes.ts',
  'core/achievements/advice.ts',
  'core/achievements/badgeNews.ts',
  'core/achievements/definitions.ts',
  'core/achievementsStore.ts',
  'core/afterLostAnswer.ts',
  'core/apiError.ts',
  'core/apiFetch.ts',
  'core/appVersion.ts',
  'core/checkChange.ts',
  'core/checkedPeriod.ts',
  'core/circlesProfile.ts',
  'core/confirmStore.ts',
  'core/deleteDisclosure.ts',
  'core/emailVerification.ts',
  'core/entryQueueWrites.ts',
  'core/entrySender.ts',
  'core/lastBackup.ts',
  'core/loadFailure.ts',
  'core/onceKeys.ts',
  'core/pageAdds.ts',
  'core/prints',
  'core/profileAccess.ts',
  'core/reauth.ts',
  'core/restoreNotice.ts',
  'core/spotlightStore.ts',
  'core/startAgain.ts',
  'core/storage/clientPdfReports.ts',
  'core/storage/connectionNotices.ts',
  'core/storage/moveData.ts',
  'core/storage/restoreFailure.ts',
  'core/storage/storageTrouble.ts',
  'core/subscriptionMath.ts',
  'core/transferReviews.ts',
  'core/webauthn.ts',
  'features/accountForm.ts',
  'features/AccountSheet.tsx',
  'features/accountsRedesign/AccountCircles.tsx',
  'features/accountsRedesign/AccountDetailDrawer.tsx',
  'features/accountsRedesign/AccountDialog.tsx',
  'features/analyticsRedesign',
  'features/ApiAccess.tsx',
  'features/BalanceCheck.tsx',
  'features/baseCurrencyForm.ts',
  'features/billDue.ts',
  'features/billPayment.ts',
  'features/billsRedesign/BillEditorDialog.tsx',
  'features/billsRedesign/clusterRecurringItems.ts',
  'features/billsRedesign/MarkPaidSheet.tsx',
  'features/billsRedesign/MissedPayment.tsx',
  'features/billsRedesign/PayeeWordsOff.tsx',
  'features/billsRedesign/PaymentsToCheck.tsx',
  'features/billsRedesign/RecurringCalendar.tsx',
  'features/billsRedesign/RecurringDetailDrawer.tsx',
  'features/billsRedesign/RecurringOrbit.tsx',
  'features/budgetForm.ts',
  'features/budgetsRedesign/budgetsMath.ts',
  'features/budgetToasts.ts',
  'features/budgetsRedesign/BudgetDialog.tsx',
  'features/calculatorsRedesign',
  'features/carCosts',
  'features/categoriesRedesign/CategoriesRedesign.tsx',
  'features/categoriesRedesign/CategoryDialog.tsx',
  'features/categoriesRedesign/Remembered.tsx',
  'features/categoryForm.ts',
  'features/categoryReview',
  'features/colorChoices.ts',
  'features/copyLastMonth.ts',
  'features/dashboardMonth.ts',
  'features/counterpartiesRedesign',
  'features/dashboardRedesign/ActivityPanel.tsx',
  'features/dashboardRedesign/activityStore.ts',
  'features/dashboardRedesign/BudgetOrbit.tsx',
  'features/dashboardRedesign/DashboardCard.tsx',
  'features/dashboardRedesign/dashboardFocus.ts',
  'features/dashboardRedesign/DashboardHeader.tsx',
  'features/dashboardRedesign/DashboardRedesign.tsx',
  'features/dashboardRedesign/DashboardTagFilter.tsx',
  'features/dashboardRedesign/HeaderPanel.tsx',
  'features/Housing.tsx',
  'features/HousingDialog.tsx',
  'features/Import.tsx',
  'features/dashboardRedesign/MonthLine.tsx',
  'features/dashboardRedesign/NetWorthAsk.tsx',
  'features/dashboardRedesign/OverviewBadgeStrip.tsx',
  'features/dashboardRedesign/OverviewHero.tsx',
  'features/dashboardRedesign/ProgressView.tsx',
  'features/dashboardRedesign/SearchPanel.tsx',
  'features/dashboardRedesign/SpendingView.tsx',
  'features/dashboardRedesign/SubscriptionsView.tsx',
  'features/dashboardRedesign/SummaryCard.tsx',
  'features/dashboardRedesign/WealthView.tsx',
  'features/dashboardRedesign/netWorthParts.ts',
  'features/freeAlternatives',
  'features/goalForm.ts',
  'features/goalsRedesign/AddFundsDialog.tsx',
  'features/goalsRedesign/GoalDialog.tsx',
  'features/goalsRedesign/goalsMath.ts',
  'features/goalsRedesign/GoalsRedesign.tsx',
  'features/grossNet',
  'features/holdingForm.ts',
  'features/housingForm.ts',
  'features/housingKinds.tsx',
  'features/import/accountTypeChoices.ts',
  'features/import/BankImportSummary.tsx',
  'features/import/BankRulesEditor.tsx',
  'features/import/bankSummary.ts',
  'features/import/changeText.ts',
  'features/import/ConnectedSources.tsx',
  'features/import/DeletedRows.tsx',
  'features/import/ExpectedColumns.tsx',
  'features/import/filingRows.ts',
  'features/import/importAction.ts',
  'features/import/ImportAfter.tsx',
  'features/import/ImportBalances.tsx',
  'features/import/ImportDataEntry.tsx',
  'features/import/ImportFindings.tsx',
  'features/import/importFlow.ts',
  'features/import/ImportMappingStep.tsx',
  'features/import/ImportPreviewModal.tsx',
  'features/import/ImportPreviewStep.tsx',
  'features/import/importResult.ts',
  'features/import/importSourceName.ts',
  'features/import/JoinPairs.tsx',
  'features/import/keepSheet.ts',
  'features/import/pasteForm.ts',
  'features/import/PreviewCategories.tsx',
  'features/import/RowEdits.tsx',
  'features/import/SetupStrip.tsx',
  'features/import/sheetLinkForm.ts',
  'features/import/SheetSourceDialog.tsx',
  'features/import/sheetSourceForm.ts',
  'features/import/TaughtRows.tsx',
  'features/import/uploadForm.ts',
  'features/loans',
  'features/Loans.tsx',
  'features/NotFound.tsx',
  'features/newCategory.ts',
  'features/notificationsForm.ts',
  'features/people',
  'features/portfolioRedesign/HoldingDetailDrawer.tsx',
  'features/portfolioRedesign/HoldingDialog.tsx',
  'features/portfolioRedesign/portfolioModel.ts',
  'features/portfolioRedesign/PortfolioRedesign.tsx',
  'features/profileForm.ts',
  'features/ProfileTransferDialog.tsx',
  'features/profileTransferForm.ts',
  'features/progress',
  'features/Progress.tsx',
  'features/PropertyValue.tsx',
  'features/recurringForm.ts',
  'features/redesignShell/DidNotLoad.tsx',
  'features/retirementGoalForm.ts',
  'features/retirementRedesign',
  'features/settings',
  'features/Settings.tsx',
  'features/TagDialog.tsx',
  'features/tagForm.ts',
  'features/Tags.tsx',
  'features/transactionForm.ts',
  'features/transactionsRedesign/BulkBar.tsx',
  'features/transactionsRedesign/QueuedRows.tsx',
  'features/transactionsRedesign/ReceiptLine.tsx',
  'features/transactionsRedesign/RecurringDialog.tsx',
  'features/transactionsRedesign/TransactionDetailDrawer.tsx',
  'features/transactionsRedesign/TransactionFilterSheet.tsx',
  'features/transactionsRedesign/transactionGrouping.ts',
  'features/TransferReviews.tsx',
  'features/WaitingRows.tsx',
  'features/WeekOneMails.tsx',
  'utils/period.ts',
  'utils/reportSpan.ts',
  // What both runtimes say.
  '../../shared/accountSchema.ts',
  '../../shared/accountState.ts',
  '../../shared/articles.ts',
  '../../shared/balanceAnchors.ts',
  '../../shared/bankImport/parse.ts',
  '../../shared/bankImport/process.ts',
  '../../shared/bankImport/rulesSpec.ts',
  '../../shared/billAutopay.ts',
  '../../shared/billMissedCopy.ts',
  '../../shared/billPayments.ts',
  '../../shared/billSchema.ts',
  '../../shared/budgetSchema.ts',
  '../../shared/carCosts',
  '../../shared/cashFlow.ts',
  '../../shared/categoryColors.ts',
  '../../shared/categoryMappingSchema.ts',
  '../../shared/categorySchema.ts',
  '../../shared/checkedPeriod.ts',
  '../../shared/clientKey.ts',
  '../../shared/clientKeyDeleted.ts',
  '../../shared/confirmLinkSignIn.ts',
  '../../shared/crossProfileTransfer.ts',
  '../../shared/goalSchema.ts',
  '../../shared/guidance/answers.ts',
  '../../shared/guidance/cards.ts',
  '../../shared/guidance/circles.ts',
  '../../shared/guidance/circleView.ts',
  '../../shared/guidance/kinds.ts',
  '../../shared/guidance/ledger.ts',
  '../../shared/guidance/nextStep.ts',
  '../../shared/guidance/path.ts',
  '../../shared/guidance/questions.ts',
  '../../shared/guidance/savingsWords.ts',
  '../../shared/holdingSchema.ts',
  '../../shared/householdAccess.ts',
  '../../shared/householdSchema.ts',
  '../../shared/housingSchema.ts',
  '../../shared/importChoices.ts',
  '../../shared/importDate.ts',
  '../../shared/importNumber.ts',
  '../../shared/importPlan.ts',
  '../../shared/importRowChecks.ts',
  '../../shared/importSourceSchema.ts',
  '../../shared/importUpload.ts',
  '../../shared/joinedLines.ts',
  '../../shared/loanCostSchema.ts',
  '../../shared/loanHistory/schema.ts',
  '../../shared/loanSchema.ts',
  '../../shared/orientation.ts',
  '../../shared/payeeWords.ts',
  '../../shared/peopleForgive.ts',
  '../../shared/peopleLedger.ts',
  '../../shared/prints/describe.ts',
  '../../shared/profileSchema.ts',
  '../../shared/reauth.ts',
  '../../shared/recurringSchema.ts',
  '../../shared/refusal.ts',
  '../../shared/rememberedSchema.ts',
  '../../shared/reportFooter.ts',
  '../../shared/retirementGoalSchema.ts',
  '../../shared/retirementPlanSchema.ts',
  '../../shared/retirementSettings.ts',
  '../../shared/rowGuard.ts',
  '../../shared/settingsSchema.ts',
  '../../shared/signInSchema.ts',
  '../../shared/tagRules.ts',
  '../../shared/tagSchema.ts',
  '../../shared/transactionInvariant.ts',
  '../../shared/transactionSchema.ts',
  '../../shared/transactionSources.ts',
  '../../shared/waitingQuestion.ts',
]

/** What is no text of the app's: a name, and what nobody is shown. */
const STAYS: Record<string, readonly string[]> = {
  // What start-up is handed for a read that failed without an error, and where the focus goes.
  'App.tsx': ['The profile list did not load', 'nav a[href]'],
  // The word to type, which the server checks for, and an example of an address.
  'components/AccountDeletion.tsx': ['delete', 'you@example.com'],
  // What an entry without a name is saved as, a key as it is printed on a keyboard, and a style.
  'components/CommandBar.tsx': ['Quick entry', 'esc'],
  'components/GuidedOrbit.tsx': ['Quick entry'],
  'components/KeyboardShortcutsModal.tsx': ['Ctrl', 'Shift', 'Enter', 'Esc'],
  'components/PeriodBar.tsx': ['-{}px 0px 0px 0px'],
  // The report of a crash, for whoever reads it on GitHub, and a style.
  'components/ErrorBoundary.tsx': [
    '[{}] Unhandled: {}',
    '[{}] Render error: {}',
    '{} lines',
    '… the {} above, {} more times',
    '… {} lines skipped',
    'Error: {}',
    'Version: {}',
    'Route: {}{}',
    'Viewport: {} x {}',
    'First error: {}',
    'First error stack:',
    'Log:',
    '0.625rem 1rem',
  ],
  // Where the screen counts as left, under the page's header.
  'features/calculatorsRedesign/MobileVerdictBar.tsx': ['-54px 0px 0px 0px'],
  // Which question it is, and what Bills' own list says until it moves.
  'features/billsRedesign/PaymentsToCheck.tsx': ['autopay|{}|{}'],
  // The name both runtimes answer for the entries without a category. The page has its own word.
  '../../shared/cashFlow.ts': ['Uncategorized'],
  // Which kind of line it is, as both runtimes send it, and the words that name nobody.
  '../../shared/joinedLines.ts': [
    'Sheet row',
    'Bank line',
    'bills weekly fee fees help online shop store with out own my new clanarina mjesecna mjesecno naknada pretplata',
  ],
  '../../shared/billMissedCopy.ts': ['Waiting for your next import'],
  // What a city is called.
  'features/carCosts/whatIfWords.ts': ['Zagreb', 'Split', 'Rijeka'],
  // The fields that take a key themselves, and what an option is known by.
  'features/categoryReview/CategoryReview.tsx': ['input, textarea, select'],
  'features/categoryReview/parts.tsx': ['given|{}'],
  // What a charge is filed under, by its key, and an error for the logs.
  'features/dashboardRedesign/SubscriptionsView.tsx': [
    'Bills',
    'Failed to load recurring items',
    'Subscriptions',
  ],
  // Where the header counts as stuck to the top.
  'features/dashboardRedesign/DashboardHeader.tsx': ['-{}px 0px 0px 0px'],
  // The parts of a row that answer a press themselves.
  'features/dashboardRedesign/SummaryCard.tsx': [
    '[data-info-tip], [data-summary-trace], [data-summary-parts]',
  ],
  // For the form of an account, which has not moved yet.
  'core/accountTypes.ts': ['Other account'],
  // Whose sign an entry without a category has.
  'features/transactionsRedesign/QueuedRows.tsx': ['Uncategorized'],
  // What the page tells the classes of a holding apart by.
  'features/portfolioRedesign/portfolioModel.ts': ['Equities', 'Bonds & gold', 'Crypto'],
  // For the sheet of an entry, which has not moved yet.
  'features/transactionsRedesign/transactionGrouping.ts': ['Forgiven loan'],
  // And where it counts as under the page's foot.
  'features/grossNet/AnswerParts.tsx': ['0px 0px -64px'],
  // Part of the id of what a person dismissed, which has to stay the same in every language.
  'core/achievements/advice.ts': ['a savings goal'],
  // A color, and a selector.
  'features/progress/growthShape.ts': ['color-mix(in oklab, var(--old), var(--new) {}%)'],
  'features/progress/ProgressSheet.tsx': ['input, select, textarea'],
  // Which of its two words the chart has for what is left.
  'components/charts/IncomeExpenseChart.tsx': ['Kept'],
  // What the banks are called.
  'components/guidance/regionWords.ts': ['Sparkasse', 'Erste'],
  'components/HouseholdManager.tsx': ['partner@example.com'],
  // The name beside the logo.
  'components/LoginScreen.tsx': ['Token Circles'],
  // The name an account is saved under, the kind of a drop that carries files, the name the first
  // profile is saved under, and a key.
  'components/onboarding/FirstImport.tsx': ['Imported account', 'Files'],
  'components/onboarding/OnboardingWizard.tsx': ['Personal Profile', 'Ctrl'],
  'components/onboarding/statementTargets.ts': ['Imported account'],
  'components/OrbitRail/OrbitRail.tsx': ['Token Circles'],
  'components/OrbitRail/RailDrawer.tsx': [':scope > main'],
  'components/OrbitSpinner.tsx': ['Token Circles'],
  'components/ResetPassword.tsx': ['Token Circles'],
  // Styles.
  'components/BillingPlans.tsx': ['8px 12px', '1px solid var(--border, rgba(255,255,255,0.16))'],
  // Thrown, for the console and the code that waits for a token: the form says why in its own words.
  'components/Turnstile.tsx': [
    'Turnstile did not load within {}ms',
    'Failed to load Turnstile',
    'Verification wait stopped',
    'Verification timed out',
  ],
  // A selector.
  'components/form/createForm.ts': [
    'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]):not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])',
  ],
  // How much of a sheet's questions is in sight while it grows.
  'components/lineForm/glide.ts': ['inset(0 0 {}px)'],
  // Thrown at whoever writes a form with a line outside of it.
  'components/lineForm/lines.ts': ['A line of a form stands in a <LineForm>'],
  // What an error that is caught says, in the browser's own words, and one never shown.
  'core/apiFetch.ts': ['The operation was aborted.', 'No answer in time.'],
  'core/loadFailure.ts': ['No answer within the time limit'],
  // An error that is caught, and never shown.
  'core/reauth.ts': ['Nothing changed.'],
  // Why a report failed, for the console: the page says that it did. And the app's name before a date.
  'core/storage/clientPdfReports.ts': [
    'Failed to load report data from the server',
    'Chart render timed out',
    'no 2d context',
    'svg raster failed',
    'Token Circles | {}',
  ],
  // What is wrong with the list itself, for whoever changes it: a test reads these.
  'core/pageAdds.ts': [
    'Add transaction',
    '{} lists {} adds; at most {} fit beside Add transaction',
    '{} lists the id "{}" twice',
    '{} reuses the test id "{}" of {}',
    '{} lists Add transaction, which the button adds itself',
    '{}: "{}" is not "Add" and a thing in sentence case',
  ],
  // What a client is set up with, and a token as code writes it.
  'features/ApiAccess.tsx': ['{}{}Authorization: Bearer {}', 'tc_pat_{}…'],
  // The two columns of a file of rules.
  'features/import/BankRulesEditor.tsx': ['category,keyword'],
  // A type as a sheet has it.
  'features/import/ExpectedColumns.tsx': ['expense / income / transfer'],
  // A row as it is pasted, the kind of a drop that carries files, and the names of three kinds of file.
  'features/import/ImportDataEntry.tsx': [
    '2024-01-15,Grocery Store,-45.99',
    'Files',
    'CSV',
    'XLSX',
    'XLS',
  ],
  // The name a sheet is saved under when neither the person nor the sheet gives one.
  'features/import/keepSheet.ts': ['Google Sheet'],
  'features/import/sheetSourceForm.ts': ['Google Sheet'],
  // The names two kinds of sheet are kept under, which Map columns knows them by.
  'features/import/importFlow.ts': ['Pasted', 'Bank Import'],
  // The names an import is kept under in the history, which it is shown by in the words of the page.
  'features/import/importSourceName.ts': [
    'File upload',
    'Bank statements',
    'Pasted CSV',
    'Google Sheet ({})',
    'Google Sheet',
    '{} statements',
  ],
  // The columns of the file it writes, which keep their English names.
  'features/loans/LoanSchedule.tsx': [
    'Month',
    'Date',
    'Payment',
    'Principal',
    'Interest',
    'Balance',
    'Rate',
    'Prepayment',
    'Note',
    'Paid',
    'Paid on',
    'Interim interest',
  ],
  // Errors that are caught, and never shown.
  'features/loans/loanHistoryApi.ts': ['The history answered in another shape'],
  // The same, and the name a loan is saved under when it has none.
  'features/loans/loanPaymentBinding.ts': ['The loan is of another profile.', 'Loan'],
  // Errors that are caught, and never shown.
  'features/loans/loanPaymentLater.ts': ['The loan is of another profile.'],
  // What a month paid another way says in that file, English as its columns are.
  'features/loans/loanReview.ts': ['Another way'],
  // A style.
  'features/retirementRedesign/RetirementRedesign.tsx': ['display: none'],
  // Thrown, and caught by the form, which says in its own words that nothing was saved.
  'features/budgetForm.ts': ['The budget has no id to turn rollover on by'],
  // The names of the two kinds of file.
  'features/settings/DataSection.tsx': ['CSV', 'JSON'],
  // The circle a new theme opens as.
  'features/settings/openTheme.ts': ['circle(0px at {}px {}px)', 'circle({}px at {}px {}px)'],
  // Thrown, and caught by the same function, which says why itself.
  'features/settings/settingsState.tsx': ['Export failed'],
  'features/settings/signInMethod.ts': ['Google'],
  // What the chart calls the money left over: a key of its texts.
  'features/Tags.tsx': ['Net'],
  // Where the focus goes once the rows are gone: selectors.
  'features/WaitingRows.tsx': [
    'section, [role="dialog"], [data-waiting-host]',
    'button, a, input, [tabindex]',
  ],
  // What MCP tells an API client of each type: English, as everything it answers.
  '../../shared/accountSchema.ts': [
    'a current account',
    'a savings account',
    'an investment account',
    'a credit card',
    'a home, a car or another thing you own, its balance what it is worth today',
  ],
  // The names of two categories, which they are found by.
  '../../shared/bankImport/rulesSpec.ts': ['Other'],
  // What a transfer is stored under when it has no description, and two categories, found by name.
  '../../shared/crossProfileTransfer.ts': [
    'Borrowed',
    'Cross-profile loan',
    'Cross-profile reimbursement',
    'Cross-profile transfer',
    'Reimbursements',
  ],
  // What benchmarks.json gives a figure in, by which it is found.
  '../../shared/guidance/cards.ts': [
    'percent of disposable income',
    'percent of market-rate renters',
    'percent of net income',
    'percent of people',
    'percent of renter households',
  ],
  '../../shared/importPlan.ts': ['Other'],
  // The description the row is stored with.
  '../../shared/peopleForgive.ts': ["Forgave the rest of {}'s loan", 'this person'],
  '../../shared/peopleLedger.ts': ['Borrowed', 'Loans', 'Loans (household)', 'Loans ({})'],
  // What the API says a plan was filled in from, and the names of parts no page shows.
  '../../shared/retirementSettings.ts': [
    'Equity',
    'Bonds',
    'Cash',
    'Pessimistic',
    'Expected',
    'Optimistic',
    'Asset {}',
    'Your savings and investment accounts',
    '{} months of transactions',
    'Income minus spending over {}',
    'Your average spending over {}',
    'Age {} on your retirement goal',
  ],
}

function files(path: string): string[] {
  if (!statSync(join(SRC, path)).isDirectory()) return [path]
  return readdirSync(join(SRC, path)).flatMap((name) => files(`${path}/${name}`))
}

const looseTexts = (file: string, source: string): string[] =>
  englishOf(file, source).strings.map(({ text }) => text)

describe('a part of the app whose texts have moved', () => {
  it.each(MOVED)('%s has no text of its own', (part) => {
    const read = files(part).filter((file) => readsEnglish(file) && !isEnglishMessages(file))
    expect(read).not.toEqual([])
    const loose = read.flatMap((file) =>
      looseTexts(file, readFileSync(join(SRC, file), 'utf8'))
        .filter((text) => !STAYS[file]?.includes(text))
        .map((text) => `${file}: ${text}`)
    )
    expect(loose).toEqual([])
  })

  it('names only what is still there as staying', () => {
    for (const [file, texts] of Object.entries(STAYS)) {
      expect(looseTexts(file, readFileSync(join(SRC, file), 'utf8'))).toEqual(
        expect.arrayContaining([...texts])
      )
    }
  })

  it.each([
    '<p>Choose where your data is stored.</p>',
    '<button title="Save your settings" />',
    "<button>{busy() ? 'Saving...' : COPY.save}</button>",
    '<p>Mails go to <strong>{email()}</strong></p>',
    '<button><IconCheck /> Save</button>',
    '<span>of</span>',
    '<p>{`${count()} tokens`}</p>',
    '<button onClick={() => toast("The link is on its way.")} />',
    '<button onclick={() => toast("The link is on its way.")} />',
  ])('would show with %s in it', (jsx) => {
    expect(looseTexts('Page.tsx', `export const Page = () => ${jsx}`)).toHaveLength(1)
  })
})
