/**
 * Account-synced bank-import rules specification, validation, merging, CSV codecs, and dry-run
 * testing. Pure TypeScript shared by the Cloudflare Worker, MCP server, and SolidJS frontend.
 *
 * A user's stored spec defaults to `mode: 'extend'`, layering personal rules on top of the
 * selected built-in group (`croatian` or `worldwide`) so upstream built-in improvements keep
 * flowing in without overwriting personal mappings.
 *
 * Four optional parts tell an import how to read its rows, so a person's conventions live in their
 * rule set and not in code: `nameRoles` (what a Category or Means of Payment value is, as Map
 * columns asks it: an account, an income or expense category, or a category excluded from totals),
 * `accountTypes` (the type of an account the import creates), `handling` (shared/importPlan.ts
 * ImportHandling) and `subAccountPhrases` (a bank's wording for a move between its own pockets,
 * vaults and wallets, on top of each bank's defaults: shared/bankImport/subAccounts.ts). A rule
 * file from before them loads unchanged. A write that does not send a part keeps the stored one,
 * so the rules editor, which shows keyword rules only, never drops them (keepUnsentPlannerRules).
 */
import { ACCOUNT_TYPES, readAccountType } from '../accountSchema';
import { asRecord } from '../fieldReaders';
import {
  IMPORT_HANDLING_CHOICES,
  IMPORT_HANDLING_SETTINGS,
  readImportHandling,
  readImportHandlingSetting,
} from '../importPlan';
import { MAX_LINK_WINDOW_DAYS } from '../transferLinks';
import type { AccountType } from '../accountSchema';
import type { ImportValueType } from '../importCategoryTypes';
import type { ImportHandling } from '../importPlan';
import type { Checked, FieldErrors } from '../refusal';
import {
  DEFAULT_RULE_GROUP_ID,
  keywordKey,
  matchedKeyword,
  matchRule,
  readKeyword,
  RULE_GROUPS,
  ruleCategory,
  rulesForGroup,
} from './categoryRules';
import { splitDelimited } from './parse';
import {
  MAX_SUB_ACCOUNT_PHRASE_LEN,
  MAX_SUB_ACCOUNT_PHRASES,
  readSubAccountPhrase,
  subAccountMatcher,
} from './subAccounts';
import { DEFAULT_TRANSFER_RULES } from './transferRules';
import type { CategoryRule, CategoryRuleSet, TransferRuleSet } from './types';

export const BANK_IMPORT_RULES_SCHEMA = 'token-circles/bank-import-rules/v1' as const;
export const BANK_IMPORT_RULES_VERSION = 1 as const;
export const BANK_IMPORT_RULES_MODES = ['extend', 'replace'] as const;
export type BankImportRulesMode = (typeof BANK_IMPORT_RULES_MODES)[number];
export type BankImportRulesStrategy = 'merge' | 'replace';

export const MAX_CATEGORY_RULES = 500;
export const MAX_KEYWORDS_PER_RULE = 300;
export const MAX_OWN_ACCOUNTS = 100;
export const MAX_TRANSFER_KEYWORDS = 200;
export const MAX_COUNTERPARTS = 300;
export const MAX_CATEGORY_NAME_LEN = 120;
export const MAX_KEYWORD_LEN = 200;
export const MAX_NOTES_LEN = 1000;
export const MAX_NAME_ROLES = 500;
export const MAX_ACCOUNT_TYPES = 100;

/**
 * The roles a rule set gives names: the choices Map columns offers for a value. `excluded` keeps a
 * category out of totals: its rows keep their type and file under it, and a category the import
 * makes for it gets "Exclude from totals & charts" on (shared/importPlan.ts).
 */
export const NAME_ROLES: readonly ImportValueType[] = [
  'account',
  'income',
  'expense',
  'excluded',
  'loan',
];

/** The parts of a rule set a sheet import reads. Each is optional; an absent part changes nothing. */
export interface ImportPlannerRules {
  /** What a value in the Category or Means of Payment column is: an account, an income or an expense category. */
  nameRoles?: Record<string, ImportValueType>;
  /** The type an account the import creates gets, by the account's name. */
  accountTypes?: Record<string, AccountType>;
  /** How the rows a Type column does not describe are read. Unset settings take the defaults. */
  handling?: Partial<ImportHandling>;
  /**
   * The starts of descriptions that mean a move between a bank's own accounts, pockets, vaults
   * or wallets, on top of each bank's defaults (shared/bankImport/subAccounts.ts). They apply to
   * every row of every import, whatever its bank.
   */
  subAccountPhrases?: string[];
}

export const PLANNER_RULE_PARTS = [
  'nameRoles',
  'accountTypes',
  'handling',
  'subAccountPhrases',
] as const;

export interface BankImportRulesSpec extends ImportPlannerRules {
  version: 1;
  mode: BankImportRulesMode;
  baseGroup: string;
  notes?: string;
  categoryRules: CategoryRuleSet;
  transferRules: TransferRuleSet;
}

export interface BankImportRulesExport extends BankImportRulesSpec {
  $schema: typeof BANK_IMPORT_RULES_SCHEMA;
}

export interface EffectiveBankImportRules {
  categoryRules: CategoryRuleSet;
  transferRules: TransferRuleSet;
}

export interface BankImportRulesDiff {
  addedCategories: string[];
  updatedCategories: string[];
  removedCategories: string[];
  addedKeywords: number;
  removedKeywords: number;
  addedCounterparts: number;
  addedOwnAccounts: number;
  addedTransferKeywords: number;
  /** Names whose role is new, changed or removed. */
  nameRolesChanged: number;
  /** Account names whose type is new, changed or removed. */
  accountTypesChanged: number;
  /** The handling settings whose value changes. */
  handlingChanged: string[];
  /** Sub-account phrases added or removed. */
  subAccountPhrasesChanged: number;
  modeChanged: boolean;
  baseGroupChanged: boolean;
  warnings: string[];
}

export interface RuleTestSample {
  description: string;
  counterparty?: string;
}

export interface RuleTestRowResult {
  description: string;
  counterparty?: string;
  before: string;
  after: string;
  changed: boolean;
  matchedKeywordBefore: string | null;
  matchedKeywordAfter: string | null;
  /** The category it gets after the change is one the candidate's nameRoles set to excluded. */
  excludedAfter: boolean;
  /**
   * The sub-account phrase its description starts with (the candidate's subAccountPhrases, then
   * the bank's defaults the test was given), or null: such a row is a move inside the bank, not
   * income or spending.
   */
  subAccountPhrase: string | null;
}

export interface RuleTestSummary {
  total: number;
  matchedBefore: number;
  matchedAfter: number;
  changed: number;
  newlyMatched: number;
  recategorized: number;
  unmatchedAfter: number;
  /** Rows whose category after the change is excluded from totals. */
  excludedAfter: number;
  /** Rows that read as moves inside a bank. */
  subAccountMoves: number;
}

export interface RuleTestOutcome {
  results: RuleTestRowResult[];
  summary: RuleTestSummary;
  warnings: string[];
}

export const BANK_IMPORT_RULES_MESSAGES = {
  body: 'Send the bank import rules as a JSON object.',
  version: 'Only rules version 1 is supported.',
  mode: 'Choose mode "extend" or "replace".',
  baseGroup: `Choose a supported base group: ${RULE_GROUPS.map((g) => g.id).join(', ')}.`,
  notes: `Keep notes to ${MAX_NOTES_LEN} characters or fewer.`,
  categoryRules: 'Send categoryRules as a list of { category, keywords } rules.',
  tooManyRules: `Keep categoryRules to ${MAX_CATEGORY_RULES} rules or fewer.`,
  category: `Give each rule a category name (1 to ${MAX_CATEGORY_NAME_LEN} characters).`,
  formerly: 'Send formerly as a list of previous category names.',
  keywords: `Give each rule 1 to ${MAX_KEYWORDS_PER_RULE} non-empty keywords.`,
  keyword: `Keep each keyword between 1 and ${MAX_KEYWORD_LEN} characters.`,
  transferRules: 'Send transferRules as an object with ownAccounts, keywords, and counterparts.',
  ownAccounts: `Send up to ${MAX_OWN_ACCOUNTS} non-empty account names in transferRules.ownAccounts.`,
  transferKeywords: `Send up to ${MAX_TRANSFER_KEYWORDS} non-empty keywords in transferRules.keywords.`,
  counterparts: `Send up to ${MAX_COUNTERPARTS} signature-to-account mappings in transferRules.counterparts.`,
  strategy: 'Choose strategy "merge" or "replace".',
  csvEmpty: 'Provide at least one category,keyword row in the CSV.',
  csvRow:
    'Each CSV row needs a category and a keyword (category,keyword), or a category and a role (category,,role).',
  csvRole:
    'Set the role column to "account", "income", "expense", "excluded" or "loan", or leave it empty.',
  nameRoles: `Send nameRoles as an object of up to ${MAX_NAME_ROLES} names, each set to "account", "income", "expense", "excluded" or "loan".`,
  nameRole: 'Set each name in nameRoles to "account", "income", "expense", "excluded" or "loan".',
  accountTypes: `Send accountTypes as an object of up to ${MAX_ACCOUNT_TYPES} account names, each set to an account type.`,
  accountType: `Set each account in accountTypes to one of: ${ACCOUNT_TYPES.join(', ')}.`,
  handling: `Send handling as an object with any of: ${IMPORT_HANDLING_SETTINGS.join(', ')}.`,
  windowDays: (setting: string) =>
    `Set handling.${setting} to a whole number of days from 0 to ${MAX_LINK_WINDOW_DAYS}.`,
  autoLinkFrom:
    'Set handling.autoLinkFrom to a day as YYYY-MM-DD, or to an empty value so every pair may link on its own.',
  subAccountPhrases: `Send subAccountPhrases as a list of up to ${MAX_SUB_ACCOUNT_PHRASES} phrases.`,
  subAccountPhrase: `Write each phrase as the start of the bank's own wording, such as "To pocket", in ${MAX_SUB_ACCOUNT_PHRASE_LEN} characters or fewer: some words of it, with <CCY> for a currency code and <name> for a sub-account's name (twice at most).`,
} as const;

const M = BANK_IMPORT_RULES_MESSAGES;

/**
 * The refusal for a handling setting given a value it does not take. `keep-one`, the setting
 * before linking, is still read (as `link`) but no longer offered.
 */
function handlingChoiceMessage(setting: string, choices: readonly string[]): string {
  const offered = choices.filter((choice) => choice !== 'keep-one');
  return `Choose ${offered.map((choice) => `"${choice}"`).join(' or ')} for handling.${setting}.`;
}

const VALID_GROUP_IDS = new Set(RULE_GROUPS.map((g) => g.id));
const fold = (value: string): string => value.trim().toLowerCase();

function dedupeStrings(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

function cloneRule(rule: CategoryRule): CategoryRule {
  return {
    category: rule.category,
    ...(rule.formerly && rule.formerly.length > 0 ? { formerly: [...rule.formerly] } : {}),
    keywords: [...rule.keywords],
  };
}

function formerlySignature(formerly?: readonly string[]): string {
  if (!formerly || formerly.length === 0) return '';
  return formerly.map(fold).filter(Boolean).sort().join('\x00');
}

function ruleIdentity(rule: CategoryRule): string {
  return `${fold(rule.category)}\x01${formerlySignature(rule.formerly)}`;
}

/** The parts of a spec that hold something, copied. An empty part is left out. */
export function plannerRulesOf(spec: ImportPlannerRules): ImportPlannerRules {
  const out: ImportPlannerRules = {};
  if (spec.nameRoles && Object.keys(spec.nameRoles).length > 0) {
    out.nameRoles = { ...spec.nameRoles };
  }
  if (spec.accountTypes && Object.keys(spec.accountTypes).length > 0) {
    out.accountTypes = { ...spec.accountTypes };
  }
  if (spec.handling && Object.keys(spec.handling).length > 0) {
    out.handling = { ...spec.handling };
  }
  if (spec.subAccountPhrases && spec.subAccountPhrases.length > 0) {
    out.subAccountPhrases = [...spec.subAccountPhrases];
  }
  return out;
}

/** The parts as the D1 column `bank_import_rules.planner_rules_json` stores them (migration 0044). */
export function plannerRulesJson(spec: ImportPlannerRules): string {
  return JSON.stringify(plannerRulesOf(spec));
}

/**
 * The parts a stored row holds, for checkBankImportRulesSpec to read: a backup row's own fields,
 * or else the D1 column `planner_rules_json`. An unreadable column holds none.
 */
export function storedPlannerRules(
  row: Readonly<Record<string, unknown>>
): Record<string, unknown> {
  let column: Record<string, unknown> = {};
  const raw = row.planner_rules_json;
  if (typeof raw === 'string' && raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        column = parsed as Record<string, unknown>;
      }
    } catch {
      column = {};
    }
  } else if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    column = raw as Record<string, unknown>;
  }
  const out: Record<string, unknown> = {};
  for (const part of PLANNER_RULE_PARTS) {
    const value = row[part] !== undefined ? row[part] : column[part];
    if (value !== undefined) out[part] = value;
  }
  return out;
}

/** `spec` with its parts replaced by `parts`, empty ones left out. */
function withPlannerRules(
  spec: BankImportRulesSpec,
  parts: ImportPlannerRules
): BankImportRulesSpec {
  const { nameRoles: _n, accountTypes: _a, handling: _h, subAccountPhrases: _s, ...rest } = spec;
  return { ...rest, ...plannerRulesOf(parts) };
}

/**
 * `incoming`, with each part it does not send taken from `stored`. A part it sends replaces the
 * stored one, and an empty part clears it. The rules editor saves keyword rules only, so its save
 * keeps the names, account types and handling a rule file or the MCP set.
 */
export function keepUnsentPlannerRules(
  stored: BankImportRulesSpec,
  incoming: BankImportRulesSpec
): BankImportRulesSpec {
  const parts: ImportPlannerRules = {};
  for (const part of PLANNER_RULE_PARTS) {
    const value = incoming[part] !== undefined ? incoming[part] : stored[part];
    if (value !== undefined) Object.assign(parts, { [part]: value });
  }
  return withPlannerRules(incoming, parts);
}

/**
 * Name-keyed values merged without case or surrounding spaces, as the import matches names:
 * `base` in its order, each name `over` gives taking `over`'s spelling and value, then the names
 * only `over` has.
 */
function mergeByName<T>(
  base: Readonly<Record<string, T>> | undefined,
  over: Readonly<Record<string, T>> | undefined
): Record<string, T> {
  const overByKey = new Map<string, [string, T]>();
  for (const [name, value] of Object.entries(over ?? {})) {
    if (!overByKey.has(fold(name))) overByKey.set(fold(name), [name, value]);
  }
  const out: Record<string, T> = {};
  const done = new Set<string>();
  for (const [name, value] of Object.entries(base ?? {})) {
    const key = fold(name);
    if (done.has(key)) continue;
    done.add(key);
    const given = overByKey.get(key);
    if (given) out[given[0]] = given[1];
    else out[name] = value;
  }
  for (const [key, [name, value]] of overByKey) {
    if (!done.has(key)) out[name] = value;
  }
  return out;
}

/** How many entries of two lists differ, without case: added or removed. */
function listChanged(before: readonly string[] | undefined, after: readonly string[] | undefined) {
  const a = new Set((before ?? []).map(fold));
  const b = new Set((after ?? []).map(fold));
  let changed = 0;
  for (const key of b) if (!a.has(key)) changed++;
  for (const key of a) if (!b.has(key)) changed++;
  return changed;
}

/** How many names differ between two name-keyed maps: added, removed or given another value. */
function namesChanged<T>(
  before: Readonly<Record<string, T>> | undefined,
  after: Readonly<Record<string, T>> | undefined
): number {
  const byKey = (map: Readonly<Record<string, T>> | undefined) =>
    new Map(Object.entries(map ?? {}).map(([name, value]) => [fold(name), value]));
  const a = byKey(before);
  const b = byKey(after);
  let changed = 0;
  for (const [key, value] of b) if (a.get(key) !== value) changed++;
  for (const key of a.keys()) if (!b.has(key)) changed++;
  return changed;
}

/**
 * Read one name-keyed part (nameRoles or accountTypes). Names are trimmed and matched without
 * case; the first spelling of a name is kept. Each name whose value `read` refuses is named.
 */
function readNamePart<T extends string>(
  value: unknown,
  part: 'nameRoles' | 'accountTypes',
  max: number,
  read: (raw: unknown) => T | null,
  fields: FieldErrors
): Record<string, T> | undefined {
  const shapeMessage = part === 'nameRoles' ? M.nameRoles : M.accountTypes;
  const valueMessage = part === 'nameRoles' ? M.nameRole : M.accountType;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    fields[part] = shapeMessage;
    return undefined;
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > max) {
    fields[part] = shapeMessage;
    return undefined;
  }
  const out: Record<string, T> = {};
  const seen = new Set<string>();
  for (const [rawName, rawValue] of entries) {
    const name = rawName.trim();
    if (!name || name.length > MAX_CATEGORY_NAME_LEN) {
      fields[part] = shapeMessage;
      continue;
    }
    const given = read(rawValue);
    if (given === null) {
      fields[`${part}.${name}`] = valueMessage;
      continue;
    }
    if (seen.has(fold(name))) continue;
    seen.add(fold(name));
    out[name] = given;
  }
  return out;
}

const readNameRole = (raw: unknown): ImportValueType | null => {
  const role = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return (NAME_ROLES as readonly string[]).includes(role) ? (role as ImportValueType) : null;
};

// A blank type is refused here, where an account writer reads it as giro: a rule file that names
// an account says what it is.
const readRuleAccountType = (raw: unknown): AccountType | null =>
  typeof raw === 'string' && raw.trim() ? readAccountType(raw) : null;

/** Read the handling part: known settings with a value they take, each other one named. */
function readHandlingPart(
  value: unknown,
  fields: FieldErrors
): Partial<ImportHandling> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    fields.handling = M.handling;
    return undefined;
  }
  const out: Record<string, unknown> = {};
  for (const [setting, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!(IMPORT_HANDLING_SETTINGS as readonly string[]).includes(setting)) {
      fields[`handling.${setting}`] = M.handling;
      continue;
    }
    const read = readImportHandlingSetting(setting, raw);
    if (read === undefined) {
      fields[`handling.${setting}`] =
        setting === 'linkWindowDays' || setting === 'reviewWindowDays'
          ? M.windowDays(setting)
          : setting === 'autoLinkFrom'
            ? M.autoLinkFrom
            : handlingChoiceMessage(
                setting,
                IMPORT_HANDLING_CHOICES[setting as keyof typeof IMPORT_HANDLING_CHOICES]
              );
      continue;
    }
    out[setting] = read;
  }
  return out as Partial<ImportHandling>;
}

/** The parts a body sends, read. A part the body leaves out stays out (keepUnsentPlannerRules). */
function readPlannerParts(raw: Record<string, unknown>, fields: FieldErrors): ImportPlannerRules {
  const parts: ImportPlannerRules = {};
  if (raw.nameRoles !== undefined) {
    const nameRoles = readNamePart(
      raw.nameRoles,
      'nameRoles',
      MAX_NAME_ROLES,
      readNameRole,
      fields
    );
    if (nameRoles) parts.nameRoles = nameRoles;
  }
  if (raw.accountTypes !== undefined) {
    const accountTypes = readNamePart(
      raw.accountTypes,
      'accountTypes',
      MAX_ACCOUNT_TYPES,
      readRuleAccountType,
      fields
    );
    if (accountTypes) parts.accountTypes = accountTypes;
  }
  if (raw.handling !== undefined) {
    const handling = readHandlingPart(raw.handling, fields);
    if (handling) parts.handling = handling;
  }
  if (raw.subAccountPhrases !== undefined) {
    const phrases = readPhrasesPart(raw.subAccountPhrases, fields);
    if (phrases) parts.subAccountPhrases = phrases;
  }
  return parts;
}

/**
 * Read the sub-account phrases: each trimmed, with its spaces collapsed, kept once whatever its
 * case. Each phrase that cannot be used is named by its place in the list.
 */
function readPhrasesPart(value: unknown, fields: FieldErrors): string[] | undefined {
  if (!Array.isArray(value) || value.length > MAX_SUB_ACCOUNT_PHRASES) {
    fields.subAccountPhrases = M.subAccountPhrases;
    return undefined;
  }
  const out: string[] = [];
  value.forEach((raw, index) => {
    const phrase = readSubAccountPhrase(raw);
    if (phrase === null) fields[`subAccountPhrases.${index}`] = M.subAccountPhrase;
    else out.push(phrase);
  });
  return dedupeStrings(out);
}

/**
 * What a profile's rule set adds to one import: the account types and handling the request does
 * not set. The request wins for every name and setting it gives; its account types are passed on
 * as sent, for the planner to refuse a type it does not have. Both runtimes' import engines call
 * this, so a sheet comes in the same from the Import page, a Sync, the daily sync and the API.
 * `ruleRoles` is the rule set's nameRoles, for the planner to tell an account the person named
 * from a guessed one (shared/importPlan.ts ImportPlanOptions.ruleRoles), and `subAccountPhrases`
 * the rule set's own wording for moves inside a bank (ImportPlanOptions.subAccountPhrases).
 */
export function importOptionsWithRules(
  rules: ImportPlannerRules,
  request: { accountTypes?: unknown; handling?: unknown }
): {
  accountTypes: Record<string, unknown>;
  handling: Partial<ImportHandling>;
  ruleRoles: Record<string, ImportValueType>;
  subAccountPhrases: string[];
} {
  const given =
    request.accountTypes &&
    typeof request.accountTypes === 'object' &&
    !Array.isArray(request.accountTypes)
      ? (request.accountTypes as Record<string, unknown>)
      : {};
  return {
    accountTypes: mergeByName<unknown>(rules.accountTypes, given),
    handling: { ...(rules.handling ?? {}), ...readImportHandling(request.handling) },
    ruleRoles: { ...(rules.nameRoles ?? {}) },
    subAccountPhrases: [...(rules.subAccountPhrases ?? [])],
  };
}

/** Empty personal override spec layered cleanly on top of a built-in rule group. */
export function defaultBankImportRulesSpec(
  baseGroup: string = DEFAULT_RULE_GROUP_ID
): BankImportRulesSpec {
  const group = VALID_GROUP_IDS.has(baseGroup) ? baseGroup : DEFAULT_RULE_GROUP_ID;
  return {
    version: BANK_IMPORT_RULES_VERSION,
    mode: 'extend',
    baseGroup: group,
    categoryRules: [],
    transferRules: {
      ownAccounts: [],
      keywords: [],
      counterparts: {},
    },
  };
}

/** Format a spec as a versioned export document ready for download or sharing. */
export function exportBankImportRulesJson(spec: BankImportRulesSpec): BankImportRulesExport {
  return {
    $schema: BANK_IMPORT_RULES_SCHEMA,
    version: BANK_IMPORT_RULES_VERSION,
    mode: spec.mode,
    baseGroup: spec.baseGroup,
    ...(spec.notes ? { notes: spec.notes } : {}),
    categoryRules: spec.categoryRules.map(cloneRule),
    transferRules: {
      ownAccounts: [...spec.transferRules.ownAccounts],
      keywords: [...spec.transferRules.keywords],
      counterparts: { ...spec.transferRules.counterparts },
    },
    ...plannerRulesOf(spec),
  };
}

/** Validate and normalize a bank-import rules specification from REST, MCP, or file upload. */
export function checkBankImportRulesSpec(body: unknown): Checked<BankImportRulesSpec> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, fields: { body: M.body } };
  }
  const raw = asRecord(body);
  const fields: FieldErrors = {};

  if (raw.version !== undefined && raw.version !== BANK_IMPORT_RULES_VERSION) {
    fields.version = M.version;
  }

  let mode: BankImportRulesMode = 'extend';
  if (raw.mode !== undefined) {
    if (raw.mode === 'extend' || raw.mode === 'replace') mode = raw.mode;
    else fields.mode = M.mode;
  }

  let baseGroup: string = DEFAULT_RULE_GROUP_ID;
  if (raw.baseGroup !== undefined) {
    const candidate = typeof raw.baseGroup === 'string' ? raw.baseGroup.trim().toLowerCase() : '';
    if (VALID_GROUP_IDS.has(candidate)) baseGroup = candidate;
    else fields.baseGroup = M.baseGroup;
  }

  let notes: string | undefined;
  if (raw.notes !== undefined && raw.notes !== null) {
    if (typeof raw.notes !== 'string' || raw.notes.trim().length > MAX_NOTES_LEN) {
      fields.notes = M.notes;
    } else {
      const trimmed = raw.notes.trim();
      if (trimmed) notes = trimmed;
    }
  }

  const categoryRules: CategoryRuleSet = [];
  if (raw.categoryRules !== undefined) {
    if (!Array.isArray(raw.categoryRules)) {
      fields.categoryRules = M.categoryRules;
    } else if (raw.categoryRules.length > MAX_CATEGORY_RULES) {
      fields.categoryRules = M.tooManyRules;
    } else {
      raw.categoryRules.forEach((entry, index) => {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
          fields[`categoryRules.${index}`] = M.categoryRules;
          return;
        }
        const row = entry as Record<string, unknown>;
        const category = typeof row.category === 'string' ? row.category.trim() : '';
        if (!category || category.length > MAX_CATEGORY_NAME_LEN) {
          fields[`categoryRules.${index}.category`] = M.category;
        }

        let formerly: string[] | undefined;
        if (row.formerly !== undefined) {
          if (
            !Array.isArray(row.formerly) ||
            row.formerly.length > 20 ||
            row.formerly.some(
              (name) =>
                typeof name !== 'string' ||
                !name.trim() ||
                name.trim().length > MAX_CATEGORY_NAME_LEN
            )
          ) {
            fields[`categoryRules.${index}.formerly`] = M.formerly;
          } else {
            const clean = dedupeStrings(row.formerly as string[]);
            if (clean.length > 0) formerly = clean;
          }
        }

        if (
          !Array.isArray(row.keywords) ||
          row.keywords.length === 0 ||
          row.keywords.length > MAX_KEYWORDS_PER_RULE
        ) {
          fields[`categoryRules.${index}.keywords`] = M.keywords;
          return;
        }
        const cleanedKeywords: string[] = [];
        let badKeyword = false;
        for (const kw of row.keywords) {
          if (typeof kw !== 'string') {
            badKeyword = true;
            break;
          }
          const trimmed = kw.trim();
          if (!trimmed || trimmed.length > MAX_KEYWORD_LEN) {
            badKeyword = true;
            break;
          }
          cleanedKeywords.push(trimmed);
        }
        if (badKeyword) {
          fields[`categoryRules.${index}.keywords`] = M.keyword;
          return;
        }
        const deduped = dedupeStrings(cleanedKeywords);
        if (deduped.length === 0) {
          fields[`categoryRules.${index}.keywords`] = M.keywords;
          return;
        }
        if (category && category.length <= MAX_CATEGORY_NAME_LEN) {
          categoryRules.push({
            category,
            ...(formerly ? { formerly } : {}),
            keywords: deduped,
          });
        }
      });
    }
  }

  const transferRules: TransferRuleSet = {
    ownAccounts: [],
    keywords: [],
    counterparts: {},
  };
  if (raw.transferRules !== undefined) {
    if (
      !raw.transferRules ||
      typeof raw.transferRules !== 'object' ||
      Array.isArray(raw.transferRules)
    ) {
      fields.transferRules = M.transferRules;
    } else {
      const tr = raw.transferRules as Record<string, unknown>;
      if (tr.ownAccounts !== undefined) {
        if (
          !Array.isArray(tr.ownAccounts) ||
          tr.ownAccounts.length > MAX_OWN_ACCOUNTS ||
          tr.ownAccounts.some(
            (a) => typeof a !== 'string' || !a.trim() || a.trim().length > MAX_CATEGORY_NAME_LEN
          )
        ) {
          fields['transferRules.ownAccounts'] = M.ownAccounts;
        } else {
          transferRules.ownAccounts = dedupeStrings(tr.ownAccounts as string[]);
        }
      }
      if (tr.keywords !== undefined) {
        if (
          !Array.isArray(tr.keywords) ||
          tr.keywords.length > MAX_TRANSFER_KEYWORDS ||
          tr.keywords.some(
            (k) => typeof k !== 'string' || !k.trim() || k.trim().length > MAX_CATEGORY_NAME_LEN
          )
        ) {
          fields['transferRules.keywords'] = M.transferKeywords;
        } else {
          transferRules.keywords = dedupeStrings(tr.keywords as string[]);
        }
      }
      if (tr.counterparts !== undefined) {
        if (
          !tr.counterparts ||
          typeof tr.counterparts !== 'object' ||
          Array.isArray(tr.counterparts)
        ) {
          fields['transferRules.counterparts'] = M.counterparts;
        } else {
          const entries = Object.entries(tr.counterparts as Record<string, unknown>);
          if (entries.length > MAX_COUNTERPARTS) {
            fields['transferRules.counterparts'] = M.counterparts;
          } else {
            const cleanCounterparts: Record<string, string> = {};
            for (const [sigRaw, acctRaw] of entries) {
              const sig = sigRaw.trim().toLowerCase();
              const acct = typeof acctRaw === 'string' ? acctRaw.trim() : '';
              if (
                !sig ||
                sig.length > MAX_CATEGORY_NAME_LEN ||
                !acct ||
                acct.length > MAX_CATEGORY_NAME_LEN
              ) {
                fields['transferRules.counterparts'] = M.counterparts;
                break;
              }
              cleanCounterparts[sig] = acct;
            }
            transferRules.counterparts = cleanCounterparts;
          }
        }
      }
    }
  }

  const plannerRules = readPlannerParts(raw, fields);

  if (Object.keys(fields).length > 0) return { ok: false, fields };
  return {
    ok: true,
    value: {
      version: BANK_IMPORT_RULES_VERSION,
      mode,
      baseGroup,
      ...(notes ? { notes } : {}),
      categoryRules,
      transferRules,
      ...plannerRules,
    },
  };
}

/**
 * Resolve a stored spec into the effective category and transfer rules executed by the bank
 * import pipeline.
 *
 * In `extend` mode:
 * - Personal keywords override identical keywords in built-in rules (so moving a built-in merchant
 *   like "playstation" or "dopunskog" to another personal category always wins).
 * - Personal rules matching a built-in rule by `(category, formerly)` append keywords without
 *   collapsing distinct built-in rules that share a display name (such as Croatian Fuel
 *   `formerly: ['Car (Gas)']` vs Transit `formerly: ['Transport']`).
 * - Brand-new personal rules sit ahead of built-in rules so personal rules win exact-length ties.
 * - Transfer keywords union `DEFAULT_TRANSFER_RULES.keywords` with any personal keywords.
 */
export function resolveEffectiveRules(
  spec: BankImportRulesSpec,
  builtInRules?: CategoryRuleSet
): EffectiveBankImportRules {
  if (spec.mode === 'replace') {
    return {
      categoryRules: spec.categoryRules.map(cloneRule),
      transferRules: {
        ownAccounts: [...spec.transferRules.ownAccounts],
        keywords: [...spec.transferRules.keywords],
        counterparts: { ...spec.transferRules.counterparts },
      },
    };
  }

  // `builtInRules` stands in for the group's built-in rules: what the spec gave under an earlier
  // version's (features/import/importFlow.ts asks so of a device's stored copy).
  const baseRules = (builtInRules ?? rulesForGroup(spec.baseGroup)).map(cloneRule);

  // Track every keyword claimed by the user's personal rules so built-in rules yield identical
  // keywords to the user's chosen category.
  // Keywords the matcher reads alike are one keyword here (keywordKey): a personal 'spar' takes
  // the built-in 'spar]' with it.
  const personalKeywords = new Set<string>();
  for (const rule of spec.categoryRules) {
    for (const kw of rule.keywords) {
      const k = keywordKey(kw);
      if (k) personalKeywords.add(k);
    }
  }

  // Strip overridden keywords from built-in rules first; matching personal rules below re-add
  // them onto the user's intended rule.
  for (const base of baseRules) {
    base.keywords = base.keywords.filter((kw) => !personalKeywords.has(keywordKey(kw)));
  }

  const addedPersonalRules: CategoryRule[] = [];

  for (const personal of spec.categoryRules) {
    const targetCategory = fold(personal.category);
    const personalFormers = new Set((personal.formerly ?? []).map(fold).filter(Boolean));
    const sameCategoryIndices = baseRules
      .map((rule, index) => (fold(rule.category) === targetCategory ? index : -1))
      .filter((index) => index >= 0);

    let matchIndex = -1;
    if (personalFormers.size > 0) {
      matchIndex =
        sameCategoryIndices.find((idx) =>
          (baseRules[idx]!.formerly ?? []).some((former) => personalFormers.has(fold(former)))
        ) ?? -1;
    }
    if (matchIndex === -1 && sameCategoryIndices.length === 1 && personalFormers.size === 0) {
      matchIndex = sameCategoryIndices[0]!;
    }

    if (matchIndex >= 0) {
      const target = baseRules[matchIndex]!;
      target.keywords = dedupeStrings([...target.keywords, ...personal.keywords]);
      if (personal.formerly && personal.formerly.length > 0) {
        target.formerly = dedupeStrings([...(target.formerly ?? []), ...personal.formerly]);
      }
    } else {
      addedPersonalRules.push(cloneRule(personal));
    }
  }

  const mergedCategoryRules = [
    ...addedPersonalRules,
    ...baseRules.filter((rule) => rule.keywords.length > 0),
  ];

  const effectiveTransferRules: TransferRuleSet = {
    ownAccounts: dedupeStrings([
      ...DEFAULT_TRANSFER_RULES.ownAccounts,
      ...spec.transferRules.ownAccounts,
    ]),
    keywords: dedupeStrings([...DEFAULT_TRANSFER_RULES.keywords, ...spec.transferRules.keywords]),
    counterparts: {
      ...DEFAULT_TRANSFER_RULES.counterparts,
      ...spec.transferRules.counterparts,
    },
  };

  return {
    categoryRules: mergedCategoryRules,
    transferRules: effectiveTransferRules,
  };
}

/**
 * Build the minimal personal rules spec from a full effective rule set edited in the UI.
 *
 * Preserves `mode: 'extend'` whenever no built-in keywords or transfer rules were deleted,
 * storing only personal additions and category reassignments so upstream built-in rule updates
 * continue flowing into the profile. Falls back to `mode: 'replace'` only when built-in entries
 * were explicitly deleted or when `preferredMode === 'replace'` is requested.
 */
export function buildPersonalRulesSpec(
  effectiveCategoryRules: CategoryRuleSet,
  effectiveTransferRules: TransferRuleSet,
  baseGroup: string = DEFAULT_RULE_GROUP_ID,
  preferredMode?: BankImportRulesMode
): BankImportRulesSpec {
  const group = VALID_GROUP_IDS.has(baseGroup) ? baseGroup : DEFAULT_RULE_GROUP_ID;
  if (preferredMode === 'replace') {
    return {
      version: BANK_IMPORT_RULES_VERSION,
      mode: 'replace',
      baseGroup: group,
      categoryRules: effectiveCategoryRules.map(cloneRule),
      transferRules: {
        ownAccounts: dedupeStrings(effectiveTransferRules.ownAccounts),
        keywords: dedupeStrings(effectiveTransferRules.keywords),
        counterparts: { ...effectiveTransferRules.counterparts },
      },
    };
  }

  const baseCategories = rulesForGroup(group);
  const baseOwnerByKw = new Map<string, string>();
  const baseKeywords = new Set<string>();
  for (const rule of baseCategories) {
    const id = ruleIdentity(rule);
    for (const kw of rule.keywords) {
      const k = keywordKey(kw);
      if (k && !baseOwnerByKw.has(k)) {
        baseOwnerByKw.set(k, id);
        baseKeywords.add(k);
      }
    }
  }

  const effectiveKeywords = new Set<string>();
  for (const rule of effectiveCategoryRules) {
    for (const kw of rule.keywords) {
      const k = keywordKey(kw);
      if (k) effectiveKeywords.add(k);
    }
  }

  const deletedBuiltInCategoryKw = [...baseKeywords].some((k) => !effectiveKeywords.has(k));

  const baseOwnSet = new Set(DEFAULT_TRANSFER_RULES.ownAccounts.map(fold));
  const effOwnSet = new Set(effectiveTransferRules.ownAccounts.map(fold));
  const deletedBuiltInOwn = [...baseOwnSet].some((a) => !effOwnSet.has(a));

  const baseTrKwSet = new Set(DEFAULT_TRANSFER_RULES.keywords.map(fold));
  const effTrKwSet = new Set(effectiveTransferRules.keywords.map(fold));
  const deletedBuiltInTrKw = [...baseTrKwSet].some((k) => !effTrKwSet.has(k));

  const deletedBuiltInCounterpart = Object.keys(DEFAULT_TRANSFER_RULES.counterparts).some(
    (sig) => !Object.prototype.hasOwnProperty.call(effectiveTransferRules.counterparts, sig)
  );

  if (
    deletedBuiltInCategoryKw ||
    deletedBuiltInOwn ||
    deletedBuiltInTrKw ||
    deletedBuiltInCounterpart
  ) {
    return {
      version: BANK_IMPORT_RULES_VERSION,
      mode: 'replace',
      baseGroup: group,
      categoryRules: effectiveCategoryRules.map(cloneRule),
      transferRules: {
        ownAccounts: dedupeStrings(effectiveTransferRules.ownAccounts),
        keywords: dedupeStrings(effectiveTransferRules.keywords),
        counterparts: { ...effectiveTransferRules.counterparts },
      },
    };
  }

  const deltaCategoryRules: CategoryRuleSet = [];
  for (const rule of effectiveCategoryRules) {
    const id = ruleIdentity(rule);
    const personalKws = dedupeStrings(
      rule.keywords.filter((kw) => {
        const k = keywordKey(kw);
        return k && baseOwnerByKw.get(k) !== id;
      })
    );
    if (personalKws.length > 0) {
      deltaCategoryRules.push({
        category: rule.category,
        ...(rule.formerly && rule.formerly.length > 0 ? { formerly: [...rule.formerly] } : {}),
        keywords: personalKws,
      });
    }
  }

  const deltaOwnAccounts = dedupeStrings(
    effectiveTransferRules.ownAccounts.filter((a) => !baseOwnSet.has(fold(a)))
  );
  const deltaTrKeywords = dedupeStrings(
    effectiveTransferRules.keywords.filter((k) => !baseTrKwSet.has(fold(k)))
  );
  const deltaCounterparts: Record<string, string> = {};
  for (const [sig, acct] of Object.entries(effectiveTransferRules.counterparts)) {
    if (DEFAULT_TRANSFER_RULES.counterparts[sig] !== acct) {
      deltaCounterparts[sig] = acct;
    }
  }

  return {
    version: BANK_IMPORT_RULES_VERSION,
    mode: 'extend',
    baseGroup: group,
    categoryRules: deltaCategoryRules,
    transferRules: {
      ownAccounts: deltaOwnAccounts,
      keywords: deltaTrKeywords,
      counterparts: deltaCounterparts,
    },
  };
}

/** Collect actionable warnings for a rule set (short substring risks and cross-category dupes). */
export function collectRuleWarnings(categoryRules: CategoryRuleSet): string[] {
  const warnings: string[] = [];
  const keywordOwners = new Map<string, Set<string>>();
  const shortSeen = new Set<string>();

  for (const rule of categoryRules) {
    for (const kw of rule.keywords) {
      const k = keywordKey(kw);
      if (!k) continue;
      // A whole-word keyword matches no longer word, however short it is.
      const pattern = readKeyword(kw);
      const wholeWord = pattern.wordStart && pattern.wordEnd;
      if (!wholeWord && pattern.text.length <= 3 && !shortSeen.has(k)) {
        shortSeen.add(k);
        warnings.push(
          `Short keyword "${kw.trim()}" (${pattern.text.length} chars) may match inside unrelated descriptions.`
        );
      }
      let owners = keywordOwners.get(k);
      if (!owners) {
        owners = new Set<string>();
        keywordOwners.set(k, owners);
      }
      owners.add(rule.category);
    }
  }

  for (const [kw, owners] of keywordOwners) {
    if (owners.size > 1) {
      warnings.push(
        `Keyword "${kw}" appears in multiple categories (${[...owners].join(', ')}); earlier rule wins.`
      );
    }
  }

  return warnings;
}

function keywordSet(rules: CategoryRuleSet): Set<string> {
  const out = new Set<string>();
  for (const rule of rules) {
    for (const kw of rule.keywords) {
      const k = keywordKey(kw);
      if (k) out.add(`${ruleIdentity(rule)}\x02${k}`);
    }
  }
  return out;
}

/**
 * Merge or replace `current` with `incoming`, returning the normalized next spec plus a dry-run
 * diff summary suitable for UI preview and MCP responses.
 */
export function mergeBankImportRulesSpec(
  current: BankImportRulesSpec,
  incoming: BankImportRulesSpec,
  strategy: BankImportRulesStrategy = 'merge'
): { next: BankImportRulesSpec; diff: BankImportRulesDiff } {
  let next: BankImportRulesSpec;

  if (strategy === 'replace') {
    next = {
      version: BANK_IMPORT_RULES_VERSION,
      mode: incoming.mode,
      baseGroup: incoming.baseGroup,
      ...(incoming.notes ? { notes: incoming.notes } : {}),
      categoryRules: incoming.categoryRules.map(cloneRule),
      transferRules: {
        ownAccounts: [...incoming.transferRules.ownAccounts],
        keywords: [...incoming.transferRules.keywords],
        counterparts: { ...incoming.transferRules.counterparts },
      },
    };
  } else {
    const mergedRules = current.categoryRules.map(cloneRule);
    const byId = new Map<string, number>();
    mergedRules.forEach((rule, idx) => byId.set(ruleIdentity(rule), idx));

    // Reassign keywords explicitly moved by incoming to another rule so merges do not leave
    // stale duplicates behind.
    const incomingKeywordsByTarget = new Map<string, string>();
    for (const rule of incoming.categoryRules) {
      const id = ruleIdentity(rule);
      for (const kw of rule.keywords) {
        const k = keywordKey(kw);
        if (k) incomingKeywordsByTarget.set(k, id);
      }
    }
    for (const rule of mergedRules) {
      const id = ruleIdentity(rule);
      rule.keywords = rule.keywords.filter((kw) => {
        const target = incomingKeywordsByTarget.get(keywordKey(kw));
        return !target || target === id;
      });
    }

    for (const rule of incoming.categoryRules) {
      const id = ruleIdentity(rule);
      const existingIdx = byId.get(id);
      if (existingIdx !== undefined) {
        const existing = mergedRules[existingIdx]!;
        existing.keywords = dedupeStrings([...existing.keywords, ...rule.keywords]);
        if (rule.formerly && rule.formerly.length > 0) {
          existing.formerly = dedupeStrings([...(existing.formerly ?? []), ...rule.formerly]);
        }
      } else {
        byId.set(id, mergedRules.length);
        mergedRules.push(cloneRule(rule));
      }
    }

    next = {
      version: BANK_IMPORT_RULES_VERSION,
      mode: incoming.mode,
      baseGroup: incoming.baseGroup,
      ...((incoming.notes ?? current.notes) ? { notes: incoming.notes ?? current.notes } : {}),
      categoryRules: mergedRules.filter((rule) => rule.keywords.length > 0),
      transferRules: {
        ownAccounts: dedupeStrings([
          ...current.transferRules.ownAccounts,
          ...incoming.transferRules.ownAccounts,
        ]),
        keywords: dedupeStrings([
          ...current.transferRules.keywords,
          ...incoming.transferRules.keywords,
        ]),
        counterparts: {
          ...current.transferRules.counterparts,
          ...incoming.transferRules.counterparts,
        },
      },
    };
  }

  // The sheet parts: a part the file does not send stays as stored with either strategy. A sent
  // part replaces the stored one, or with merge, wins for the names and settings it gives.
  next = withPlannerRules(
    next,
    strategy === 'replace'
      ? keepUnsentPlannerRules(current, incoming)
      : {
          nameRoles:
            incoming.nameRoles === undefined
              ? current.nameRoles
              : mergeByName(current.nameRoles, incoming.nameRoles),
          accountTypes:
            incoming.accountTypes === undefined
              ? current.accountTypes
              : mergeByName(current.accountTypes, incoming.accountTypes),
          handling:
            incoming.handling === undefined
              ? current.handling
              : { ...(current.handling ?? {}), ...incoming.handling },
          subAccountPhrases:
            incoming.subAccountPhrases === undefined
              ? current.subAccountPhrases
              : dedupeStrings([
                  ...(current.subAccountPhrases ?? []),
                  ...incoming.subAccountPhrases,
                ]),
        }
  );
  const handlingChanged = IMPORT_HANDLING_SETTINGS.filter(
    (setting) =>
      current.handling?.[setting as keyof ImportHandling] !==
      next.handling?.[setting as keyof ImportHandling]
  );

  const beforeCats = new Map<string, CategoryRule>();
  for (const rule of current.categoryRules) beforeCats.set(ruleIdentity(rule), rule);
  const afterCats = new Map<string, CategoryRule>();
  for (const rule of next.categoryRules) afterCats.set(ruleIdentity(rule), rule);

  const addedCategories: string[] = [];
  const updatedCategories: string[] = [];
  const removedCategories: string[] = [];

  for (const [id, rule] of afterCats) {
    const prev = beforeCats.get(id);
    if (!prev) {
      addedCategories.push(rule.category);
    } else {
      const prevKws = new Set(prev.keywords.map(fold));
      const nextKws = new Set(rule.keywords.map(fold));
      const differs = prevKws.size !== nextKws.size || [...nextKws].some((k) => !prevKws.has(k));
      if (differs) updatedCategories.push(rule.category);
    }
  }
  for (const [id, rule] of beforeCats) {
    if (!afterCats.has(id)) removedCategories.push(rule.category);
  }

  const beforeKwSet = keywordSet(current.categoryRules);
  const afterKwSet = keywordSet(next.categoryRules);
  let addedKeywords = 0;
  let removedKeywords = 0;
  for (const k of afterKwSet) if (!beforeKwSet.has(k)) addedKeywords++;
  for (const k of beforeKwSet) if (!afterKwSet.has(k)) removedKeywords++;

  const beforeOwn = new Set(current.transferRules.ownAccounts.map(fold));
  const addedOwnAccounts = next.transferRules.ownAccounts.filter(
    (a) => !beforeOwn.has(fold(a))
  ).length;

  const beforeTrKw = new Set(current.transferRules.keywords.map(fold));
  const addedTransferKeywords = next.transferRules.keywords.filter(
    (k) => !beforeTrKw.has(fold(k))
  ).length;

  let addedCounterparts = 0;
  for (const [sig, acct] of Object.entries(next.transferRules.counterparts)) {
    if (current.transferRules.counterparts[sig] !== acct) addedCounterparts++;
  }

  const warnings = collectRuleWarnings(next.categoryRules);
  if (strategy === 'replace') {
    const removedCounterparts = Object.keys(current.transferRules.counterparts).filter(
      (sig) => !Object.prototype.hasOwnProperty.call(next.transferRules.counterparts, sig)
    ).length;
    if (removedCounterparts > 0) {
      warnings.push(
        `Replacing stored rules will remove ${removedCounterparts} existing transfer counterpart ${removedCounterparts === 1 ? 'mapping' : 'mappings'}.`
      );
    }
    const nextTrKw = new Set(next.transferRules.keywords.map(fold));
    const removedTrKw = current.transferRules.keywords.filter((k) => !nextTrKw.has(fold(k))).length;
    if (removedTrKw > 0) {
      warnings.push(
        `Replacing stored rules will remove ${removedTrKw} existing transfer ${removedTrKw === 1 ? 'keyword' : 'keywords'}.`
      );
    }
  }

  return {
    next,
    diff: {
      addedCategories,
      updatedCategories,
      removedCategories,
      addedKeywords,
      removedKeywords,
      addedCounterparts,
      addedOwnAccounts,
      addedTransferKeywords,
      nameRolesChanged: namesChanged(current.nameRoles, next.nameRoles),
      accountTypesChanged: namesChanged(current.accountTypes, next.accountTypes),
      handlingChanged,
      subAccountPhrasesChanged: listChanged(current.subAccountPhrases, next.subAccountPhrases),
      modeChanged: current.mode !== next.mode,
      baseGroupChanged: current.baseGroup !== next.baseGroup,
      warnings,
    },
  };
}

/** What a rules CSV holds: keyword rules, and the roles a third column gives names. */
export interface RulesCsv {
  categoryRules: CategoryRuleSet;
  /**
   * The role column's names and roles (nameRoles), or null when the CSV has no role column, so a
   * two-column file leaves the stored roles alone.
   */
  nameRoles: Record<string, ImportValueType> | null;
}

/**
 * Parse a rules CSV: `category,keyword` rows, with an optional third column `role` that sets the
 * category's role ("account", "income", "expense" or "excluded", as nameRoles). A row may give a
 * role and no keyword (`Business costs,,excluded`). A header row and lines starting with # are
 * skipped; a semicolon delimiter is read when the first data line has more semicolons than commas.
 */
export function parseRulesCsv(text: string): Checked<RulesCsv> {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, fields: { csv: M.csvEmpty } };
  const firstDataLine =
    trimmed
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0 && !line.startsWith('#')) ?? '';
  const delimiter =
    (firstDataLine.match(/;/g)?.length ?? 0) > (firstDataLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows = splitDelimited(trimmed, delimiter);

  const byCategory = new Map<string, CategoryRule>();
  const seenKwByCategory = new Map<string, Set<string>>();
  const roles = new Map<string, [string, ImportValueType]>();
  const fields: FieldErrors = {};
  let seenHeaderOrRow = false;
  let roleColumn = false;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const col0 = (row[0] ?? '').trim();
    const col1 = (row[1] ?? '').trim();
    const col2 = (row[2] ?? '').trim();
    if (!col0 && !col1 && !col2) continue;
    if (col0.startsWith('#')) continue;
    // Skip an optional header row (even when preceded by comment lines).
    if (
      !seenHeaderOrRow &&
      fold(col0) === 'category' &&
      (fold(col1) === 'keyword' || fold(col1) === 'keywords')
    ) {
      seenHeaderOrRow = true;
      if (fold(col2) === 'role') roleColumn = true;
      continue;
    }
    seenHeaderOrRow = true;
    if (col2) roleColumn = true;
    if (!col0 || (!col1 && !col2)) {
      fields[`csv.${i + 1}`] = M.csvRow;
      continue;
    }
    if (col0.length > MAX_CATEGORY_NAME_LEN) {
      fields[`csv.${i + 1}.category`] = M.category;
      continue;
    }
    if (col1.length > MAX_KEYWORD_LEN) {
      fields[`csv.${i + 1}.keyword`] = M.keyword;
      continue;
    }
    const key = fold(col0);
    if (col2) {
      const role = readNameRole(col2);
      if (role === null) {
        fields[`csv.${i + 1}.role`] = M.csvRole;
        continue;
      }
      if (!roles.has(key)) roles.set(key, [col0, role]);
    }
    if (!col1) continue;
    let rule = byCategory.get(key);
    let kwSet = seenKwByCategory.get(key);
    if (!rule || !kwSet) {
      rule = { category: col0, keywords: [] };
      kwSet = new Set<string>();
      byCategory.set(key, rule);
      seenKwByCategory.set(key, kwSet);
    }
    const kwKey = fold(col1);
    if (!kwSet.has(kwKey)) {
      kwSet.add(kwKey);
      rule.keywords.push(col1);
    }
  }

  if (Object.keys(fields).length > 0) return { ok: false, fields };
  const rules = [...byCategory.values()];
  if (rules.length === 0 && roles.size === 0) return { ok: false, fields: { csv: M.csvEmpty } };
  if (rules.length > MAX_CATEGORY_RULES) return { ok: false, fields: { csv: M.tooManyRules } };
  if (roles.size > MAX_NAME_ROLES) return { ok: false, fields: { csv: M.nameRoles } };
  return {
    ok: true,
    value: {
      categoryRules: rules,
      nameRoles: roleColumn ? Object.fromEntries(roles.values()) : null,
    },
  };
}

/** Parse a compact two-column CSV (`category,keyword`) into a `CategoryRuleSet`. */
export function parseCategoryRulesCsv(text: string): Checked<CategoryRuleSet> {
  const parsed = parseRulesCsv(text);
  if (!parsed.ok) return parsed;
  if (parsed.value.categoryRules.length === 0) return { ok: false, fields: { csv: M.csvEmpty } };
  return { ok: true, value: parsed.value.categoryRules };
}

function escapeCsvCell(value: string): string {
  // Guard against spreadsheet formula injection when opened in Excel / Google Sheets.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\r\n]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}

/**
 * Serialize category rules as a compact `category,keyword` CSV for spreadsheet workflows. Given
 * the rule set's nameRoles, a third column `role` carries each category's role, and a name with a
 * role and no rule gets a row of its own (`Business costs,,excluded`).
 */
export function formatCategoryRulesCsv(
  rules: CategoryRuleSet,
  nameRoles?: Readonly<Record<string, ImportValueType>>
): string {
  const roleByKey = new Map(
    Object.entries(nameRoles ?? {}).map(([name, role]) => [fold(name), [name, role] as const])
  );
  if (roleByKey.size === 0) {
    const lines = ['category,keyword'];
    for (const rule of rules) {
      for (const kw of rule.keywords) {
        lines.push(`${escapeCsvCell(rule.category)},${escapeCsvCell(kw)}`);
      }
    }
    return `${lines.join('\n')}\n`;
  }
  const lines = ['category,keyword,role'];
  const written = new Set<string>();
  for (const rule of rules) {
    const role = roleByKey.get(fold(rule.category))?.[1] ?? '';
    for (const kw of rule.keywords) {
      lines.push(`${escapeCsvCell(rule.category)},${escapeCsvCell(kw)},${role}`);
    }
    if (role) written.add(fold(rule.category));
  }
  for (const [key, [name, role]] of roleByKey) {
    if (!written.has(key)) lines.push(`${escapeCsvCell(name)},,${role}`);
  }
  return `${lines.join('\n')}\n`;
}

function matchFragments(
  fragments: Array<string | undefined>,
  rules: CategoryRuleSet,
  categoryNames?: readonly string[]
): { category: string; matchedKeyword: string | null } {
  for (const frag of fragments) {
    if (!frag) continue;
    const rule = matchRule(frag, rules);
    if (rule) {
      return {
        category: ruleCategory(rule, categoryNames),
        matchedKeyword: matchedKeyword(frag, rule),
      };
    }
  }
  return { category: 'Other', matchedKeyword: null };
}

/** What a rule test reads besides the keyword rules: the candidate's roles and sub-account wording. */
export interface RuleTestOptions {
  /** The candidate's nameRoles: a row whose category after the change is excluded is flagged. */
  nameRoles?: Readonly<Record<string, ImportValueType>>;
  /**
   * The phrases that make a row a move inside a bank: the candidate's subAccountPhrases and the
   * defaults of the banks the test is about (shared/bankImport/subAccounts.ts).
   */
  subAccountPhrases?: readonly string[];
}

/** Evaluate sample descriptions before vs after a rule change, reporting diffs and warnings. */
export function testBankImportRules(
  samples: readonly RuleTestSample[],
  currentRules: CategoryRuleSet,
  candidateRules: CategoryRuleSet,
  categoryNames?: readonly string[],
  options: RuleTestOptions = {}
): RuleTestOutcome {
  let matchedBefore = 0;
  let matchedAfter = 0;
  let changed = 0;
  let newlyMatched = 0;
  let recategorized = 0;
  let unmatchedAfter = 0;
  let excludedAfter = 0;
  let subAccountMoves = 0;
  const excluded = new Set(
    Object.entries(options.nameRoles ?? {})
      .filter(([, role]) => role === 'excluded' || role === 'loan')
      .map(([name]) => fold(name))
  );
  const subAccountOf = subAccountMatcher(options.subAccountPhrases ?? []);

  const results: RuleTestRowResult[] = samples.map((sample) => {
    const frags = [sample.description, sample.counterparty];
    const before = matchFragments(frags, currentRules, categoryNames);
    const after = matchFragments(frags, candidateRules, categoryNames);
    const didChange = before.category !== after.category;
    const isExcluded = excluded.has(fold(after.category));
    const phrase = subAccountOf(sample.description);

    if (before.matchedKeyword !== null) matchedBefore++;
    if (after.matchedKeyword !== null) matchedAfter++;
    else unmatchedAfter++;
    if (didChange) {
      changed++;
      if (before.matchedKeyword === null && after.matchedKeyword !== null) newlyMatched++;
      else if (before.matchedKeyword !== null && after.matchedKeyword !== null) recategorized++;
    }
    if (isExcluded) excludedAfter++;
    if (phrase !== null) subAccountMoves++;

    return {
      description: sample.description,
      ...(sample.counterparty ? { counterparty: sample.counterparty } : {}),
      before: before.category,
      after: after.category,
      changed: didChange,
      matchedKeywordBefore: before.matchedKeyword,
      matchedKeywordAfter: after.matchedKeyword,
      excludedAfter: isExcluded,
      subAccountPhrase: phrase,
    };
  });

  return {
    results,
    summary: {
      total: samples.length,
      matchedBefore,
      matchedAfter,
      changed,
      newlyMatched,
      recategorized,
      unmatchedAfter,
      excludedAfter,
      subAccountMoves,
    },
    warnings: collectRuleWarnings(candidateRules),
  };
}
