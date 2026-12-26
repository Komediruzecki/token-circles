import type { Env } from './index';
import { HttpError } from './http';
import * as db from './db';
import { planHasFeature } from './plans';
import {
  AUTOMATED_IMPORT_SCHEDULES,
  isImportSourceKind,
  isImportSourceSchedule,
  sourceJsonObject,
} from '../../shared/importSourceSchema';
import { IMPORT_CHOICE_FIELDS, storedImportChoices } from '../../shared/importChoices';
import { distinctProfileNames, sameProfileName } from '../../shared/profileSchema';
import {
  profileCurrencies,
  relabelAccounts,
  UNCHOSEN_CURRENCY,
} from '../../shared/accountCurrency';
import type { RelabelledAccount } from '../../shared/accountCurrency';
import { readCurrencyCode } from '../../shared/settingsSchema';
import { withPicksMoved } from '../../shared/carCosts/plan';
import { withSupportCategoriesMoved } from '../../shared/guidance/answers';
import { splitLocalProfileSettingKey } from '../../shared/profileSettings';
import {
  checkBankImportRulesSpec,
  defaultBankImportRulesSpec,
  plannerRulesJson,
  plannerRulesOf,
  storedPlannerRules,
} from '../../shared/bankImport/rulesSpec';
import { backfillSourceOf, minimalTombstone } from '../../shared/transactionSources';
import { transferPairKey, waitingPairKey } from '../../shared/transferLinks';
import { readReviewDetail, writeReviewDetail } from '../../shared/transferReviews';
import { JOIN_KIND, joinPairKey } from '../../shared/joinedLines';
import {
  CHECKED_PERIOD_KIND,
  checkedPeriodPairKey,
  namesOneRow,
  remapCheckedPeriodDetail,
} from '../../shared/checkedPeriod';
import { personNameKey, readLoanRole } from '../../shared/peopleLedger';
import { restoredUserStateValue } from '../../shared/accountState';
import { isUserStateKey } from '../../shared/accountStateKeys';
import { isProfileVisibility } from '../../shared/householdSchema';
import { defaultDriftCheck } from '../../shared/balanceAnchors';
import { legacyPaymentRows } from '../../shared/billPayments';
import { LOAN_PAYMENT_FINDERS, LOAN_PAYMENT_ROLES } from '../../shared/loanHistory/types';
import type { LoanPaymentFinder, LoanPaymentRole } from '../../shared/loanHistory/types';
import {
  RECEIPT_DOWNLOAD_TYPE,
  receiptExtension,
  receiptTypeOfBytes,
  safeReceiptName,
} from '../../shared/receiptFiles';

/**
 * A review item's detail with its ids moved to the restored ones: the accounts a card top-up could
 * have reached, and what the two rows of a link were under before it.
 */
function remapReviewDetail(
  raw: unknown,
  accountMap: Map<number, number>,
  categoryMap: Map<number, number>
): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const detail = readReviewDetail(raw);
  const moved = (map: Map<number, number>, id: number | null) =>
    id === null ? null : (map.get(id) ?? null);
  return writeReviewDetail({
    ...detail,
    destinations: detail.destinations.map((id) => moved(accountMap, id)),
    restore: detail.restore
      ? {
          ...detail.restore,
          account_id: moved(accountMap, detail.restore.account_id),
          transfer_account_id: moved(accountMap, detail.restore.transfer_account_id),
          category_id: moved(categoryMap, detail.restore.category_id),
        }
      : null,
    ...(detail.second
      ? {
          second: {
            ...detail.second,
            category_id: moved(categoryMap, detail.second.category_id),
          },
        }
      : {}),
    // A joined line that gave its row a category keeps both, by the new ids.
    ...(detail.fill
      ? {
          fill: {
            before: {
              ...detail.fill.before,
              category_id: moved(categoryMap, detail.fill.before.category_id),
            },
            given: {
              ...detail.fill.given,
              category_id: moved(categoryMap, detail.fill.given.category_id),
            },
          },
        }
      : {}),
  });
}
import { specFromRow, type BankImportRulesRow } from './bank-import-rules';
import { unlinkTransferHalvesOutside } from './profileData';
import { restoredFiled } from '../../shared/filedBy';
import { mappingNeedsCategory, mappingsBackupProblem } from '../../shared/filing/remembered';
import { writeOpeningAnchors } from './anchors';

export const BACKUP_VERSION = '3.0.0';

type Row = Record<string, unknown>;

export interface ReceiptFileBackup {
  receipt_id: number;
  content_type: string;
  data_base64: string;
}

export interface BackupData {
  version: string;
  export_date: string;
  storage_mode: 'serverless' | 'self-hosted';
  /**
   * The profiles, each with who it is shared with: `visibility` and `household_id` (migration
   * 0043). A backup made before them, or by local-first, has neither, and its profiles come back
   * private. A restore never makes a household: a shared profile goes back to its household only
   * while that household exists and the person restoring is in it.
   */
  profiles: Row[];
  categories: Row[];
  people: Row[];
  transactions: Row[];
  accounts: Row[];
  budgets: Row[];
  budgetsZeroBased: Row[];
  goals: Row[];
  retirementGoals: Row[];
  emergencyFundConfig: Row[];
  loans: Row[];
  loanRatePeriods: Row[];
  loanPrepayments: Row[];
  /** A loan's insurance policies and one-off fees (migration 0067). */
  loanInsurances: Row[];
  loanFees: Row[];
  portfolioHoldings: Row[];
  bills: Row[];
  recurring: Row[];
  housings: Row[];
  tags: Row[];
  tagRules: Row[];
  transactionTags: Row[];
  /**
   * Source records (migration 0045), deleted ones included, each naming its transaction by the
   * backup's id. A backup made before sources has none: its restore gives each imported row one,
   * as the migration did.
   */
  transactionSources: Row[];
  /**
   * Transfers to check and decisions on pairs of rows (migration 0046), each naming its rows and
   * their sources by the backup's ids. A backup made before them has none.
   */
  transferReviews: Row[];
  /**
   * Balance anchors (migration 0048), each naming its account by the backup's id. A backup made
   * before them has none: its restore gives each account the opening anchor 0048 gave it, so no
   * balance changes when it is next worked out (anchors.ts writeOpeningAnchors).
   */
  accountAnchors: Row[];
  /**
   * Each bill's payments (migration 0054), each naming its bill and the transaction that paid it
   * (none when paid outside the app) by the backup's ids. A backup made before them has none: its
   * restore gives each paid bill the rows 0054 gave it (shared/billPayments.ts legacyPaymentRows).
   */
  billPayments: Row[];
  /**
   * The charges a person said are not a bill's ("Not this one", "Keep both"), each naming its bill
   * and its transaction by the backup's ids, so a restore asks none of those again. A backup made
   * before them has none.
   */
  billMatchDecisions: Row[];
  /**
   * The transactions linked to each loan's history (migration 0070), each naming its loan and the
   * transaction that paid it (none when paid another way) by the backup's ids, with its due date,
   * role, amount and run. A backup made before them has none.
   */
  loanPayments: Row[];
  /** The transactions a person said are not a loan's ("Not this loan"). Older backups have none. */
  loanMatchDecisions: Row[];
  categoryMappings: Row[];
  receipts: Row[];
  receiptFiles: ReceiptFileBackup[];
  balanceHistoryRows: Row[];
  importLogs: Row[];
  /**
   * Saved import sources, with config, mapping and category types as objects, as
   * GET /api/import-sources answers them. Older backups have none.
   */
  importSources: Row[];
  /** Account-synced bank-import rules per profile (migration 0041). Older backups have none. */
  bankImportRules: Row[];
  /**
   * The choices each sheet tab's import made (migration 0049), each choice an object, as
   * GET /api/import-choices answers them. Older backups have none.
   */
  importChoices: Row[];
  customReports: Row[];
  settingsRows: Row[];
  settings: Record<string, unknown>;
  /**
   * The account's own state (migration 0034, `user_state`): the setup wizard's record, the tours
   * finished and the Getting started card, each value as stored. A restore merges each over what
   * the account holds and takes nothing back (shared/accountState.ts restoredUserStateValue).
   * Older backups have none, and neither do local-first's: it keeps this state in the browser.
   */
  userState?: Row[];
  /**
   * Receipts whose stored file could not be read, and which were therefore left out of this
   * backup entirely — metadata row included, so the file stays internally consistent and
   * restorable. Absent (not empty) when nothing was skipped, so an older backup is unchanged.
   */
  skippedReceipts?: SkippedReceipt[];
}

export interface SkippedReceipt {
  receipt_id: number;
  original_name: string;
  reason: 'storage_unavailable' | 'file_missing';
}

interface NormalizedBackup extends Omit<BackupData, 'receiptFiles'> {
  receiptFiles: ReceiptFileBackup[];
  /** The file carries source records (made after migration 0045), even if none. */
  carriesSources: boolean;
  /** The file carries balance anchors (made after migration 0048), even if none. */
  carriesAnchors: boolean;
  /** The file carries bill payments (made after migration 0054), even if none. */
  carriesPayments: boolean;
  /** Each profile's name as the file has it, before `withDistinctNames`. */
  namesInFile: string[];
  /** The accounts the file has in another currency than their profile's. */
  accountsRelabelled: RelabelledAccount[];
  userState: Row[];
}

const PROFILE_SCOPED_KEYS = [
  'categories',
  'people',
  'transactions',
  'transactionSources',
  'transferReviews',
  'accountAnchors',
  'billPayments',
  'billMatchDecisions',
  'loanPayments',
  'loanMatchDecisions',
  'accounts',
  'budgets',
  'budgetsZeroBased',
  'goals',
  'retirementGoals',
  'emergencyFundConfig',
  'loans',
  'portfolioHoldings',
  'bills',
  'recurring',
  'housings',
  'tags',
  'tagRules',
  'categoryMappings',
  'receipts',
  'importLogs',
  'importSources',
  'bankImportRules',
  'importChoices',
  'settingsRows',
] as const;

const PROFILE_TABLES = [
  'receipts',
  'category_mappings',
  'import_logs',
  'import_sources',
  'bank_import_rules',
  'import_choices',
  'recurring_transactions',
  'loan_payments',
  'loan_match_decisions',
  'bill_payments',
  'bill_match_decisions',
  'bills',
  'housings',
  'budgets_zero_based',
  'budgets',
  'savings_goals',
  'retirement_goals',
  'emergency_fund_config',
  'portfolio_holdings',
  'transfer_reviews',
  'transaction_sources',
  'transactions',
  'people',
  'tag_rules',
  'tags',
  'loans',
  'categories',
  'account_anchors',
  'accounts',
  'settings',
] as const;

function rows(value: unknown, field: string): Row[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some((item) => !item || typeof item !== 'object')) {
    throw new HttpError(422, `Backup field "${field}" must be an array of objects`);
  }
  return value as Row[];
}

function numericId(value: unknown, field: string): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new HttpError(422, `Backup field "${field}" must be a positive integer`);
  }
  return parsed;
}

function uniqueIds(source: Row[], field: string): Set<number> {
  const result = new Set<number>();
  for (let index = 0; index < source.length; index++) {
    const id = numericId(source[index]!.id, `${field}[${index}].id`);
    if (result.has(id)) throw new HttpError(422, `Duplicate id ${id} in "${field}"`);
    result.add(id);
  }
  return result;
}

/** An object for a TEXT column that holds JSON, or NULL. */
function jsonColumn(value: Record<string, unknown> | null): string | null {
  return value === null ? null : JSON.stringify(value);
}

function settingValue(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

/**
 * A retirement plan, a badge record and the guidance answers belong to one profile
 * (shared/profileSettings.ts). This Worker keeps each as a row of its profile under the plain key;
 * a file from local-first names the profile in the key instead (`retirement_settings:<id>`). Such
 * a row is restored as a row of the profile its key names, under the plain key, and stands in for
 * a row the file has for that profile under the plain key: it is the one local-first kept current.
 * One naming a profile the file does not carry is left out.
 */
function profileSettingsInWorkerForm(source: Row[], profileIds: Set<number>): Row[] {
  const named = new Map<string, Row>();
  for (const row of source) {
    const local = splitLocalProfileSettingKey(String(row.key ?? ''));
    if (!local || !profileIds.has(local.profileId)) continue;
    named.set(`${local.profileId}:${local.key}`, {
      ...row,
      key: local.key,
      profile_id: local.profileId,
    });
  }
  const plain = source.filter(
    (row) =>
      splitLocalProfileSettingKey(String(row.key ?? '')) === null &&
      !named.has(`${Number(row.profile_id)}:${String(row.key)}`)
  );
  return [...plain, ...named.values()];
}

/**
 * The profiles with names no two of which differ only in case: this Worker took such names before
 * the rule, and a backup must restore. The later of two comes back as "Name (2)".
 */
function withDistinctNames(profiles: Row[]): Row[] {
  const names = profiles.map((profile) => String(profile.name ?? ''));
  const distinct = distinctProfileNames(names);
  return profiles.map((profile, index) =>
    distinct[index] === names[index] ? profile : { ...profile, name: distinct[index] }
  );
}

/**
 * The account's profile that each profile in the file takes the place of, by name: one of exactly
 * that name before one that differs only in case, and each of the account's at most once. `names`
 * are the file's own, `given` the ones they come back under.
 */
function replacedProfiles<T extends { name: string }>(
  names: readonly string[],
  given: readonly string[],
  old: readonly T[]
): (T | undefined)[] {
  const free = new Set(old);
  const found: (T | undefined)[] = names.map(() => undefined);
  const exactly = (a: string, b: string) => a.trim() === b.trim();
  for (const same of [exactly, sameProfileName]) {
    for (const wanted of [names, given]) {
      wanted.forEach((name, index) => {
        const match = found[index]
          ? undefined
          : [...free].find((profile) => same(name, profile.name));
        if (!match) return;
        found[index] = match;
        free.delete(match);
      });
    }
  }
  return found;
}

function normalizeBackup(input: unknown): NormalizedBackup {
  if (!input || typeof input !== 'object') throw new HttpError(400, 'Invalid backup payload');
  const data = input as Record<string, unknown>;
  const profilesInFile = rows(data.profiles, 'profiles');
  const profiles = withDistinctNames(profilesInFile);
  if (profiles.length === 0) throw new HttpError(422, 'A backup must contain at least one profile');

  const loans = rows(data.loans, 'loans');
  let loanRatePeriods = rows(data.loanRatePeriods, 'loanRatePeriods');
  let loanPrepayments = rows(data.loanPrepayments, 'loanPrepayments');
  if (loanRatePeriods.length === 0) {
    loanRatePeriods = loans.flatMap((loan) =>
      rows(loan.rate_periods, 'loans[].rate_periods').map((period) => ({
        ...period,
        loan_id: loan.id,
      }))
    );
  }
  if (loanPrepayments.length === 0) {
    loanPrepayments = loans.flatMap((loan) =>
      rows(loan.prepayments, 'loans[].prepayments').map((prepayment) => ({
        ...prepayment,
        loan_id: loan.id,
      }))
    );
  }
  // A local-first file carries a loan's policies and fees on the loan, as it carries the rest.
  let loanInsurances = rows(data.loanInsurances, 'loanInsurances');
  let loanFees = rows(data.loanFees, 'loanFees');
  if (loanInsurances.length === 0) {
    loanInsurances = loans.flatMap((loan) =>
      rows(loan.insurances, 'loans[].insurances').map((policy) => ({ ...policy, loan_id: loan.id }))
    );
  }
  if (loanFees.length === 0) {
    loanFees = loans.flatMap((loan) =>
      rows(loan.fees, 'loans[].fees').map((fee) => ({ ...fee, loan_id: loan.id }))
    );
  }

  const transactions = rows(data.transactions, 'transactions');
  let transactionTags = rows(data.transactionTags, 'transactionTags');
  if (transactionTags.length === 0) {
    transactionTags = transactions.flatMap((transaction) => {
      const tagIds = Array.isArray(transaction.tag_ids) ? transaction.tag_ids : [];
      return tagIds.map((tagId) => ({
        transaction_id: transaction.id,
        tag_id: tagId,
      }));
    });
  }

  let settingsRows = rows(data.settingsRows, 'settingsRows');
  const settings =
    data.settings && typeof data.settings === 'object' && !Array.isArray(data.settings)
      ? (data.settings as Record<string, unknown>)
      : {};
  if (settingsRows.length === 0 && Object.keys(settings).length > 0) {
    const firstProfileId = numericId(profiles[0]!.id, 'profiles[0].id');
    settingsRows = Object.entries(settings).map(([key, value]) => ({
      key,
      value: settingValue(value),
      profile_id: firstProfileId,
    }));
  }
  settingsRows = profileSettingsInWorkerForm(
    settingsRows,
    new Set(profiles.map((profile) => Number(profile.id)))
  );

  // Each profile counts in a currency of its own here, the one it chose. A browser's file has one for
  // all its profiles, and each gets it: without, the second one counted in euros. A profile that never
  // chose stays so, and its accounts say what they said: the first one chosen becomes all of theirs.
  const currencyOf = profileCurrencies({ ...data, profiles, settingsRows });
  settingsRows = [
    ...settingsRows.filter((row) => row.key !== 'currency'),
    ...profiles.flatMap((profile) => {
      const value = currencyOf(profile.id);
      return value === null ? [] : [{ key: 'currency', value, profile_id: profile.id }];
    }),
  ];
  const profileNames = new Map(
    profiles.map((profile) => [Number(profile.id), String(profile.name ?? '')])
  );
  const { accounts, relabelled: accountsRelabelled } = relabelAccounts(
    rows(data.accounts, 'accounts'),
    (account) =>
      currencyOf(account.profile_id) ?? readCurrencyCode(account.currency) ?? UNCHOSEN_CURRENCY,
    (id) => profileNames.get(id) ?? ''
  );

  const receiptFilesRaw = data.receiptFiles;
  const receiptFiles =
    receiptFilesRaw === undefined || receiptFilesRaw === null
      ? []
      : rows(receiptFilesRaw, 'receiptFiles').map((file, index) => {
          if (typeof file.data_base64 !== 'string') {
            throw new HttpError(422, `receiptFiles[${index}].data_base64 must be a string`);
          }
          return {
            receipt_id: numericId(file.receipt_id, `receiptFiles[${index}].receipt_id`),
            content_type:
              typeof file.content_type === 'string'
                ? file.content_type
                : 'application/octet-stream',
            data_base64: file.data_base64,
          };
        });

  return {
    version: typeof data.version === 'string' ? data.version : '2.0.0',
    export_date: typeof data.export_date === 'string' ? data.export_date : new Date().toISOString(),
    storage_mode: data.storage_mode === 'serverless' ? 'serverless' : 'self-hosted',
    profiles,
    namesInFile: profilesInFile.map((profile) => String(profile.name ?? '')),
    categories: rows(data.categories, 'categories'),
    people: rows(data.people, 'people'),
    transactions,
    accounts,
    accountsRelabelled,
    budgets: rows(data.budgets, 'budgets'),
    budgetsZeroBased: rows(data.budgetsZeroBased, 'budgetsZeroBased'),
    goals: rows(data.goals, 'goals'),
    retirementGoals: rows(data.retirementGoals, 'retirementGoals'),
    emergencyFundConfig: rows(data.emergencyFundConfig, 'emergencyFundConfig'),
    loans,
    loanRatePeriods,
    loanPrepayments,
    loanInsurances,
    loanFees,
    portfolioHoldings: rows(data.portfolioHoldings, 'portfolioHoldings'),
    bills: rows(data.bills, 'bills'),
    recurring: rows(data.recurring, 'recurring'),
    housings: rows(data.housings, 'housings'),
    tags: rows(data.tags, 'tags'),
    tagRules: rows(data.tagRules, 'tagRules'),
    transactionTags,
    transactionSources: rows(data.transactionSources, 'transactionSources'),
    carriesSources: Array.isArray(data.transactionSources),
    transferReviews: rows(data.transferReviews, 'transferReviews'),
    accountAnchors: rows(data.accountAnchors, 'accountAnchors'),
    carriesAnchors: Array.isArray(data.accountAnchors),
    billPayments: rows(data.billPayments, 'billPayments'),
    carriesPayments: Array.isArray(data.billPayments),
    billMatchDecisions: rows(data.billMatchDecisions, 'billMatchDecisions'),
    loanPayments: rows(data.loanPayments, 'loanPayments'),
    loanMatchDecisions: rows(data.loanMatchDecisions, 'loanMatchDecisions'),
    categoryMappings: rows(data.categoryMappings, 'categoryMappings'),
    receipts: rows(data.receipts, 'receipts'),
    receiptFiles,
    balanceHistoryRows: rows(
      data.balanceHistoryRows ?? (Array.isArray(data.balanceHistory) ? data.balanceHistory : []),
      'balanceHistoryRows'
    ),
    importLogs: rows(data.importLogs, 'importLogs'),
    importSources: rows(data.importSources, 'importSources'),
    bankImportRules: rows(data.bankImportRules, 'bankImportRules'),
    importChoices: rows(data.importChoices, 'importChoices'),
    customReports: rows(data.customReports, 'customReports'),
    settingsRows,
    settings,
    userState: rows(data.userState, 'userState'),
  };
}

function requireReference(
  row: Row,
  field: string,
  targetIds: Set<number>,
  context: string,
  nullable = true
): void {
  const value = row[field];
  if ((value === null || value === undefined || value === '') && nullable) return;
  const id = numericId(value, `${context}.${field}`);
  if (!targetIds.has(id)) {
    throw new HttpError(422, `${context}.${field} references missing id ${id}`);
  }
}

function validateBackup(data: NormalizedBackup): Map<number, Uint8Array> {
  const profileIds = uniqueIds(data.profiles, 'profiles');
  // Names that differ only in case are numbered by now (withDistinctNames).
  for (let index = 0; index < data.profiles.length; index++) {
    const name = String(data.profiles[index]!.name ?? '').trim();
    if (!name) throw new HttpError(422, `profiles[${index}].name is required`);
  }

  for (const key of PROFILE_SCOPED_KEYS) {
    for (let index = 0; index < data[key].length; index++) {
      requireReference(data[key][index]!, 'profile_id', profileIds, `${key}[${index}]`, false);
    }
  }

  const categoryIds = uniqueIds(data.categories, 'categories');
  const personIds = uniqueIds(data.people, 'people');
  const accountIds = uniqueIds(data.accounts, 'accounts');
  const loanIds = uniqueIds(data.loans, 'loans');
  const transactionIds = uniqueIds(data.transactions, 'transactions');
  const billIds = uniqueIds(data.bills, 'bills');
  const tagIds = uniqueIds(data.tags, 'tags');
  const receiptIds = uniqueIds(data.receipts, 'receipts');

  const personNames = new Set<string>();
  const personProfileById = new Map<number, number>();
  data.people.forEach((row, index) => {
    const name = String(row.name ?? '').trim();
    if (!name) throw new HttpError(422, `people[${index}].name is required`);
    const pid = Number(row.profile_id);
    personProfileById.set(Number(row.id), pid);
    const key = JSON.stringify([pid, personNameKey(name)]);
    if (personNames.has(key)) {
      throw new HttpError(422, `Duplicate person "${name}" in profile ${row.profile_id}`);
    }
    personNames.add(key);
  });

  data.categories.forEach((row, index) =>
    requireReference(row, 'parent_id', categoryIds, `categories[${index}]`)
  );
  data.transactions.forEach((row, index) => {
    requireReference(row, 'category_id', categoryIds, `transactions[${index}]`);
    requireReference(row, 'account_id', accountIds, `transactions[${index}]`);
    requireReference(row, 'transfer_account_id', accountIds, `transactions[${index}]`);
    requireReference(row, 'receipt_id', receiptIds, `transactions[${index}]`);
    requireReference(row, 'person_id', personIds, `transactions[${index}]`);
    if (row.person_id !== null && row.person_id !== undefined && row.person_id !== '') {
      const personId = numericId(row.person_id, `transactions[${index}].person_id`);
      if (personProfileById.get(personId) !== Number(row.profile_id)) {
        throw new HttpError(
          422,
          `transactions[${index}].person_id references person ${personId} in another profile`
        );
      }
    }
    // A forgive row names the person whose loan it closes, who must be in the row's own profile.
    requireReference(row, 'forgives_person_id', personIds, `transactions[${index}]`);
    if (
      row.forgives_person_id !== null &&
      row.forgives_person_id !== undefined &&
      row.forgives_person_id !== ''
    ) {
      const personId = numericId(
        row.forgives_person_id,
        `transactions[${index}].forgives_person_id`
      );
      if (personProfileById.get(personId) !== Number(row.profile_id)) {
        throw new HttpError(
          422,
          `transactions[${index}].forgives_person_id references person ${personId} in another profile`
        );
      }
    }
    const parsedLoanRole = readLoanRole(row.loan_role);
    if ('error' in parsedLoanRole) {
      throw new HttpError(422, `transactions[${index}].loan_role: ${parsedLoanRole.error}`);
    }
  });
  data.budgets.forEach((row, index) =>
    requireReference(row, 'category_id', categoryIds, `budgets[${index}]`, false)
  );
  data.budgetsZeroBased.forEach((row, index) =>
    requireReference(row, 'category_id', categoryIds, `budgetsZeroBased[${index}]`, false)
  );
  data.goals.forEach((row, index) =>
    requireReference(row, 'category_id', categoryIds, `goals[${index}]`)
  );
  data.loanRatePeriods.forEach((row, index) =>
    requireReference(row, 'loan_id', loanIds, `loanRatePeriods[${index}]`, false)
  );
  data.loanPrepayments.forEach((row, index) =>
    requireReference(row, 'loan_id', loanIds, `loanPrepayments[${index}]`, false)
  );
  data.loanInsurances.forEach((row, index) =>
    requireReference(row, 'loan_id', loanIds, `loanInsurances[${index}]`, false)
  );
  data.loanFees.forEach((row, index) =>
    requireReference(row, 'loan_id', loanIds, `loanFees[${index}]`, false)
  );
  for (const [key, source] of [
    ['bills', data.bills],
    ['recurring', data.recurring],
  ] as const) {
    source.forEach((row, index) => {
      requireReference(row, 'category_id', categoryIds, `${key}[${index}]`);
      requireReference(row, 'account_id', accountIds, `${key}[${index}]`);
      requireReference(row, 'transfer_account_id', accountIds, `${key}[${index}]`);
    });
  }
  // A loan payment names a loan the file carries, of the bill's own profile (migration 0057).
  const loanProfileById = new Map(
    data.loans.map((row) => [Number(row.id), Number(row.profile_id)])
  );
  // A loan has one payment bill (migration 0057's unique index): a file naming one loan on two
  // bills is refused whole, before anything is replaced.
  const billOfLoan = new Map<number, number>();
  data.bills.forEach((row, index) => {
    requireReference(row, 'loan_id', loanIds, `bills[${index}]`);
    if (row.loan_id === null || row.loan_id === undefined || row.loan_id === '') return;
    const loanId = numericId(row.loan_id, `bills[${index}].loan_id`);
    const earlier = billOfLoan.get(loanId);
    if (earlier !== undefined) {
      throw new HttpError(
        422,
        `bills[${index}].loan_id names loan ${loanId}, which bills[${earlier}] names already`
      );
    }
    billOfLoan.set(loanId, index);
    // Present, by the check above: the loan's profile is the bill's own, or the file is refused.
    if (loanProfileById.get(loanId) !== Number(row.profile_id)) {
      throw new HttpError(
        422,
        `bills[${index}].loan_id references loan ${loanId} in another profile`
      );
    }
  });
  // What the table would refuse partway through the restore is refused here, naming the entry.
  const mappingProblem = mappingsBackupProblem(data.categoryMappings);
  if (mappingProblem) throw new HttpError(422, mappingProblem);
  // Ask me for a payee has no category; every other entry names one (migration 0073).
  data.categoryMappings.forEach((row, index) =>
    requireReference(
      row,
      'category_id',
      categoryIds,
      `categoryMappings[${index}]`,
      !mappingNeedsCategory(row)
    )
  );
  data.balanceHistoryRows.forEach((row, index) =>
    requireReference(row, 'account_id', accountIds, `balanceHistoryRows[${index}]`, false)
  );
  data.transactionTags.forEach((row, index) => {
    requireReference(row, 'transaction_id', transactionIds, `transactionTags[${index}]`, false);
    requireReference(row, 'tag_id', tagIds, `transactionTags[${index}]`, false);
  });
  // A deleted transaction's sources name none.
  data.transactionSources.forEach((row, index) =>
    requireReference(row, 'transaction_id', transactionIds, `transactionSources[${index}]`)
  );
  // A decision keeps its pair after a row of it was deleted: its transaction ids may be empty. An
  // account it proposed may be deleted since (it comes back empty), and a source it names that the
  // file lacks drops the item at restore.
  data.transferReviews.forEach((row, index) => {
    const context = `transferReviews[${index}]`;
    requireReference(row, 'first_transaction_id', transactionIds, context);
    requireReference(row, 'second_transaction_id', transactionIds, context);
  });
  data.tagRules.forEach((row, index) =>
    requireReference(row, 'tag_id', tagIds, `tagRules[${index}]`, false)
  );
  data.accountAnchors.forEach((row, index) =>
    requireReference(row, 'account_id', accountIds, `accountAnchors[${index}]`, false)
  );
  // A payment names its bill, and the transaction that paid it unless it was paid outside the app.
  data.billPayments.forEach((row, index) => {
    requireReference(row, 'bill_id', billIds, `billPayments[${index}]`, false);
    requireReference(row, 'transaction_id', transactionIds, `billPayments[${index}]`);
  });
  // A decision names its bill and its transaction, both required, once for each pair.
  const decided = new Set<string>();
  data.billMatchDecisions.forEach((row, index) => {
    requireReference(row, 'bill_id', billIds, `billMatchDecisions[${index}]`, false);
    requireReference(row, 'transaction_id', transactionIds, `billMatchDecisions[${index}]`, false);
    const pair = JSON.stringify([Number(row.bill_id), Number(row.transaction_id)]);
    if (decided.has(pair)) {
      throw new HttpError(
        422,
        `billMatchDecisions[${index}] names bill ${row.bill_id} and transaction ${row.transaction_id} twice`
      );
    }
    decided.add(pair);
  });
  data.receipts.forEach((row, index) =>
    requireReference(row, 'transaction_id', transactionIds, `receipts[${index}]`)
  );
  // A loan payment names its loan, and the transaction that paid it unless it was paid another
  // way; a "Not this loan" names both (migration 0070).
  data.loanPayments.forEach((row, index) => {
    requireReference(row, 'loan_id', loanIds, `loanPayments[${index}]`, false);
    requireReference(row, 'transaction_id', transactionIds, `loanPayments[${index}]`);
    if (!LOAN_PAYMENT_ROLES.includes(row.role as LoanPaymentRole)) {
      throw new HttpError(
        422,
        `loanPayments[${index}].role must be one of ${LOAN_PAYMENT_ROLES.join(', ')}`
      );
    }
    if (!LOAN_PAYMENT_FINDERS.includes(row.found_by as LoanPaymentFinder)) {
      throw new HttpError(422, `loanPayments[${index}].found_by must be matcher or person`);
    }
  });
  data.loanMatchDecisions.forEach((row, index) => {
    requireReference(row, 'loan_id', loanIds, `loanMatchDecisions[${index}]`, false);
    requireReference(row, 'transaction_id', transactionIds, `loanMatchDecisions[${index}]`, false);
  });
  // The keys D1 holds unique, checked here so a file that repeats one is a 422 naming it rather
  // than a constraint failure halfway through the staged restore. Same comparison as the
  // constraint: exact, case-sensitive names.
  const tagNames = new Set<string>();
  for (const row of data.tags) {
    const key = JSON.stringify([Number(row.profile_id), String(row.name ?? '')]);
    if (tagNames.has(key)) {
      throw new HttpError(422, `Duplicate tag name "${row.name}" in profile ${row.profile_id}`);
    }
    tagNames.add(key);
  }
  const receiptTransactions = new Set<number>();
  for (const row of data.receipts) {
    if (row.transaction_id === null || row.transaction_id === undefined) continue;
    const transactionId = Number(row.transaction_id);
    if (receiptTransactions.has(transactionId)) {
      throw new HttpError(422, `Duplicate receipt for transaction ${transactionId}`);
    }
    receiptTransactions.add(transactionId);
  }
  // One payment per bill and date, and one per transaction (migration 0054's unique keys).
  const paidDates = new Set<string>();
  const paidBy = new Set<number>();
  data.billPayments.forEach((row, index) => {
    const key = JSON.stringify([Number(row.bill_id), String(row.occurrence ?? '')]);
    if (paidDates.has(key)) {
      throw new HttpError(422, `billPayments[${index}] pays a date of bill ${row.bill_id} twice`);
    }
    paidDates.add(key);
    if (row.transaction_id === null || row.transaction_id === undefined) return;
    const transactionId = Number(row.transaction_id);
    if (paidBy.has(transactionId)) {
      throw new HttpError(422, `billPayments[${index}] names transaction ${transactionId} twice`);
    }
    paidBy.add(transactionId);
  });
  // A transaction pays one loan, once per date and role, and never a loan and a bill; a loan is
  // paid another way once per date and role (migration 0070's indexes and triggers); a "Not this
  // loan" is once per pair.
  const loanOf = new Map<number, number>();
  const loanKeys = new Set<string>();
  const outsideKeys = new Set<string>();
  data.loanPayments.forEach((row, index) => {
    if (row.transaction_id === null || row.transaction_id === undefined) {
      // One "paid another way" per loan, date and role (idx_loan_payments_outside).
      const key = JSON.stringify([
        Number(row.loan_id),
        String(row.due_date ?? ''),
        String(row.role ?? ''),
      ]);
      if (outsideKeys.has(key)) {
        throw new HttpError(
          422,
          `loanPayments[${index}] marks ${row.due_date} of loan ${row.loan_id} as paid another way twice`
        );
      }
      outsideKeys.add(key);
      return;
    }
    const transactionId = Number(row.transaction_id);
    if (paidBy.has(transactionId)) {
      throw new HttpError(
        422,
        `loanPayments[${index}] names transaction ${transactionId}, which pays a bill`
      );
    }
    const owner = loanOf.get(transactionId);
    if (owner !== undefined && owner !== Number(row.loan_id)) {
      throw new HttpError(
        422,
        `loanPayments[${index}] names transaction ${transactionId} for two loans`
      );
    }
    loanOf.set(transactionId, Number(row.loan_id));
    const key = JSON.stringify([transactionId, String(row.due_date ?? ''), String(row.role ?? '')]);
    if (loanKeys.has(key)) {
      throw new HttpError(422, `loanPayments[${index}] names transaction ${transactionId} twice`);
    }
    loanKeys.add(key);
  });
  const loanDecided = new Set<string>();
  data.loanMatchDecisions.forEach((row, index) => {
    const pair = JSON.stringify([Number(row.loan_id), Number(row.transaction_id)]);
    if (loanDecided.has(pair)) {
      throw new HttpError(
        422,
        `loanMatchDecisions[${index}] names loan ${row.loan_id} and transaction ${row.transaction_id} twice`
      );
    }
    loanDecided.add(pair);
  });
  // One source per external id within a connection (idx_transaction_sources_external).
  const externalIds = new Set<string>();
  for (const row of data.transactionSources) {
    const externalId = row.external_id;
    if (externalId === null || externalId === undefined || externalId === '') continue;
    const key = JSON.stringify([
      Number(row.profile_id),
      String(row.kind ?? ''),
      String(row.source_ref ?? ''),
      String(externalId),
    ]);
    if (externalIds.has(key)) {
      throw new HttpError(
        422,
        `Duplicate external id "${String(externalId)}" in profile ${row.profile_id}`
      );
    }
    externalIds.add(key);
  }
  const taggings = new Set<string>();
  for (const row of data.transactionTags) {
    const key = `${Number(row.transaction_id)}:${Number(row.tag_id)}`;
    if (taggings.has(key)) {
      throw new HttpError(
        422,
        `Duplicate tag ${Number(row.tag_id)} on transaction ${Number(row.transaction_id)}`
      );
    }
    taggings.add(key);
  }

  const fileByReceipt = new Map<number, Uint8Array>();
  for (let index = 0; index < data.receiptFiles.length; index++) {
    const file = data.receiptFiles[index]!;
    if (!receiptIds.has(file.receipt_id)) {
      throw new HttpError(
        422,
        `receiptFiles[${index}].receipt_id references missing id ${file.receipt_id}`
      );
    }
    let binary: string;
    try {
      binary = atob(file.data_base64);
    } catch {
      throw new HttpError(422, `receiptFiles[${index}] contains invalid base64 data`);
    }
    const bytes = new Uint8Array(binary.length);
    for (let offset = 0; offset < binary.length; offset++) {
      bytes[offset] = binary.charCodeAt(offset);
    }
    fileByReceipt.set(file.receipt_id, bytes);
  }
  if (data.receipts.length > 0 && data.receipts.some((row) => !fileByReceipt.has(Number(row.id)))) {
    throw new HttpError(422, 'Every receipt metadata row must include its file bytes');
  }
  return fileByReceipt;
}

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

export async function exportBackup(env: Env, userId: number, pids: number[]): Promise<BackupData> {
  const inClause = db.inList(pids);
  const scoped = (table: string, order = '') =>
    db.all<Row>(
      env.DB,
      `SELECT * FROM ${table} WHERE profile_id ${inClause.sql} ${order}`,
      inClause.param
    );
  const child = (table: string, parentTable: string, foreignKey: string) =>
    db.all<Row>(
      env.DB,
      `SELECT child.* FROM ${table} child
       JOIN ${parentTable} parent ON parent.id = child.${foreignKey}
       WHERE parent.profile_id ${inClause.sql}`,
      inClause.param
    );

  const [
    profiles,
    categories,
    people,
    transactions,
    accounts,
    budgets,
    budgetsZeroBased,
    goals,
    retirementGoals,
    emergencyFundConfig,
    loans,
    loanRatePeriods,
    loanPrepayments,
    loanInsurances,
    loanFees,
    portfolioHoldings,
    bills,
    recurring,
    housings,
    tags,
    tagRules,
    transactionTags,
    transactionSources,
    transferReviews,
    accountAnchors,
    billPayments,
    billMatchDecisions,
    loanPayments,
    loanMatchDecisions,
    categoryMappings,
    receipts,
    balanceHistoryRows,
    importLogs,
    importSourceRows,
    bankImportRuleRows,
    importChoiceRows,
    customReports,
    settingsRows,
    userState,
  ] = await Promise.all([
    db.all<Row>(
      env.DB,
      `SELECT id, name, user_id, created_at, visibility, household_id FROM profiles
       WHERE user_id = ? AND id ${inClause.sql} ORDER BY id`,
      userId,
      inClause.param
    ),
    scoped('categories'),
    scoped('people', 'ORDER BY id'),
    scoped('transactions', 'ORDER BY date DESC'),
    scoped('accounts'),
    scoped('budgets'),
    scoped('budgets_zero_based'),
    scoped('savings_goals'),
    scoped('retirement_goals'),
    scoped('emergency_fund_config'),
    scoped('loans'),
    child('loan_rate_periods', 'loans', 'loan_id'),
    child('loan_prepayments', 'loans', 'loan_id'),
    child('loan_insurances', 'loans', 'loan_id'),
    child('loan_fees', 'loans', 'loan_id'),
    scoped('portfolio_holdings'),
    scoped('bills'),
    scoped('recurring_transactions'),
    scoped('housings'),
    scoped('tags'),
    scoped('tag_rules'),
    db.all<Row>(
      env.DB,
      `SELECT tt.* FROM transaction_tags tt
       JOIN transactions t ON t.id = tt.transaction_id
       WHERE t.profile_id ${inClause.sql}`,
      inClause.param
    ),
    scoped('transaction_sources', 'ORDER BY id'),
    scoped('transfer_reviews', 'ORDER BY id'),
    scoped('account_anchors', 'ORDER BY id'),
    scoped('bill_payments', 'ORDER BY id'),
    scoped('bill_match_decisions', 'ORDER BY id'),
    scoped('loan_payments', 'ORDER BY id'),
    scoped('loan_match_decisions', 'ORDER BY id'),
    scoped('category_mappings'),
    scoped('receipts'),
    child('account_balance_history', 'accounts', 'account_id'),
    scoped('import_logs'),
    scoped('import_sources', 'ORDER BY id'),
    scoped('bank_import_rules', 'ORDER BY profile_id'),
    scoped('import_choices', 'ORDER BY id'),
    db.all<Row>(env.DB, 'SELECT * FROM custom_reports WHERE user_id = ? ORDER BY id', userId),
    scoped('settings'),
    db.all<Row>(
      env.DB,
      'SELECT key, value, updated_at FROM user_state WHERE user_id = ? ORDER BY key',
      userId
    ),
  ]);

  // One unreadable receipt used to fail the whole export with a 503 — no backup file at all,
  // because one image out of hundreds was missing from storage. That is the worst possible failure
  // mode for a backup: it withholds the data at the exact moment the data is proving fragile, and
  // no amount of retrying fixes a blob that is simply gone.
  //
  // Skip it instead, and drop its metadata row with it. Dropping the row is what keeps the file
  // restorable: `validateBackup` requires every receipt to carry its bytes, so a backup listing a
  // receipt with no file would be rejected on the way back in. What was left out is reported in
  // `skippedReceipts` and by the route, so it is a stated omission rather than a silent one.
  const receiptFiles: ReceiptFileBackup[] = [];
  const includedReceipts: Row[] = [];
  const skippedReceipts: SkippedReceipt[] = [];
  const skip = (receipt: Row, reason: SkippedReceipt['reason']) =>
    skippedReceipts.push({
      receipt_id: Number(receipt.id),
      original_name: String(receipt.original_name ?? receipt.id),
      reason,
    });

  for (const receipt of receipts) {
    if (!env.RECEIPTS) {
      skip(receipt, 'storage_unavailable');
      continue;
    }
    const object = await env.RECEIPTS.get(String(receipt.storage_path ?? ''));
    if (!object) {
      skip(receipt, 'file_missing');
      continue;
    }
    includedReceipts.push(receipt);
    receiptFiles.push({
      receipt_id: Number(receipt.id),
      content_type:
        object.httpMetadata?.contentType ?? String(receipt.file_type ?? 'application/octet-stream'),
      data_base64: toBase64(await object.arrayBuffer()),
    });
  }

  // A transaction pointing at a receipt that is not in the backup would restore as a dangling
  // reference. The transaction itself is kept — losing a purchase because its photo is missing
  // would be a far worse trade — with the pointer cleared.
  if (skippedReceipts.length > 0) {
    const gone = new Set(skippedReceipts.map((r) => r.receipt_id));
    for (const row of transactions) {
      if (row.receipt_id != null && gone.has(Number(row.receipt_id))) row.receipt_id = null;
    }
  }

  // As GET /api/import-sources answers them, which is how local-first stores them too.
  const importSources = importSourceRows.map((row) => ({
    ...row,
    config: sourceJsonObject(row.config, {}),
    mapping: sourceJsonObject(row.mapping, null),
    category_types: sourceJsonObject(row.category_types, null),
  }));

  const bankImportRules = bankImportRuleRows.map((row) => {
    const spec = specFromRow(row as unknown as BankImportRulesRow);
    return {
      profile_id: row.profile_id,
      version: spec.version,
      mode: spec.mode,
      baseGroup: spec.baseGroup,
      ...(spec.notes ? { notes: spec.notes } : {}),
      categoryRules: spec.categoryRules,
      transferRules: spec.transferRules,
      ...plannerRulesOf(spec),
      updated_at: row.updated_at ?? null,
    };
  });

  // As GET /api/import-choices answers them, which is how local-first stores them too.
  const importChoices = importChoiceRows.map((row) => ({
    id: row.id,
    profile_id: row.profile_id,
    ...storedImportChoices(row),
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
  }));

  const settings: Record<string, unknown> = {};
  for (const row of settingsRows) {
    if (Number(row.profile_id) === pids[0]) settings[String(row.key)] = row.value;
  }

  return {
    version: BACKUP_VERSION,
    export_date: new Date().toISOString(),
    storage_mode: 'self-hosted',
    profiles,
    categories,
    people,
    transactions,
    accounts,
    budgets,
    budgetsZeroBased,
    goals,
    retirementGoals,
    emergencyFundConfig,
    loans,
    loanRatePeriods,
    loanPrepayments,
    loanInsurances,
    loanFees,
    portfolioHoldings,
    bills,
    recurring,
    housings,
    tags,
    tagRules,
    transactionTags,
    transactionSources,
    transferReviews,
    accountAnchors,
    billPayments,
    billMatchDecisions,
    loanPayments,
    loanMatchDecisions,
    categoryMappings,
    receipts: includedReceipts,
    receiptFiles,
    balanceHistoryRows,
    importLogs,
    importSources,
    bankImportRules,
    importChoices,
    customReports,
    settingsRows,
    settings,
    userState,
    ...(skippedReceipts.length > 0 ? { skippedReceipts } : {}),
  };
}

function dbValue(value: unknown): string | number | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number' || typeof value === 'string') return value;
  return JSON.stringify(value);
}

const columnCache = new Map<string, Promise<Set<string>>>();

async function columnsFor(DB: D1Database, table: string): Promise<Set<string>> {
  let pending = columnCache.get(table);
  if (!pending) {
    pending = DB.prepare(`PRAGMA table_info(${table})`)
      .all<{ name: string }>()
      .then((result) => new Set((result.results ?? []).map((column) => column.name)));
    columnCache.set(table, pending);
  }
  return pending;
}

async function prepareInsert(
  DB: D1Database,
  table: string,
  row: Row,
  omit: Set<string> = new Set(['id'])
): Promise<D1PreparedStatement> {
  const allowed = await columnsFor(DB, table);
  const entries = Object.entries(row).filter(
    ([key, value]) => allowed.has(key) && !omit.has(key) && value !== undefined
  );
  if (entries.length === 0) throw new HttpError(422, `No restorable fields for table "${table}"`);
  const columnSql = entries.map(([key]) => `"${key}"`).join(', ');
  const placeholders = entries.map(() => '?').join(', ');
  return DB.prepare(`INSERT INTO ${table} (${columnSql}) VALUES (${placeholders})`).bind(
    ...entries.map(([, value]) => dbValue(value))
  );
}

async function runChunks(
  DB: D1Database,
  statements: D1PreparedStatement[],
  collectIds = false
): Promise<number[]> {
  const ids: number[] = [];
  for (let offset = 0; offset < statements.length; offset += 100) {
    const results = await DB.batch(statements.slice(offset, offset + 100));
    if (collectIds) {
      for (const result of results) ids.push(Number(result.meta.last_row_id));
    }
  }
  return ids;
}

/** Migration 0053's payment columns, cleared: rows in bill_payments hold what they held. */
const LEGACY_PAYMENT_CLEARED = {
  payment_transaction_id: null,
  payment_wrote_transaction: null,
  payment_previous_paid_date: null,
} as const;

/** Whether a bill row from a file names any of migration 0053's payment columns. */
function paymentColumnsIn(row: Row): boolean {
  return Object.keys(LEGACY_PAYMENT_CLEARED).some((key) => key in row);
}

function mapped(
  map: Map<number, number>,
  value: unknown,
  field: string,
  nullable = true
): number | null {
  if ((value === null || value === undefined || value === '') && nullable) return null;
  const oldId = numericId(value, field);
  const newId = map.get(oldId);
  if (!newId) throw new HttpError(422, `${field} references missing id ${oldId}`);
  return newId;
}

/** How a staged profile's name starts, with the time it was staged after it, in milliseconds. */
const STAGED_NAME = '__restore_';
/** A restore takes minutes. What is staged for longer than twelve hours was left behind. */
const STAGED_FOR_MS = 12 * 60 * 60 * 1000;

/** Rows of a profile that hang on one of its rows and carry no profile of their own. */
const PROFILE_CHILD_ROWS = [
  { table: 'account_balance_history', column: 'account_id', parent: 'accounts' },
  { table: 'transaction_tags', column: 'transaction_id', parent: 'transactions' },
  { table: 'loan_rate_periods', column: 'loan_id', parent: 'loans' },
  { table: 'loan_prepayments', column: 'loan_id', parent: 'loans' },
  { table: 'loan_insurances', column: 'loan_id', parent: 'loans' },
  { table: 'loan_fees', column: 'loan_id', parent: 'loans' },
] as const;

/**
 * Removes what a restore staged, and answers how many of its profiles are left. Only profiles that
 * are still staged go, the ones without an owner: the swap gives them to the person, and from then
 * on they are the account. All in one batch, so a swap comes wholly before it or wholly after, and
 * one that comes after finds nothing staged and fails (`stillStaged`). 0 left: the restore never
 * happened and never will. Any left: it did.
 */
async function clearStaged(DB: D1Database, profileIds: number[]): Promise<number> {
  if (profileIds.length === 0) return 0;
  const list = db.inList(profileIds);
  const staged = `IN (SELECT id FROM profiles WHERE id ${list.sql} AND user_id IS NULL)`;
  const results = await DB.batch<{ n: number }>([
    ...PROFILE_CHILD_ROWS.map(({ table, column, parent }) =>
      DB.prepare(
        `DELETE FROM ${table} WHERE ${column} IN
         (SELECT id FROM ${parent} WHERE profile_id ${staged})`
      ).bind(list.param)
    ),
    ...PROFILE_TABLES.map((table) =>
      DB.prepare(`DELETE FROM ${table} WHERE profile_id ${staged}`).bind(list.param)
    ),
    DB.prepare(`DELETE FROM profiles WHERE id ${list.sql} AND user_id IS NULL`).bind(list.param),
    DB.prepare(`SELECT COUNT(*) AS n FROM profiles WHERE id ${list.sql}`).bind(list.param),
  ]);
  return Number(results.at(-1)!.results[0]!.n);
}

/**
 * Fails, and with it the batch it opens, unless every staged profile is still there and still
 * nobody's: `json()` refuses the text. The swap deletes the old profiles before it hands over the
 * staged ones, so without them it would leave an account with nothing in it.
 */
function stillStaged(DB: D1Database, profileIds: number[]): D1PreparedStatement {
  const list = db.inList(profileIds);
  return DB.prepare(
    `SELECT CASE WHEN COUNT(*) = ? THEN 1 ELSE json('only ' || COUNT(*) || ' staged') END
       FROM profiles WHERE id ${list.sql} AND user_id IS NULL`
  ).bind(profileIds.length, list.param);
}

/** What a restore answers (POST /api/import); local-first answers the same. */
export interface RestoreSummary {
  profiles_restored: number;
  rows_restored: number;
  /** The first restored profile. */
  first_profile_id: number;
  /** The new id of each profile, in the file's order: the app opens the one that was open. */
  profile_ids: number[];
  /**
   * The profiles a household no longer sees, by the names they came back under: shared in the file
   * of an account, or, for the file of a browser, in this account until now, and private since. The
   * household is gone, the person restoring is no longer in it, or the file does not agree.
   */
  profiles_made_private: string[];
  /** The receipts whose file came back with no bytes, by their names: the file had none. */
  receipts_without_file: string[];
  /** The accounts the file has in another currency than the one they count in here. */
  accounts_relabelled: RelabelledAccount[];
}

/** Whether a profile, a backup's or the account's own, is shared: any visibility but private. */
function isShared(profile: Row): boolean {
  return (
    typeof profile.visibility === 'string' &&
    profile.visibility !== '' &&
    profile.visibility !== 'private'
  );
}

/**
 * The household a backup's profile goes back to and how it is shared there, or null when it comes
 * back private: a private profile, or a sharing this Worker cannot read (no household, or a
 * visibility it does not know).
 */
function sharingOf(profile: Row): { visibility: string; householdId: number } | null {
  if (!isShared(profile) || !isProfileVisibility(profile.visibility)) return null;
  const householdId = Number(profile.household_id);
  if (!Number.isSafeInteger(householdId) || householdId <= 0) return null;
  return { visibility: profile.visibility, householdId };
}

/**
 * The statements that put a backup's account state back (BackupData.userState): each key the file
 * carries, merged over the row the account holds, taking nothing back. A row written while the
 * restore ran is left as written: the update names the value it was merged over, as the account
 * state route's write does (routes/account-state.ts). A key the file carries twice keeps the last.
 */
async function userStateStatements(
  DB: D1Database,
  userId: number,
  rows: Row[]
): Promise<D1PreparedStatement[]> {
  const restored = new Map<string, unknown>();
  for (const row of rows) {
    if (typeof row.key === 'string' && isUserStateKey(row.key)) restored.set(row.key, row.value);
  }
  if (restored.size === 0) return [];
  const stored = new Map(
    (
      await db.all<{ key: string; value: string }>(
        DB,
        'SELECT key, value FROM user_state WHERE user_id = ?',
        userId
      )
    ).map((row) => [row.key, row.value])
  );
  const statements: D1PreparedStatement[] = [];
  for (const [key, value] of restored) {
    if (!isUserStateKey(key)) continue;
    const current = stored.get(key) ?? null;
    const merged = restoredUserStateValue(key, current, value);
    if (merged === null) continue;
    const text = JSON.stringify(merged);
    statements.push(
      current === null
        ? DB.prepare(
            'INSERT OR IGNORE INTO user_state (user_id, key, value) VALUES (?, ?, ?)'
          ).bind(userId, key, text)
        : DB.prepare(
            `UPDATE user_state SET value = ?, updated_at = datetime('now')
              WHERE user_id = ? AND key = ? AND value = ?`
          ).bind(text, userId, key, current)
    );
  }
  return statements;
}

/** How long a restore waits before it looks again whether its swap went through. */
const LOOK_AGAIN_MS = [250, 1000];

/**
 * Runs the batch that swaps the restored profiles in, and answers its results, or null when it went
 * through and only its answer was lost. D1 can finish a batch and drop the connection before it
 * says so, and then an error is no proof that nothing changed. Clearing what is still staged
 * settles it either way. A connection that just dropped is often back a moment later, so it looks
 * more than once before it says it cannot tell.
 */
async function swapIn(
  DB: D1Database,
  statements: D1PreparedStatement[],
  profileIds: number[]
): Promise<D1Result[] | null> {
  try {
    return await DB.batch(statements);
  } catch (error) {
    const look = () =>
      clearStaged(DB, profileIds).catch((unreachable: unknown) => {
        console.error('Whether a restore went through could not be read:', unreachable);
        return null;
      });
    let left = await look();
    for (const wait of LOOK_AGAIN_MS) {
      if (left !== null) break;
      await new Promise((resolve) => setTimeout(resolve, wait));
      left = await look();
    }
    if (left === null) {
      throw new HttpError(
        503,
        'The restore was cut off, and it may have gone through all the same. Look at your data before you try again.'
      );
    }
    if (left === 0) throw error;
    console.error('A restore went through and its answer was lost:', error);
    return null;
  }
}

/**
 * The daily job: removes what a restore left staged when it was stopped halfway, by a Worker that
 * ended in the middle of it or a database out of reach while it cleaned up. Such a profile has no
 * owner, so nobody can see it and deleting the account does not reach it, and it holds the copy of
 * somebody's data. Only a name that says when it was staged counts: a restore that is still running
 * is never touched. It never fails the job it runs in, whose other half reads people's sheets: what
 * it could not remove is there the next day.
 */
export async function sweepAbandonedRestores(env: Env, now = Date.now()): Promise<void> {
  try {
    await removeAbandonedRestores(env, now);
  } catch (error) {
    console.error('What stopped restores left could not be removed:', error);
  }
}

async function removeAbandonedRestores(env: Env, now: number): Promise<void> {
  const staged = await db.all<{ id: number; name: string }>(
    env.DB,
    `SELECT id, name FROM profiles WHERE user_id IS NULL AND name GLOB '${STAGED_NAME}*'`
  );
  const left = staged.filter(({ name }) => {
    const at = Number(/^__restore_(\d{13})_/.exec(name)?.[1] ?? Number.NaN);
    return at < now - STAGED_FOR_MS;
  });
  if (left.length === 0) return;
  // A staged receipt's file is stored before its row, under the profile's id: the ids say all, and
  // nothing else does, so the files go first and the profiles only once their files are gone.
  for (const { id } of left) {
    let cursor: string | undefined;
    do {
      const files = await env.RECEIPTS?.list({ prefix: `${id}/`, cursor });
      if (files === undefined) break;
      if (files.objects.length > 0) await env.RECEIPTS!.delete(files.objects.map(({ key }) => key));
      cursor = files.truncated ? files.cursor : undefined;
    } while (cursor !== undefined);
  }
  await clearStaged(
    env.DB,
    left.map(({ id }) => id)
  );
}

/** Which of these profiles are shared with a household. Never fails: the restore is done by then. */
async function sharedAmong(DB: D1Database, profileIds: number[]): Promise<Set<number>> {
  const list = db.inList(profileIds);
  const rows = await db
    .all<{ id: number }>(
      DB,
      `SELECT id FROM profiles WHERE id ${list.sql} AND household_id IS NOT NULL`,
      list.param
    )
    .catch(() => []);
  return new Set(rows.map((row) => row.id));
}

export async function restoreBackup(
  env: Env,
  userId: number,
  input: unknown
): Promise<RestoreSummary> {
  const data = normalizeBackup(input);
  const receiptBytes = validateBackup(data);
  if (data.receipts.length > 0 && !env.RECEIPTS) {
    throw new HttpError(503, 'Receipt storage is unavailable; restore aborted');
  }

  const DB = env.DB;
  const stagedProfileIds: number[] = [];
  const stagedReceiptKeys: string[] = [];
  const token = `${Date.now()}_${crypto.randomUUID()}`;
  let rowsRestored = 0;

  try {
    const profileStatements = await Promise.all(
      data.profiles.map((profile, index) =>
        prepareInsert(DB, 'profiles', {
          name: `${STAGED_NAME}${token}_${index}`,
          user_id: null,
          created_at: profile.created_at ?? new Date().toISOString(),
        })
      )
    );
    stagedProfileIds.push(...(await runChunks(DB, profileStatements, true)));
    const profileMap = new Map<number, number>();
    data.profiles.forEach((profile, index) =>
      profileMap.set(Number(profile.id), stagedProfileIds[index]!)
    );

    const insertMappedRows = async (
      table: string,
      source: Row[],
      transform: (row: Row, index: number) => Row
    ): Promise<Map<number, number>> => {
      if (source.length === 0) return new Map();
      const statements = await Promise.all(
        source.map((row, index) => prepareInsert(DB, table, transform(row, index)))
      );
      const insertedIds = await runChunks(DB, statements, true);
      const result = new Map<number, number>();
      source.forEach((row, index) => result.set(Number(row.id), insertedIds[index]!));
      rowsRestored += source.length;
      return result;
    };
    const insertRows = async (
      table: string,
      source: Row[],
      transform: (row: Row, index: number) => Row
    ): Promise<void> => {
      if (source.length === 0) return;
      const statements = await Promise.all(
        source.map((row, index) => prepareInsert(DB, table, transform(row, index)))
      );
      await runChunks(DB, statements);
      rowsRestored += source.length;
    };
    const withProfile = (row: Row, context: string): Row => ({
      ...row,
      profile_id: mapped(profileMap, row.profile_id, `${context}.profile_id`, false),
    });

    const truthyFlag = (value: unknown): boolean =>
      value === true || value === 1 || value === '1' || value === 'true';

    const categoryMap = await insertMappedRows('categories', data.categories, (row, index) => {
      const holdsLoans = truthyFlag(row.holds_loans);
      return {
        ...withProfile(row, `categories[${index}]`),
        parent_id: null,
        holds_loans: holdsLoans ? 1 : 0,
        exclude_from_totals: holdsLoans || truthyFlag(row.exclude_from_totals) ? 1 : 0,
      };
    });
    const seenLinkedByProfile = new Map<number, Set<number>>();
    const personMap = await insertMappedRows('people', data.people, (row, index) => {
      const base = withProfile(row, `people[${index}]`);
      const newProfileId = base.profile_id as number;
      const name = String(row.name ?? '').trim();
      const oldLinked = row.linked_profile_id;
      let linkedProfileId =
        oldLinked === null || oldLinked === undefined || oldLinked === ''
          ? null
          : (profileMap.get(Number(oldLinked)) ?? null);
      if (linkedProfileId === newProfileId) linkedProfileId = null;
      if (linkedProfileId !== null) {
        let seen = seenLinkedByProfile.get(newProfileId);
        if (!seen) {
          seen = new Set<number>();
          seenLinkedByProfile.set(newProfileId, seen);
        }
        if (seen.has(linkedProfileId)) linkedProfileId = null;
        else seen.add(linkedProfileId);
      }
      return {
        ...base,
        name,
        name_key: personNameKey(name),
        note: typeof row.note === 'string' ? row.note : '',
        linked_profile_id: linkedProfileId,
      };
    });
    // An account from a file made before migration 0048 has no drift check: it gets the one 0048
    // gave it, off for a brokerage account (defaultDriftCheck), as local-first's restore does.
    const accountMap = await insertMappedRows('accounts', data.accounts, (row, index) => ({
      ...withProfile(row, `accounts[${index}]`),
      drift_check: row.drift_check ?? defaultDriftCheck(row.type),
    }));
    // A loan's property (migration 0075) is one of the restored accounts; a link to one the file
    // does not carry is cleared, as deleting the account clears it.
    const loanMap = await insertMappedRows('loans', data.loans, (row, index) => ({
      ...withProfile(row, `loans[${index}]`),
      property_account_id:
        row.property_account_id === null || row.property_account_id === undefined
          ? row.property_account_id
          : (accountMap.get(Number(row.property_account_id)) ?? null),
    }));
    const tagMap = await insertMappedRows('tags', data.tags, (row, index) =>
      withProfile(row, `tags[${index}]`)
    );

    const parentUpdates = data.categories
      .filter((row) => row.parent_id !== null && row.parent_id !== undefined)
      .map((row) =>
        DB.prepare('UPDATE categories SET parent_id = ? WHERE id = ?').bind(
          mapped(categoryMap, row.parent_id, 'categories.parent_id', false),
          mapped(categoryMap, row.id, 'categories.id', false)
        )
      );
    await runChunks(DB, parentUpdates);

    // Remap cross-profile transfer_group_id values to fresh UUIDs when at least two restored
    // profiles share a group; strip transfer_group_id/transfer_role otherwise so restoring a
    // backup can never attach legs to another user's live transfer group.
    const groupProfiles = new Map<string, Set<number>>();
    for (const row of data.transactions) {
      if (typeof row.transfer_group_id === 'string' && row.transfer_group_id.trim()) {
        const mappedPid = mapped(profileMap, row.profile_id, 'transactions.profile_id', false);
        if (typeof mappedPid === 'number') {
          let set = groupProfiles.get(row.transfer_group_id);
          if (!set) {
            set = new Set<number>();
            groupProfiles.set(row.transfer_group_id, set);
          }
          set.add(mappedPid);
        }
      }
    }
    const remappedGroups = new Map<string, string>();
    for (const [oldGroupId, pidsInGroup] of groupProfiles) {
      if (pidsInGroup.size >= 2) {
        remappedGroups.set(oldGroupId, crypto.randomUUID());
      }
    }

    const transactionMap = await insertMappedRows(
      'transactions',
      data.transactions,
      (row, index) => {
        const newGroupId =
          typeof row.transfer_group_id === 'string'
            ? remappedGroups.get(row.transfer_group_id)
            : undefined;
        return {
          ...withProfile(row, `transactions[${index}]`),
          category_id: mapped(categoryMap, row.category_id, `transactions[${index}].category_id`),
          ...restoredFiled(row, categoryMap),
          account_id: mapped(accountMap, row.account_id, `transactions[${index}].account_id`),
          transfer_account_id: mapped(
            accountMap,
            row.transfer_account_id,
            `transactions[${index}].transfer_account_id`
          ),
          person_id: mapped(personMap, row.person_id, `transactions[${index}].person_id`),
          forgives_person_id: mapped(
            personMap,
            row.forgives_person_id,
            `transactions[${index}].forgives_person_id`
          ),
          loan_role: (() => {
            const parsed = readLoanRole(row.loan_role);
            return 'value' in parsed ? parsed.value : null;
          })(),
          transfer_group_id: newGroupId ?? null,
          transfer_role: newGroupId ? (row.transfer_role ?? null) : null,
          receipt_id: null,
        };
      }
    );

    await insertRows('budgets', data.budgets, (row, index) => ({
      ...withProfile(row, `budgets[${index}]`),
      category_id: mapped(categoryMap, row.category_id, `budgets[${index}].category_id`, false),
    }));
    await insertRows('budgets_zero_based', data.budgetsZeroBased, (row, index) => ({
      ...withProfile(row, `budgetsZeroBased[${index}]`),
      category_id: mapped(
        categoryMap,
        row.category_id,
        `budgetsZeroBased[${index}].category_id`,
        false
      ),
    }));
    await insertRows('savings_goals', data.goals, (row, index) => ({
      ...withProfile(row, `goals[${index}]`),
      category_id: mapped(categoryMap, row.category_id, `goals[${index}].category_id`),
    }));
    await insertRows('retirement_goals', data.retirementGoals, (row, index) =>
      withProfile(row, `retirementGoals[${index}]`)
    );
    await insertRows('emergency_fund_config', data.emergencyFundConfig, (row, index) =>
      withProfile(row, `emergencyFundConfig[${index}]`)
    );
    await insertRows('loan_rate_periods', data.loanRatePeriods, (row, index) => ({
      ...row,
      loan_id: mapped(loanMap, row.loan_id, `loanRatePeriods[${index}].loan_id`, false),
    }));
    await insertRows('loan_prepayments', data.loanPrepayments, (row, index) => ({
      ...row,
      loan_id: mapped(loanMap, row.loan_id, `loanPrepayments[${index}].loan_id`, false),
    }));
    await insertRows('loan_insurances', data.loanInsurances, (row, index) => ({
      ...row,
      loan_id: mapped(loanMap, row.loan_id, `loanInsurances[${index}].loan_id`, false),
    }));
    await insertRows('loan_fees', data.loanFees, (row, index) => ({
      ...row,
      loan_id: mapped(loanMap, row.loan_id, `loanFees[${index}].loan_id`, false),
    }));
    await insertRows('portfolio_holdings', data.portfolioHoldings, (row, index) =>
      withProfile(row, `portfolioHoldings[${index}]`)
    );
    const billMap = await insertMappedRows('bills', data.bills, (row, index) => ({
      ...withProfile(row, `bills[${index}]`),
      category_id: mapped(categoryMap, row.category_id, `bills[${index}].category_id`),
      account_id: mapped(accountMap, row.account_id, `bills[${index}].account_id`),
      loan_id: mapped(loanMap, row.loan_id, `bills[${index}].loan_id`),
      // Migration 0053's payment columns are read-only since 0054 moved them into bill_payments.
      // A file from before 0054 still carries them: its payment rows are made from them below.
      ...(paymentColumnsIn(row) ? LEGACY_PAYMENT_CLEARED : {}),
      // A file from before migration 0056 has no autopay_through: the bill keeps NULL, and its
      // first read starts autopay on the person's calendar (shared/billAutopay.ts autopayStart).
    }));
    // Each payment under its restored bill and transaction. A file made before bill payments carries
    // none: each paid bill it puts back gets the rows migration 0054 gave it, made from its paid date,
    // its 0053 columns and the file's transactions. Those are made, not restored, so rows_restored
    // leaves them out, as it does the opening anchors.
    if (data.carriesPayments) {
      await insertRows('bill_payments', data.billPayments, (row, index) => ({
        ...withProfile(row, `billPayments[${index}]`),
        bill_id: mapped(billMap, row.bill_id, `billPayments[${index}].bill_id`, false),
        transaction_id: mapped(
          transactionMap,
          row.transaction_id,
          `billPayments[${index}].transaction_id`
        ),
        // The account autopay's expense was on (migration 0056): the restored one, or none for an
        // account the file does not carry.
        replaced_account_id:
          row.replaced_account_id === null || row.replaced_account_id === undefined
            ? null
            : (accountMap.get(Number(row.replaced_account_id)) ?? null),
      }));
    } else {
      const made = legacyPaymentRows(
        data.bills.map((row) => ({
          ...row,
          id: Number(row.id),
          profile_id: Number(row.profile_id),
        })),
        data.transactions.map((row) => ({
          ...row,
          id: Number(row.id),
          profile_id: Number(row.profile_id),
        }))
      );
      const statements = await Promise.all(
        made.map((row) =>
          prepareInsert(DB, 'bill_payments', {
            ...row,
            // Made on the day it was paid, as Mark paid made it (migration 0058).
            created_at: row.paid_date,
            profile_id: mapped(profileMap, row.profile_id, 'bills.profile_id', false),
            bill_id: mapped(billMap, row.bill_id, 'bills.id', false),
            transaction_id: mapped(transactionMap, row.transaction_id, 'transactions.id'),
          })
        )
      );
      await runChunks(DB, statements);
    }
    // Each "Not this one" under its restored bill and transaction.
    await insertRows('bill_match_decisions', data.billMatchDecisions, (row, index) => ({
      ...withProfile(row, `billMatchDecisions[${index}]`),
      bill_id: mapped(billMap, row.bill_id, `billMatchDecisions[${index}].bill_id`, false),
      transaction_id: mapped(
        transactionMap,
        row.transaction_id,
        `billMatchDecisions[${index}].transaction_id`,
        false
      ),
    }));
    // Each loan payment and "Not this loan" under its restored loan and transaction, after the
    // bills' payments: migration 0070's triggers refuse a transaction both hold, which the file's
    // checks have ruled out.
    await insertRows('loan_payments', data.loanPayments, (row, index) => ({
      ...withProfile(row, `loanPayments[${index}]`),
      loan_id: mapped(loanMap, row.loan_id, `loanPayments[${index}].loan_id`, false),
      transaction_id: mapped(
        transactionMap,
        row.transaction_id,
        `loanPayments[${index}].transaction_id`
      ),
    }));
    await insertRows('loan_match_decisions', data.loanMatchDecisions, (row, index) => ({
      ...withProfile(row, `loanMatchDecisions[${index}]`),
      loan_id: mapped(loanMap, row.loan_id, `loanMatchDecisions[${index}].loan_id`, false),
      transaction_id: mapped(
        transactionMap,
        row.transaction_id,
        `loanMatchDecisions[${index}].transaction_id`,
        false
      ),
    }));
    await insertRows('recurring_transactions', data.recurring, (row, index) => ({
      ...withProfile(row, `recurring[${index}]`),
      category_id: mapped(categoryMap, row.category_id, `recurring[${index}].category_id`),
      account_id: mapped(accountMap, row.account_id, `recurring[${index}].account_id`),
      transfer_account_id: mapped(
        accountMap,
        row.transfer_account_id,
        `recurring[${index}].transfer_account_id`
      ),
    }));
    await insertRows('housings', data.housings, (row, index) =>
      withProfile(row, `housings[${index}]`)
    );
    await insertRows('category_mappings', data.categoryMappings, (row, index) => ({
      ...withProfile(row, `categoryMappings[${index}]`),
      category_id: mapped(
        categoryMap,
        row.category_id,
        `categoryMappings[${index}].category_id`,
        mappingNeedsCategory(row) === false
      ),
      // Where a word's contradiction went: a category the file no longer carries is forgotten.
      stopped_category_id: categoryMap.get(Number(row.stopped_category_id)) ?? null,
    }));
    await insertRows('account_anchors', data.accountAnchors, (row, index) => ({
      ...withProfile(row, `accountAnchors[${index}]`),
      account_id: mapped(accountMap, row.account_id, `accountAnchors[${index}].account_id`, false),
    }));
    // A file made before anchors (migration 0048) carries none. Each account it puts back gets the
    // opening anchor 0048 gave every account, or, with no day for one, a starting balance that
    // takes up any drift, so no balance changes when it is next worked out. Those are made, not
    // restored, so rows_restored leaves them out, as local-first counts only the file's rows.
    if (!data.carriesAnchors) await writeOpeningAnchors(DB, stagedProfileIds);
    await insertRows('account_balance_history', data.balanceHistoryRows, (row, index) => ({
      ...row,
      account_id: mapped(
        accountMap,
        row.account_id,
        `balanceHistoryRows[${index}].account_id`,
        false
      ),
      recorded_at: row.recorded_at ?? row.date,
    }));
    await insertRows('transaction_tags', data.transactionTags, (row, index) => ({
      transaction_id: mapped(
        transactionMap,
        row.transaction_id,
        `transactionTags[${index}].transaction_id`,
        false
      ),
      tag_id: mapped(tagMap, row.tag_id, `transactionTags[${index}].tag_id`, false),
    }));
    // Source records follow their transactions to the new ids; a deleted row's name none, and stay
    // deleted, keeping only what a tombstone keeps (minimalTombstone): a file made before
    // migration 0047 still carries the whole row. A backup made before sources carries none: each
    // imported row it puts back gets the source migration 0045 gave every imported row
    // (backfillSourceOf). Those are made, not restored, so rows_restored leaves them out, as
    // local-first counts only the file's rows.
    let sourceMap = new Map<number, number>();
    if (data.carriesSources) {
      sourceMap = await insertMappedRows(
        'transaction_sources',
        data.transactionSources,
        (row, index) => {
          const restored = {
            ...withProfile(row, `transactionSources[${index}]`),
            transaction_id: mapped(
              transactionMap,
              row.transaction_id,
              `transactionSources[${index}].transaction_id`
            ),
          };
          return row.status === 'deleted' ? minimalTombstone(restored) : restored;
        }
      );
    } else {
      const now = new Date().toISOString();
      const made = data.transactions.flatMap((row) => {
        const made = backfillSourceOf(
          {
            ...row,
            id: transactionMap.get(Number(row.id)),
            profile_id: profileMap.get(Number(row.profile_id)),
          },
          now
        );
        return made ? [made as unknown as Row] : [];
      });
      await runChunks(
        DB,
        await Promise.all(made.map((row) => prepareInsert(DB, 'transaction_sources', row)))
      );
    }
    // Review items and decisions follow their rows and sources to the new ids, the pair key made
    // again from the new source ids. One naming a source the file lacks is about rows that can no
    // longer pair, and is left out. A waiting item, and a row waiting at a balance check (L4a),
    // names one row and no second source.
    const oneRow = (row: Row) => namesOneRow(row);
    const waitsAtCheck = (row: Row) => row.kind === CHECKED_PERIOD_KIND;
    // A joined line's record names the line and the person's row, and no first source when that
    // row was typed (shared/joinedLines.ts): its key is the line's.
    const joined = (row: Row) => row.kind === JOIN_KIND;
    const reviews = data.transferReviews.filter((row) =>
      joined(row)
        ? sourceMap.has(Number(row.second_source_id))
        : sourceMap.has(Number(row.first_source_id)) &&
          (oneRow(row) || sourceMap.has(Number(row.second_source_id)))
    );
    await insertRows('transfer_reviews', reviews, (row, index) => {
      const first =
        joined(row) && (row.first_source_id === null || row.first_source_id === undefined)
          ? null
          : (sourceMap.get(Number(row.first_source_id)) ?? null);
      const second = oneRow(row) ? null : sourceMap.get(Number(row.second_source_id))!;
      return {
        ...withProfile(row, `transferReviews[${index}]`),
        first_transaction_id: mapped(
          transactionMap,
          row.first_transaction_id,
          `transferReviews[${index}].first_transaction_id`
        ),
        second_transaction_id: mapped(
          transactionMap,
          row.second_transaction_id,
          `transferReviews[${index}].second_transaction_id`
        ),
        first_source_id: first,
        second_source_id: second,
        pair_key: joined(row)
          ? joinPairKey(second!)
          : second !== null
            ? transferPairKey(first!, second)
            : waitsAtCheck(row)
              ? checkedPeriodPairKey(first!)
              : waitingPairKey(first!),
        proposed_from_account_id: accountMap.get(Number(row.proposed_from_account_id)) ?? null,
        proposed_to_account_id: accountMap.get(Number(row.proposed_to_account_id)) ?? null,
        detail: waitsAtCheck(row)
          ? remapCheckedPeriodDetail(row.detail, accountMap, transactionMap)
          : remapReviewDetail(row.detail, accountMap, categoryMap),
      };
    });
    await insertRows('tag_rules', data.tagRules, (row, index) => ({
      ...withProfile(row, `tagRules[${index}]`),
      tag_id: mapped(tagMap, row.tag_id, `tagRules[${index}].tag_id`, false),
      // Criteria round-trip as the opaque JSON blob shared/tagRules.ts normalizes on read.
      criteria:
        typeof row.criteria === 'string' ? row.criteria : JSON.stringify(row.criteria ?? {}),
    }));
    await insertRows('import_logs', data.importLogs, (row, index) =>
      withProfile(row, `importLogs[${index}]`)
    );
    // A source on a schedule our machines run comes back on it only if the plan includes that;
    // otherwise it comes back manual, as the import-sources routes would have it. A kind or a
    // schedule there is no such thing as comes back as a sheet on manual, for the person to open
    // and fix, as local-first restores it. A default account the file does not carry is no
    // default.
    const plan = await db.first<{ plan: string | null }>(
      DB,
      'SELECT plan FROM users WHERE id = ?',
      userId
    );
    const automated = planHasFeature(plan?.plan ?? 'free', 'automatedImports');
    await insertRows('import_sources', data.importSources, (row, index) => {
      const schedule = isImportSourceSchedule(row.schedule) ? row.schedule : 'manual';
      const defaultAccount = Number(row.default_account_id);
      return {
        ...withProfile(row, `importSources[${index}]`),
        kind: isImportSourceKind(row.kind) ? row.kind : 'google_sheet',
        config: JSON.stringify(sourceJsonObject(row.config, {})),
        mapping: jsonColumn(sourceJsonObject(row.mapping, null)),
        category_types: jsonColumn(sourceJsonObject(row.category_types, null)),
        default_account_id: accountMap.get(defaultAccount) ?? null,
        schedule: AUTOMATED_IMPORT_SCHEDULES.includes(schedule) && !automated ? 'manual' : schedule,
      };
    });
    await insertRows('bank_import_rules', data.bankImportRules, (row, index) => {
      const parseJsonArray = (raw: unknown): unknown[] => {
        if (Array.isArray(raw)) return raw;
        if (typeof raw !== 'string') return [];
        try {
          const parsedJson = JSON.parse(raw);
          return Array.isArray(parsedJson) ? parsedJson : [];
        } catch {
          return [];
        }
      };
      const parsed = checkBankImportRulesSpec({
        version: row.version ?? 1,
        mode: row.mode,
        baseGroup: row.baseGroup ?? row.base_group,
        notes: row.notes,
        categoryRules: row.categoryRules ?? parseJsonArray(row.category_rules_json),
        transferRules:
          row.transferRules ??
          (typeof row.transfer_rules_json === 'string'
            ? sourceJsonObject(row.transfer_rules_json, {})
            : {}),
        ...storedPlannerRules(row),
      });
      const spec = parsed.ok ? parsed.value : defaultBankImportRulesSpec();
      return {
        profile_id: mapped(
          profileMap,
          row.profile_id,
          `bankImportRules[${index}].profile_id`,
          false
        ),
        base_group: spec.baseGroup,
        mode: spec.mode,
        notes: spec.notes ?? '',
        category_rules_json: JSON.stringify(spec.categoryRules),
        transfer_rules_json: JSON.stringify(spec.transferRules),
        planner_rules_json: plannerRulesJson(spec),
        updated_at:
          typeof row.updated_at === 'string' && row.updated_at
            ? row.updated_at
            : new Date().toISOString(),
      };
    });
    // Each tab's choices, read as a body is: a choice that does not read comes back empty. A file
    // that names a tab twice for one profile keeps the last, as a second import of it would.
    const choicesByTab = new Map<string, Row>();
    data.importChoices.forEach((row, index) => {
      const { sheet_id, tab, ...choices } = storedImportChoices(row);
      if (!sheet_id) return;
      const profileId = withProfile(row, `importChoices[${index}]`).profile_id;
      choicesByTab.set(`${profileId} ${sheet_id} ${tab}`, {
        profile_id: profileId,
        sheet_id,
        tab,
        ...Object.fromEntries(
          IMPORT_CHOICE_FIELDS.map((field) => [
            field,
            field === 'start_date' ? choices[field] : JSON.stringify(choices[field]),
          ])
        ),
        // The mark that says to check them before the next import comes back with them.
        check_reason: choices.check_reason,
        created_at: typeof row.created_at === 'string' ? row.created_at : undefined,
        updated_at: typeof row.updated_at === 'string' ? row.updated_at : undefined,
      });
    });
    await insertRows('import_choices', [...choicesByTab.values()], (row) => row);
    // The guidance answers name support categories by id, and a car what pays for it: categories,
    // bills and loans. All of them have new ones.
    const movedSetting = (row: Row): unknown => {
      if (row.key === 'guidance') return withSupportCategoriesMoved(row.value, categoryMap);
      if (row.key !== 'car_costs') return row.value;
      return withPicksMoved(row.value, { category: categoryMap, bill: billMap, loan: loanMap });
    };
    await insertRows('settings', data.settingsRows, (row, index) => ({
      ...withProfile(row, `settingsRows[${index}]`),
      value: settingValue(movedSetting(row)),
    }));

    const receiptRows: Row[] = [];
    const receiptsWithoutFile: string[] = [];
    for (let index = 0; index < data.receipts.length; index++) {
      const receipt = data.receipts[index]!;
      const oldReceiptId = numericId(receipt.id, `receipts[${index}].id`);
      const bytes = receiptBytes.get(oldReceiptId)!;
      const newProfileId = mapped(
        profileMap,
        receipt.profile_id,
        `receipts[${index}].profile_id`,
        false
      )!;
      // A receipt's type is what its bytes are (shared/receiptFiles.ts), whatever type and name
      // the file gives it: a household member's restore puts it in front of the others. Bytes
      // that are none of the five receipt types are kept as application/octet-stream, which the
      // file routes answer only as a download. A file with no bytes is named in the answer.
      const type = receiptTypeOfBytes(bytes);
      const name = safeReceiptName(receipt.original_name);
      if (bytes.byteLength === 0) receiptsWithoutFile.push(name);
      const key = `${newProfileId}/${crypto.randomUUID()}.${receiptExtension(type)}`;
      await env.RECEIPTS!.put(key, bytes, {
        httpMetadata: { contentType: type ?? RECEIPT_DOWNLOAD_TYPE },
      });
      stagedReceiptKeys.push(key);
      // The receipt's columns by name: nothing else the file carries is written.
      receiptRows.push({
        id: receipt.id,
        transaction_id: mapped(
          transactionMap,
          receipt.transaction_id,
          `receipts[${index}].transaction_id`
        ),
        filename: key,
        original_name: name,
        file_type: type ?? RECEIPT_DOWNLOAD_TYPE,
        file_size: bytes.byteLength,
        storage_path: key,
        uploaded_at: typeof receipt.uploaded_at === 'string' ? receipt.uploaded_at : undefined,
        profile_id: newProfileId,
      });
    }
    const receiptMap = await insertMappedRows('receipts', receiptRows, (row) => row);
    const receiptUpdates = data.transactions
      .filter((row) => row.receipt_id !== null && row.receipt_id !== undefined)
      .map((row) =>
        DB.prepare('UPDATE transactions SET receipt_id = ? WHERE id = ?').bind(
          mapped(receiptMap, row.receipt_id, 'transactions.receipt_id', false),
          mapped(transactionMap, row.id, 'transactions.id', false)
        )
      );
    await runChunks(DB, receiptUpdates);

    const oldProfiles = await db.all<{ id: number; name: string; visibility: string }>(
      DB,
      'SELECT id, name, visibility FROM profiles WHERE user_id = ?',
      userId
    );
    const oldProfileIds = oldProfiles.map((profile) => profile.id);
    const oldProfileList = db.inList(oldProfileIds);
    const oldReceiptKeys =
      oldProfileIds.length === 0
        ? []
        : await db.all<{ storage_path: string }>(
            DB,
            `SELECT storage_path FROM receipts WHERE profile_id ${oldProfileList.sql}`,
            oldProfileList.param
          );

    const finalStatements: D1PreparedStatement[] = [stillStaged(DB, stagedProfileIds)];
    // Who sees a profile after the restore. A restore never makes a household, a member or an
    // invite, and a profile goes back to one only while it exists and this person is in it, checked
    // in the statement itself, as the share route checks it (routes/households.ts). Otherwise it
    // stays private, as it was staged, and the answer names it.
    //
    // The file of a browser says who the account shared a profile with when it moved there
    // (frontend/src/core/storage/idb.ts), and the account may say otherwise by now. So the two have
    // to agree: a profile stays shared only while the account's own profile of that name still is,
    // with the same household, and as far as it is now. A profile made private in the meantime
    // stays private, and one that only ever lived in the browser is never shown to a household
    // because the account shares one of the same name. It reads the account's profile, so it runs
    // before that is deleted.
    const fromBrowser = data.storage_mode === 'serverless';
    const replacedBy = replacedProfiles(
      data.namesInFile,
      data.profiles.map((profile) => String(profile.name)),
      oldProfiles
    );
    const sharingStatementOf = new Map<number, number>();
    if (fromBrowser) {
      data.profiles.forEach((profile, index) => {
        const sharing = sharingOf(profile);
        const old = replacedBy[index];
        if (sharing === null || old === undefined) return;
        sharingStatementOf.set(index, finalStatements.length);
        finalStatements.push(
          DB.prepare(
            `UPDATE profiles SET (visibility, household_id) =
                    (SELECT old.visibility, old.household_id FROM profiles old WHERE old.id = ?)
              WHERE id = ? AND user_id IS NULL
                AND EXISTS (
                  SELECT 1 FROM profiles old
                    JOIN households h ON h.id = old.household_id
                    JOIN household_members hm ON hm.household_id = h.id AND hm.user_id = old.user_id
                   WHERE old.id = ? AND old.user_id = ? AND old.household_id = ?
                     AND old.visibility <> 'private'
                )`
          ).bind(old.id, stagedProfileIds[index], old.id, userId, sharing.householdId)
        );
      });
    }
    if (oldProfileIds.length > 0) {
      const placeholders = db.inList(oldProfileIds);
      finalStatements.push(
        DB.prepare(
          `DELETE FROM account_balance_history WHERE account_id IN
           (SELECT id FROM accounts WHERE profile_id ${placeholders.sql})`
        ).bind(placeholders.param),
        DB.prepare(
          `DELETE FROM transaction_tags WHERE transaction_id IN
           (SELECT id FROM transactions WHERE profile_id ${placeholders.sql})`
        ).bind(placeholders.param),
        DB.prepare(
          `DELETE FROM loan_rate_periods WHERE loan_id IN
           (SELECT id FROM loans WHERE profile_id ${placeholders.sql})`
        ).bind(placeholders.param),
        DB.prepare(
          `DELETE FROM loan_prepayments WHERE loan_id IN
           (SELECT id FROM loans WHERE profile_id ${placeholders.sql})`
        ).bind(placeholders.param),
        DB.prepare(
          `DELETE FROM loan_insurances WHERE loan_id IN
           (SELECT id FROM loans WHERE profile_id ${placeholders.sql})`
        ).bind(placeholders.param),
        DB.prepare(
          `DELETE FROM loan_fees WHERE loan_id IN
           (SELECT id FROM loans WHERE profile_id ${placeholders.sql})`
        ).bind(placeholders.param),
        // A transfer half in someone else's profile loses its partner here. The restored rows
        // carry fresh group ids (or none), so this reaches only halves outside this account.
        unlinkTransferHalvesOutside(DB, oldProfileIds)
      );
      for (const table of PROFILE_TABLES) {
        finalStatements.push(
          DB.prepare(`DELETE FROM ${table} WHERE profile_id ${placeholders.sql}`).bind(
            placeholders.param
          )
        );
      }
      finalStatements.push(
        DB.prepare(`DELETE FROM profiles WHERE id ${placeholders.sql}`).bind(placeholders.param)
      );
    }
    // An API token acts on its default profile, and every profile gets a new id here: the token
    // follows its profile by name. One whose name the file does not have keeps the old id, which
    // names nothing now, and its calls are refused until they name a profile (mcp/rpc.ts).
    replacedBy.forEach((old, index) => {
      if (old === undefined) return;
      finalStatements.push(
        DB.prepare(
          'UPDATE api_tokens SET default_profile_id = ? WHERE user_id = ? AND default_profile_id = ?'
        ).bind(stagedProfileIds[index], userId, old.id)
      );
    });
    finalStatements.push(DB.prepare('DELETE FROM custom_reports WHERE user_id = ?').bind(userId));
    for (let index = 0; index < data.profiles.length; index++) {
      finalStatements.push(
        DB.prepare(
          'UPDATE profiles SET user_id = ?, name = ? WHERE id = ? AND user_id IS NULL'
        ).bind(userId, String(data.profiles[index]!.name).trim(), stagedProfileIds[index])
      );
    }
    // The file of an account shares a profile as it was shared then.
    data.profiles.forEach((profile, index) => {
      const sharing = fromBrowser ? null : sharingOf(profile);
      if (sharing === null) return;
      sharingStatementOf.set(index, finalStatements.length);
      finalStatements.push(
        DB.prepare(
          `UPDATE profiles SET visibility = ?, household_id = ?
            WHERE id = ? AND user_id = ?
              AND EXISTS (
                SELECT 1 FROM household_members hm JOIN households h ON h.id = hm.household_id
                 WHERE hm.household_id = ? AND hm.user_id = ?
              )`
        ).bind(
          sharing.visibility,
          sharing.householdId,
          stagedProfileIds[index],
          userId,
          sharing.householdId,
          userId
        )
      );
    });
    finalStatements.push(...(await userStateStatements(DB, userId, data.userState)));
    for (const report of data.customReports) {
      finalStatements.push(
        await prepareInsert(DB, 'custom_reports', { ...report, user_id: userId })
      );
    }
    const finalResults = await swapIn(DB, finalStatements, stagedProfileIds);
    // Which profiles are shared again: the batch's own answers say, and without them the rows do.
    const sharedNow = finalResults === null ? await sharedAmong(DB, stagedProfileIds) : null;
    // A browser's file is named by what the account shared until now: nobody needs to hear that a
    // profile they made private themselves is private.
    const madePrivate = data.profiles.flatMap((profile, index) => {
      if (!isShared((fromBrowser ? replacedBy[index] : undefined) ?? profile)) return [];
      const statement = sharingStatementOf.get(index);
      const shared =
        sharedNow?.has(stagedProfileIds[index]!) ??
        (statement !== undefined && (finalResults?.[statement]?.meta.changes ?? 0) > 0);
      return shared ? [] : [String(profile.name).trim()];
    });

    if (env.RECEIPTS) {
      const oldKeys = oldReceiptKeys.map((row) => row.storage_path).filter(Boolean);
      for (let offset = 0; offset < oldKeys.length; offset += 1000) {
        await env.RECEIPTS.delete(oldKeys.slice(offset, offset + 1000)).catch((error: unknown) => {
          console.error('Old receipt cleanup after restore failed:', error);
        });
      }
    }

    return {
      profiles_restored: stagedProfileIds.length,
      rows_restored: rowsRestored,
      first_profile_id: stagedProfileIds[0]!,
      profile_ids: stagedProfileIds,
      profiles_made_private: madePrivate,
      receipts_without_file: receiptsWithoutFile,
      accounts_relabelled: data.accountsRelabelled,
    };
  } catch (error) {
    const left = await clearStaged(DB, stagedProfileIds).catch((cleanupError: unknown) => {
      console.error('Staged profile cleanup after failed restore failed:', cleanupError);
      return null;
    });
    // The files go only with the profiles they were staged for: once swapped in, or as long as
    // nobody can say, they may be the account's.
    if (left === 0 && env.RECEIPTS && stagedReceiptKeys.length > 0) {
      await env.RECEIPTS.delete(stagedReceiptKeys).catch((cleanupError: unknown) => {
        console.error('Staged receipt cleanup after failed restore failed:', cleanupError);
      });
    }
    throw error;
  }
}
