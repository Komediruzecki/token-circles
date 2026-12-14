import { Hono } from 'hono';
import type { AppEnv } from '../index';
import { requireAuth } from '../auth';
import { getProfileId } from '../profile';
import { accept, refuse } from '../http';
import {
  bankImportRulesPayload,
  deleteProfileBankImportRules,
  loadProfileBankImportRules,
  saveProfileBankImportRules,
} from '../bank-import-rules';
import {
  BANK_IMPORT_RULES_MESSAGES,
  checkBankImportRulesSpec,
  exportBankImportRulesJson,
  formatCategoryRulesCsv,
  keepUnsentPlannerRules,
  mergeBankImportRulesSpec,
  parseRulesCsv,
  resolveEffectiveRules,
} from '../../../shared/bankImport/rulesSpec';
import type {
  BankImportRulesSpec,
  BankImportRulesStrategy,
} from '../../../shared/bankImport/rulesSpec';

// Profile-scoped account-synced bank-import rules (migration 0041). Both the browser UI and
// /api/v1/import read from the same stored spec so personal rules follow the user across devices
// and automated/MCP statement imports.
export const importRulesRoutes = new Hono<AppEnv>();

importRulesRoutes.get('/api/import-rules', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const loaded = await loadProfileBankImportRules(c.env.DB, pid);
  return c.json(bankImportRulesPayload(loaded));
});

// A part of the sheet rules the body does not send (nameRoles, accountTypes, handling) keeps its
// stored value: the rules editor saves keyword rules only (shared/bankImport/rulesSpec.ts).
importRulesRoutes.put('/api/import-rules', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const spec = accept(checkBankImportRulesSpec(await c.req.json()));
  const current = await loadProfileBankImportRules(c.env.DB, pid);
  const saved = await saveProfileBankImportRules(
    c.env.DB,
    pid,
    keepUnsentPlannerRules(current.spec, spec)
  );
  return c.json(bankImportRulesPayload(saved));
});

importRulesRoutes.delete('/api/import-rules', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const reset = await deleteProfileBankImportRules(c.env.DB, pid);
  return c.json(bankImportRulesPayload(reset));
});

importRulesRoutes.post('/api/import-rules/import', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const body = (await c.req.json()) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw refuse({ body: BANK_IMPORT_RULES_MESSAGES.body });
  }

  const rawStrategy = body.strategy ?? c.req.query('strategy') ?? 'merge';
  if (rawStrategy !== 'merge' && rawStrategy !== 'replace') {
    throw refuse({ strategy: BANK_IMPORT_RULES_MESSAGES.strategy });
  }
  const strategy: BankImportRulesStrategy = rawStrategy;
  const dryRun = body.dryRun === true || c.req.query('dryRun') === 'true';

  const current = await loadProfileBankImportRules(c.env.DB, pid);
  let incoming: BankImportRulesSpec;

  if (typeof body.csv === 'string') {
    // A third column `role` gives names their role (nameRoles); a two-column file sends none, so
    // the stored roles stay.
    const parsedCsv = accept(parseRulesCsv(body.csv));
    incoming = accept(
      checkBankImportRulesSpec({
        version: 1,
        mode: body.mode ?? current.spec.mode,
        baseGroup: body.baseGroup ?? current.spec.baseGroup,
        ...(typeof body.notes === 'string' ? { notes: body.notes } : {}),
        categoryRules: parsedCsv.categoryRules,
        transferRules: current.spec.transferRules,
        ...(parsedCsv.nameRoles ? { nameRoles: parsedCsv.nameRoles } : {}),
      })
    );
  } else {
    const candidate = body.spec !== undefined ? body.spec : body;
    incoming = accept(checkBankImportRulesSpec(candidate));
  }

  const { next, diff } = mergeBankImportRulesSpec(current.spec, incoming, strategy);
  const loaded = dryRun
    ? {
        spec: next,
        hasStoredRules: current.hasStoredRules,
        updatedAt: current.updatedAt,
        effective: resolveEffectiveRules(next),
      }
    : await saveProfileBankImportRules(c.env.DB, pid, next);

  return c.json({
    dryRun,
    strategy,
    diff,
    rules: bankImportRulesPayload(loaded),
  });
});

importRulesRoutes.get('/api/import-rules/export', requireAuth, async (c) => {
  const pid = await getProfileId(c);
  const loaded = await loadProfileBankImportRules(c.env.DB, pid);
  const format = (c.req.query('format') ?? 'json').toLowerCase();

  if (format === 'csv') {
    const scope = c.req.query('scope') === 'effective' ? 'effective' : 'custom';
    const rules =
      scope === 'effective' ? loaded.effective.categoryRules : loaded.spec.categoryRules;
    c.header('Content-Type', 'text/csv; charset=utf-8');
    c.header('Content-Disposition', 'attachment; filename="bank-import-rules.csv"');
    return c.body(formatCategoryRulesCsv(rules, loaded.spec.nameRoles));
  }

  const exported = exportBankImportRulesJson(loaded.spec);
  c.header('Content-Type', 'application/json; charset=utf-8');
  c.header('Content-Disposition', 'attachment; filename="bank-import-rules.json"');
  return c.body(JSON.stringify(exported, null, 2));
});
