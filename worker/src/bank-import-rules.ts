import * as db from './db';
import {
  checkBankImportRulesSpec,
  defaultBankImportRulesSpec,
  plannerRulesJson,
  plannerRulesOf,
  resolveEffectiveRules,
  storedPlannerRules,
} from '../../shared/bankImport/rulesSpec';
import type {
  BankImportRulesSpec,
  EffectiveBankImportRules,
} from '../../shared/bankImport/rulesSpec';

export interface BankImportRulesRow {
  profile_id: number;
  base_group: string;
  mode: string;
  notes: string | null;
  category_rules_json: string | null;
  transfer_rules_json: string | null;
  /** nameRoles, accountTypes and handling (migration 0044). */
  planner_rules_json?: string | null;
  updated_at: string | null;
}

export interface LoadedBankImportRules {
  spec: BankImportRulesSpec;
  hasStoredRules: boolean;
  updatedAt: string | null;
  effective: EffectiveBankImportRules;
}

function parseJson(raw: string | null | undefined, fallback: unknown): unknown {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/**
 * Decode a persisted D1 row into a normalized spec, falling back safely to defaults on corruption.
 * Sheet parts a later release no longer reads are dropped on their own, so the keyword rules
 * stay.
 */
export function specFromRow(row: BankImportRulesRow | null | undefined): BankImportRulesSpec {
  if (!row) return defaultBankImportRulesSpec();
  const base = {
    version: 1,
    mode: row.mode,
    baseGroup: row.base_group,
    ...(row.notes ? { notes: row.notes } : {}),
    categoryRules: parseJson(row.category_rules_json, []),
    transferRules: parseJson(row.transfer_rules_json, {}),
  };
  const checked = checkBankImportRulesSpec({
    ...base,
    ...storedPlannerRules(row as unknown as Record<string, unknown>),
  });
  if (checked.ok) return checked.value;
  const withoutParts = checkBankImportRulesSpec(base);
  return withoutParts.ok ? withoutParts.value : defaultBankImportRulesSpec();
}

/** Load a profile's synced bank-import rules and resolve their effective category + transfer rules. */
export async function loadProfileBankImportRules(
  DB: D1Database,
  profileId: number
): Promise<LoadedBankImportRules> {
  const row = await db.first<BankImportRulesRow>(
    DB,
    'SELECT profile_id, base_group, mode, notes, category_rules_json, transfer_rules_json, planner_rules_json, updated_at FROM bank_import_rules WHERE profile_id = ?',
    profileId
  );
  const spec = specFromRow(row);
  return {
    spec,
    hasStoredRules: Boolean(row),
    updatedAt: row?.updated_at ?? null,
    effective: resolveEffectiveRules(spec),
  };
}

/** Upsert a validated bank-import rules spec for a profile. */
export async function saveProfileBankImportRules(
  DB: D1Database,
  profileId: number,
  spec: BankImportRulesSpec
): Promise<LoadedBankImportRules> {
  const now = new Date().toISOString();
  await DB.prepare(
    `INSERT INTO bank_import_rules
       (profile_id, base_group, mode, notes, category_rules_json, transfer_rules_json,
        planner_rules_json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(profile_id) DO UPDATE SET
       base_group = excluded.base_group,
       mode = excluded.mode,
       notes = excluded.notes,
       category_rules_json = excluded.category_rules_json,
       transfer_rules_json = excluded.transfer_rules_json,
       planner_rules_json = excluded.planner_rules_json,
       updated_at = excluded.updated_at`
  )
    .bind(
      profileId,
      spec.baseGroup,
      spec.mode,
      spec.notes ?? '',
      JSON.stringify(spec.categoryRules),
      JSON.stringify(spec.transferRules),
      plannerRulesJson(spec),
      now
    )
    .run();

  return {
    spec,
    hasStoredRules: true,
    updatedAt: now,
    effective: resolveEffectiveRules(spec),
  };
}

/**
 * Remove stored custom rules so the profile falls back to the built-in default group. The sheet
 * parts (names, account types, handling) have no built-in rules to go back to and the rules
 * editor's Reset to defaults does not show them, so they stay; a rule file or the MCP clears them
 * by sending an empty part.
 */
export async function deleteProfileBankImportRules(
  DB: D1Database,
  profileId: number
): Promise<LoadedBankImportRules> {
  const kept = plannerRulesOf((await loadProfileBankImportRules(DB, profileId)).spec);
  if (Object.keys(kept).length > 0) {
    return saveProfileBankImportRules(DB, profileId, { ...defaultBankImportRulesSpec(), ...kept });
  }
  await DB.prepare('DELETE FROM bank_import_rules WHERE profile_id = ?').bind(profileId).run();
  const spec = defaultBankImportRulesSpec();
  return {
    spec,
    hasStoredRules: false,
    updatedAt: null,
    effective: resolveEffectiveRules(spec),
  };
}

/** Canonical API response shape shared by the Worker and local-first handlers. */
export function bankImportRulesPayload(loaded: LoadedBankImportRules) {
  const effectiveKeywordCount = loaded.effective.categoryRules.reduce(
    (sum, rule) => sum + rule.keywords.length,
    0
  );
  const customKeywordCount = loaded.spec.categoryRules.reduce(
    (sum, rule) => sum + rule.keywords.length,
    0
  );
  return {
    version: loaded.spec.version,
    mode: loaded.spec.mode,
    baseGroup: loaded.spec.baseGroup,
    ...(loaded.spec.notes ? { notes: loaded.spec.notes } : {}),
    categoryRules: loaded.spec.categoryRules,
    transferRules: loaded.spec.transferRules,
    ...plannerRulesOf(loaded.spec),
    hasStoredRules: loaded.hasStoredRules,
    updatedAt: loaded.updatedAt,
    customCategoryRuleCount: loaded.spec.categoryRules.length,
    customKeywordCount,
    effectiveCategoryRuleCount: loaded.effective.categoryRules.length,
    effectiveKeywordCount,
    effectiveCategoryRules: loaded.effective.categoryRules,
    effectiveTransferRules: loaded.effective.transferRules,
  };
}
