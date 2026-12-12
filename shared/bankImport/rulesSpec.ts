/**
 * Account-synced bank-import rules specification, validation, merging, CSV codecs, and dry-run
 * testing. Pure TypeScript shared by the Cloudflare Worker, MCP server, and SolidJS frontend.
 *
 * A user's stored spec defaults to `mode: 'extend'`, layering personal rules on top of the
 * selected built-in group (`croatian` or `worldwide`) so upstream built-in improvements keep
 * flowing in without overwriting personal mappings.
 */
import { asRecord } from '../fieldReaders';
import type { Checked, FieldErrors } from '../refusal';
import {
  DEFAULT_RULE_GROUP_ID,
  matchRule,
  RULE_GROUPS,
  ruleCategory,
  rulesForGroup,
} from './categoryRules';
import { splitDelimited } from './parse';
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

export interface BankImportRulesSpec {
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
}

export interface RuleTestSummary {
  total: number;
  matchedBefore: number;
  matchedAfter: number;
  changed: number;
  newlyMatched: number;
  recategorized: number;
  unmatchedAfter: number;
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
  csvRow: 'Each CSV row needs a category and a keyword (category,keyword).',
} as const;

const M = BANK_IMPORT_RULES_MESSAGES;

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
export function resolveEffectiveRules(spec: BankImportRulesSpec): EffectiveBankImportRules {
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

  const baseRules = rulesForGroup(spec.baseGroup).map(cloneRule);

  // Track every keyword claimed by the user's personal rules so built-in rules yield identical
  // keywords to the user's chosen category.
  const personalKeywords = new Set<string>();
  for (const rule of spec.categoryRules) {
    for (const kw of rule.keywords) {
      const k = fold(kw);
      if (k) personalKeywords.add(k);
    }
  }

  // Strip overridden keywords from built-in rules first; matching personal rules below re-add
  // them onto the user's intended rule.
  for (const base of baseRules) {
    base.keywords = base.keywords.filter((kw) => !personalKeywords.has(fold(kw)));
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
      const k = fold(kw);
      if (k && !baseOwnerByKw.has(k)) {
        baseOwnerByKw.set(k, id);
        baseKeywords.add(k);
      }
    }
  }

  const effectiveKeywords = new Set<string>();
  for (const rule of effectiveCategoryRules) {
    for (const kw of rule.keywords) {
      const k = fold(kw);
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
        const k = fold(kw);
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
      const k = fold(kw);
      if (!k) continue;
      if (k.length <= 3 && !shortSeen.has(k)) {
        shortSeen.add(k);
        warnings.push(
          `Short keyword "${kw.trim()}" (${k.length} chars) may match inside unrelated descriptions.`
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
      const k = fold(kw);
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
        const k = fold(kw);
        if (k) incomingKeywordsByTarget.set(k, id);
      }
    }
    for (const rule of mergedRules) {
      const id = ruleIdentity(rule);
      rule.keywords = rule.keywords.filter((kw) => {
        const target = incomingKeywordsByTarget.get(fold(kw));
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
      modeChanged: current.mode !== next.mode,
      baseGroupChanged: current.baseGroup !== next.baseGroup,
      warnings,
    },
  };
}

/** Parse a compact two-column CSV (`category,keyword`) into a `CategoryRuleSet`. */
export function parseCategoryRulesCsv(text: string): Checked<CategoryRuleSet> {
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
  const fields: FieldErrors = {};
  let seenHeaderOrRow = false;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const col0 = (row[0] ?? '').trim();
    const col1 = (row[1] ?? '').trim();
    if (!col0 && !col1) continue;
    if (col0.startsWith('#')) continue;
    // Skip an optional header row (even when preceded by comment lines).
    if (
      !seenHeaderOrRow &&
      fold(col0) === 'category' &&
      (fold(col1) === 'keyword' || fold(col1) === 'keywords')
    ) {
      seenHeaderOrRow = true;
      continue;
    }
    seenHeaderOrRow = true;
    if (!col0 || !col1) {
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
  if (rules.length === 0) return { ok: false, fields: { csv: M.csvEmpty } };
  if (rules.length > MAX_CATEGORY_RULES) return { ok: false, fields: { csv: M.tooManyRules } };
  return { ok: true, value: rules };
}

function escapeCsvCell(value: string): string {
  // Guard against spreadsheet formula injection when opened in Excel / Google Sheets.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\r\n]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}

/** Serialize category rules as a compact `category,keyword` CSV for spreadsheet workflows. */
export function formatCategoryRulesCsv(rules: CategoryRuleSet): string {
  const lines = ['category,keyword'];
  for (const rule of rules) {
    for (const kw of rule.keywords) {
      lines.push(`${escapeCsvCell(rule.category)},${escapeCsvCell(kw)}`);
    }
  }
  return `${lines.join('\n')}\n`;
}

function findMatchedKeyword(text: string, rule: CategoryRule | null): string | null {
  if (!rule) return null;
  const s = text.toLowerCase();
  let best: string | null = null;
  let bestLen = 0;
  for (const kw of rule.keywords) {
    const k = kw.toLowerCase().trim();
    if (k.length > bestLen && s.includes(k)) {
      best = kw;
      bestLen = k.length;
    }
  }
  return best;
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
        matchedKeyword: findMatchedKeyword(frag, rule),
      };
    }
  }
  return { category: 'Other', matchedKeyword: null };
}

/** Evaluate sample descriptions before vs after a rule change, reporting diffs and warnings. */
export function testBankImportRules(
  samples: readonly RuleTestSample[],
  currentRules: CategoryRuleSet,
  candidateRules: CategoryRuleSet,
  categoryNames?: readonly string[]
): RuleTestOutcome {
  let matchedBefore = 0;
  let matchedAfter = 0;
  let changed = 0;
  let newlyMatched = 0;
  let recategorized = 0;
  let unmatchedAfter = 0;

  const results: RuleTestRowResult[] = samples.map((sample) => {
    const frags = [sample.description, sample.counterparty];
    const before = matchFragments(frags, currentRules, categoryNames);
    const after = matchFragments(frags, candidateRules, categoryNames);
    const didChange = before.category !== after.category;

    if (before.matchedKeyword !== null) matchedBefore++;
    if (after.matchedKeyword !== null) matchedAfter++;
    else unmatchedAfter++;
    if (didChange) {
      changed++;
      if (before.matchedKeyword === null && after.matchedKeyword !== null) newlyMatched++;
      else if (before.matchedKeyword !== null && after.matchedKeyword !== null) recategorized++;
    }

    return {
      description: sample.description,
      ...(sample.counterparty ? { counterparty: sample.counterparty } : {}),
      before: before.category,
      after: after.category,
      changed: didChange,
      matchedKeywordBefore: before.matchedKeyword,
      matchedKeywordAfter: after.matchedKeyword,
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
    },
    warnings: collectRuleWarnings(candidateRules),
  };
}
