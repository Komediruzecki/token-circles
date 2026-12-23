import type { Scenario } from '../types';
import { accounts } from './accounts';
import { anchors } from './anchors';
import { analytics } from './analytics';
import { backup } from './backup';
import { billAutopay } from './billAutopay';
import { billMatching } from './billMatching';
import { billMissed } from './billMissed';
import { billPayments } from './billPayments';
import { bills } from './bills';
import { budgets } from './budgets';
import { calculators } from './calculators';
import { carCosts } from './carCosts';
import { categories } from './categories';
import { checkedPeriod } from './checkedPeriod';
import { waitingQuestion } from './waitingQuestion';
import { counterparties } from './counterparties';
import { dashboard } from './dashboard';
import { filedBy } from './filedBy';
import { filing } from './filing';
import { goalScenarios } from './goals';
import { householdCreates } from './householdCreates';
import { householdReads } from './householdReads';
import { housing } from './housing';
import { importChoices } from './importChoices';
import { editedRowsScenarios } from './editedRows';
import { joinAdded } from './joinAdded';
import { imports } from './imports';
import { importReadings } from './importReadings';
import { importRuleTypes } from './importRuleTypes';
import { importSources } from './importSources';
import { loanHistory } from './loanHistory';
import { loanPayments } from './loanPayments';
import { netWorth } from './netWorth';
import { payeeWords } from './payeeWords';
import { loanCostScenarios, loanScenarios } from './loans';
import { people } from './people';
import { portfolio } from './portfolio';
import { profiles } from './profiles';
import { randomChecks } from './randomChecks';
import { randomStatements } from './randomStatements';
import { receipts } from './receipts';
import { recurring } from './recurring';
import { remembered } from './remembered';
import { teach } from './teach';
import { reports } from './reports';
import { retirement } from './retirement';
import { salary } from './salary';
import { session } from './session';
import { settings } from './settings';
import { sourceRecords } from './sourceRecords';
import { tags } from './tags';
import { transactionEssentials } from './transactionEssentials';
import { transactionPages } from './transactionPages';
import { transactions } from './transactions';
import { transferLinks } from './transferLinks';
import { transfers } from './transfers';

/** Every scenario, by the entity it writes. Both runners run all of them. */
export const SCENARIOS: Readonly<Record<string, readonly Scenario[]>> = {
  accounts,
  analytics,
  anchors,
  backup,
  bills,
  billPayments,
  billMatching,
  payeeWords,
  billAutopay,
  billMissed,
  budgets,
  calculators,
  carCosts,
  categories,
  checkedPeriod,
  waitingQuestion,
  randomChecks,
  counterparties,
  dashboard,
  filedBy,
  filing,
  goals: goalScenarios,
  householdCreates,
  householdReads,
  housing,
  importChoices,
  joinAdded,
  randomStatements,
  editedRows: editedRowsScenarios,
  imports,
  importReadings,
  importRuleTypes,
  importSources,
  loans: loanScenarios,
  loanCosts: loanCostScenarios,
  loanPayments,
  loanHistory,
  netWorth,
  people,
  remembered,
  teach,
  portfolio,
  profiles,
  receipts,
  recurring,
  reports,
  retirement,
  salary,
  session,
  settings,
  sourceRecords,
  tags,
  transactionEssentials,
  transactionPages,
  transactions,
  transferLinks,
  transfers,
};
