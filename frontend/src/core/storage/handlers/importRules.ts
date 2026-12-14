/**
 * Local-first bank-import rules handler — IndexedDB-backed (in the `settings` store under a
 * profile-scoped prefix), mirroring worker migrations 0041 and 0044 / routes/import-rules.ts.
 * The stored spec carries the sheet parts (nameRoles, accountTypes, handling) as they are.
 */
import {
  BANK_IMPORT_RULES_MESSAGES,
  checkBankImportRulesSpec,
  defaultBankImportRulesSpec,
  exportBankImportRulesJson,
  formatCategoryRulesCsv,
  keepUnsentPlannerRules,
  mergeBankImportRulesSpec,
  parseRulesCsv,
  plannerRulesOf,
  resolveEffectiveRules,
} from '../../../../../shared/bankImport/rulesSpec'
import { bankImportRulesKey, getDB } from '../idb'
import { json, refuse, writeProfileIdFromHeaders } from './helpers'
import type {
  BankImportRulesSpec,
  BankImportRulesStrategy,
} from '../../../../../shared/bankImport/rulesSpec'

interface StoredRuleRecord {
  spec: BankImportRulesSpec
  updatedAt: string
}

async function loadLocal(profileId: number): Promise<{
  spec: BankImportRulesSpec
  hasStoredRules: boolean
  updatedAt: string | null
}> {
  const db = await getDB()
  const row = (await db.get('settings', bankImportRulesKey(profileId))) as
    { key: string; value?: StoredRuleRecord } | undefined
  if (!row?.value) {
    return {
      spec: defaultBankImportRulesSpec(),
      hasStoredRules: false,
      updatedAt: null,
    }
  }
  return {
    spec: readStoredSpec(row.value.spec ?? row.value),
    hasStoredRules: true,
    updatedAt: typeof row.value.updatedAt === 'string' ? row.value.updatedAt : null,
  }
}

/**
 * A stored spec, read as the Worker reads its row (worker/src/bank-import-rules.ts specFromRow):
 * sheet parts a later release no longer reads are dropped on their own, so the keyword rules
 * stay.
 */
function readStoredSpec(stored: unknown): BankImportRulesSpec {
  const checked = checkBankImportRulesSpec(stored)
  if (checked.ok) return checked.value
  if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
    const {
      nameRoles: _n,
      accountTypes: _a,
      handling: _h,
      subAccountPhrases: _s,
      ...rest
    } = stored as Record<string, unknown>
    const withoutParts = checkBankImportRulesSpec(rest)
    if (withoutParts.ok) return withoutParts.value
  }
  return defaultBankImportRulesSpec()
}

/** The active profile's stored rules, for the import engine (handlers/importFlow.ts importExecute). */
export async function localBankImportRules(profileId: number): Promise<BankImportRulesSpec> {
  return (await loadLocal(profileId)).spec
}

async function saveLocal(
  profileId: number,
  spec: BankImportRulesSpec
): Promise<{
  spec: BankImportRulesSpec
  hasStoredRules: boolean
  updatedAt: string
}> {
  const db = await getDB()
  const updatedAt = new Date().toISOString()
  await db.put('settings', {
    key: bankImportRulesKey(profileId),
    value: { spec, updatedAt } satisfies StoredRuleRecord,
  })
  return { spec, hasStoredRules: true, updatedAt }
}

function payloadFor(loaded: {
  spec: BankImportRulesSpec
  hasStoredRules: boolean
  updatedAt: string | null
}) {
  const effective = resolveEffectiveRules(loaded.spec)
  const effectiveKeywordCount = effective.categoryRules.reduce(
    (sum, rule) => sum + rule.keywords.length,
    0
  )
  const customKeywordCount = loaded.spec.categoryRules.reduce(
    (sum, rule) => sum + rule.keywords.length,
    0
  )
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
    effectiveCategoryRuleCount: effective.categoryRules.length,
    effectiveKeywordCount,
    effectiveCategoryRules: effective.categoryRules,
    effectiveTransferRules: effective.transferRules,
  }
}

export async function importRulesGet(headers?: HeadersInit): Promise<Response> {
  const profileId = await writeProfileIdFromHeaders(headers)
  const loaded = await loadLocal(profileId)
  return json(payloadFor(loaded))
}

// A sheet part the body does not send keeps its stored value, as on the Worker: the rules editor
// saves keyword rules only.
export async function importRulesPut(body: unknown, headers?: HeadersInit): Promise<Response> {
  const checked = checkBankImportRulesSpec(body)
  if (!checked.ok) return refuse(checked.fields)
  const profileId = await writeProfileIdFromHeaders(headers)
  const current = await loadLocal(profileId)
  const saved = await saveLocal(profileId, keepUnsentPlannerRules(current.spec, checked.value))
  return json(payloadFor(saved))
}

// Reset to defaults resets the keyword rules. The sheet parts have no defaults to go back to and
// the editor does not show them, so they stay, as on the Worker.
export async function importRulesDelete(headers?: HeadersInit): Promise<Response> {
  const profileId = await writeProfileIdFromHeaders(headers)
  const kept = plannerRulesOf((await loadLocal(profileId)).spec)
  if (Object.keys(kept).length > 0) {
    return json(
      payloadFor(await saveLocal(profileId, { ...defaultBankImportRulesSpec(), ...kept }))
    )
  }
  const db = await getDB()
  await db.delete('settings', bankImportRulesKey(profileId))
  return json(
    payloadFor({
      spec: defaultBankImportRulesSpec(),
      hasStoredRules: false,
      updatedAt: null,
    })
  )
}

export async function importRulesImport(
  body: unknown,
  query: URLSearchParams,
  headers?: HeadersInit
): Promise<Response> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return refuse({ body: BANK_IMPORT_RULES_MESSAGES.body })
  }
  const raw = body as Record<string, unknown>
  const rawStrategy = raw.strategy ?? query.get('strategy') ?? 'merge'
  if (rawStrategy !== 'merge' && rawStrategy !== 'replace') {
    return refuse({ strategy: BANK_IMPORT_RULES_MESSAGES.strategy })
  }
  const strategy: BankImportRulesStrategy = rawStrategy
  const dryRun = raw.dryRun === true || query.get('dryRun') === 'true'

  const profileId = await writeProfileIdFromHeaders(headers)
  const current = await loadLocal(profileId)
  let incoming: BankImportRulesSpec

  if (typeof raw.csv === 'string') {
    // A third column `role` gives names their role (nameRoles), as on the Worker; a two-column
    // file sends none, so the stored roles stay.
    const parsedCsv = parseRulesCsv(raw.csv)
    if (!parsedCsv.ok) return refuse(parsedCsv.fields)
    const checked = checkBankImportRulesSpec({
      version: 1,
      mode: raw.mode ?? current.spec.mode,
      baseGroup: raw.baseGroup ?? current.spec.baseGroup,
      ...(typeof raw.notes === 'string' ? { notes: raw.notes } : {}),
      categoryRules: parsedCsv.value.categoryRules,
      transferRules: current.spec.transferRules,
      ...(parsedCsv.value.nameRoles ? { nameRoles: parsedCsv.value.nameRoles } : {}),
    })
    if (!checked.ok) return refuse(checked.fields)
    incoming = checked.value
  } else {
    const candidate = raw.spec !== undefined ? raw.spec : raw
    const checked = checkBankImportRulesSpec(candidate)
    if (!checked.ok) return refuse(checked.fields)
    incoming = checked.value
  }

  const { next, diff } = mergeBankImportRulesSpec(current.spec, incoming, strategy)
  const stored = dryRun
    ? { spec: next, hasStoredRules: current.hasStoredRules, updatedAt: current.updatedAt }
    : await saveLocal(profileId, next)

  return json({
    dryRun,
    strategy,
    diff,
    rules: payloadFor(stored),
  })
}

export async function importRulesExport(
  query: URLSearchParams,
  headers?: HeadersInit
): Promise<Response> {
  const profileId = await writeProfileIdFromHeaders(headers)
  const loaded = await loadLocal(profileId)
  const format = (query.get('format') ?? 'json').toLowerCase()

  if (format === 'csv') {
    const scope = query.get('scope') === 'effective' ? 'effective' : 'custom'
    const effective = resolveEffectiveRules(loaded.spec)
    const rules = scope === 'effective' ? effective.categoryRules : loaded.spec.categoryRules
    return new Response(formatCategoryRulesCsv(rules, loaded.spec.nameRoles), {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="bank-import-rules.csv"',
      },
    })
  }

  const exported = exportBankImportRulesJson(loaded.spec)
  return new Response(JSON.stringify(exported, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': 'attachment; filename="bank-import-rules.json"',
    },
  })
}
