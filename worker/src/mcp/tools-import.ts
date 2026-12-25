import { z } from 'zod';
import { defineTool, guardSize, MAX_ROWS } from './registry';
import { signCapability, CAPABILITY_TTL_SECONDS } from '../signed-url';
import { recomputeBalancesForAccounts } from '../recompute-balances';
import { importBatchDeletes } from '../routes/import-logs';
import { listDeletedSources, restoreDeletedSources } from '../routes/transaction-sources';
import {
  DELETED_SOURCES_MAX_PAGE,
  DELETED_SOURCES_PAGE,
  RESTORE_MAX_IDS,
} from '../../../shared/transactionSources';
import { HttpError, accept } from '../http';
import * as db from '../db';
import { ROW_GUARD_MESSAGES } from '../../../shared/rowGuard';
import {
  bankImportRulesPayload,
  loadProfileBankImportRules,
  saveProfileBankImportRules,
} from '../bank-import-rules';
import {
  checkBankImportRulesSpec,
  mergeBankImportRulesSpec,
  resolveEffectiveRules,
  testBankImportRules,
} from '../../../shared/bankImport/rulesSpec';
import { DEFAULT_SUB_ACCOUNT_PHRASES } from '../../../shared/bankImport/subAccounts';

// Import tools. prepare_import hands out a capability rather than accepting bytes: a base64'd
// spreadsheet inside a tool argument would be emitted token-by-token by the model, which is
// slow, expensive and truncation-prone. The bytes go around the model, not through it.

import { profileArg } from './args';

defineTool({
  name: 'prepare_import',
  title: 'Prepare a document import',
  description:
    'Get a short-lived upload URL for a CSV or XLSX bank statement, plus a ready-to-run curl command. Upload the file with curl - do NOT read the file into a tool argument. Use mode "preview" first to see the detected column mapping and a duplicate estimate without writing anything, then mode "commit". Columns are auto-detected; the server refuses the file if fewer than 95 percent of rows have a readable date and amount.',
  scope: 'import',
  input: z
    .object({
      ...profileArg,
      mode: z
        .enum(['preview', 'commit'])
        .default('preview')
        .describe('preview writes nothing; commit imports.'),
      importId: z
        .string()
        .min(1)
        .max(100)
        .optional()
        .describe(
          'Leave unset for a routine: a fresh id per run. Either way rows already in the app are skipped, edited and deleted ones included. A stable id retries one batch: it adds only the rows an earlier attempt did not land, and undo_import removes the batch as one.'
        ),
      autoCreateCategories: z
        .boolean()
        .default(false)
        .describe(
          'Create categories named in the file. Off by default so a memo column cannot mint a taxonomy.'
        ),
    })
    .strict(),
  handler: async (c, args, profileId) => {
    const secret = c.env.JWT_SECRET;
    if (!secret) throw new HttpError(503, 'Server is not configured for signed uploads.');

    const importId = args.importId ?? crypto.randomUUID();
    const sig = await signCapability(
      {
        tokenId: c.get('token')?.tokenId ?? 'unknown',
        userId: c.get('userId'),
        profileId,
        purpose: 'import',
      },
      secret
    );
    const origin = c.env.API_PUBLIC_ORIGIN ?? new URL(c.req.url).origin;
    const qs = new URLSearchParams({
      sig,
      mode: args.mode,
      importId,
      autoCreateCategories: String(args.autoCreateCategories),
    });
    const uploadUrl = `${origin}/api/v1/import?${qs}`;

    return {
      uploadUrl,
      method: 'POST',
      fileField: 'file',
      importId,
      mode: args.mode,
      expiresInSeconds: CAPABILITY_TTL_SECONDS,
      curl: `curl -fsS -X POST "${uploadUrl}" -F "file=@/path/to/statement.csv"`,
      guidance:
        args.importId === undefined
          ? 'This importId is fresh, which is what a repeating routine wants: re-running the same statement adds only genuinely new rows and leaves existing ones (and their categories) alone.'
          : 'You pinned an importId. Committing again with it retries that batch: rows its earlier attempt landed stay as they are, categorization included, and only the missing rows are added.',
    };
  },
});

defineTool({
  name: 'list_imports',
  title: 'List recent imports',
  description:
    'Recent import batches for the profile, newest first, with row counts and source filenames. Use this to check whether a statement has already been imported before importing it again.',
  scope: 'import',
  input: z
    .object({ ...profileArg, limit: z.number().int().min(1).max(MAX_ROWS).default(20) })
    .strict(),
  handler: async (c, args, profileId) => {
    const rows = await db.all<Record<string, unknown>>(
      c.env.DB,
      `SELECT import_id AS importId, source, imported, duplicates_skipped AS duplicatesSkipped,
              accounts_created AS accountsCreated, categories_created AS categoriesCreated,
              created_at AS createdAt
         FROM import_logs
        WHERE profile_id = ?
        ORDER BY datetime(created_at) DESC, id DESC
        LIMIT ?`,
      profileId,
      args.limit
    );
    return guardSize({ imports: rows });
  },
});

defineTool({
  name: 'undo_import',
  title: 'Undo an import batch',
  description:
    'Delete every transaction that came from one import batch, identified by its importId, and remove the log entry. Importing the same file again brings the rows back. Scoped to this profile - an id belonging to another profile deletes nothing. This is the only delete this server offers.',
  scope: 'import',
  input: z.object({ ...profileArg, importId: z.string().min(1).max(100) }).strict(),
  handler: async (c, args, profileId) => {
    // The batch's source records go with its rows, as the Import page's undo removes them
    // (routes/import-logs.ts): kept, they would mark every row deleted, and importing the file
    // again would skip them all.
    const { deleted, changed, changedElsewhere } = await importBatchDeletes(
      c.env.DB,
      profileId,
      args.importId
    );
    // Account balances are stored, not derived, so deleting rows without this leaves every
    // touched account silently wrong. routes/import-logs.ts does exactly the same after its
    // own batch delete; this mirrors it.
    if (changed) {
      const accounts = await db.all<{ id: number }>(
        c.env.DB,
        'SELECT id FROM accounts WHERE profile_id = ?',
        profileId
      );
      await recomputeBalancesForAccounts(
        c.env.DB,
        accounts.map((r) => r.id)
      );
    }
    // Another device changed a linked row meanwhile: nothing was deleted and the log stays.
    if (changedElsewhere) throw new HttpError(409, ROW_GUARD_MESSAGES.changed);
    await db.run(
      c.env.DB,
      'DELETE FROM import_logs WHERE profile_id = ? AND import_id = ?',
      profileId,
      args.importId
    );
    return { importId: args.importId, deleted };
  },
});

defineTool({
  name: 'list_deleted_sources',
  title: 'List rows deleted after an import',
  description:
    'Imported rows whose transactions were deleted in the app one at a time or as a selection, most recently deleted first. Each keeps a source record with only what matching reads (date, description, amount, currency, account, the line fingerprint and any external id), so importing its file or syncing its sheet again leaves the row out. Deleting all transactions of a profile keeps no records, so those rows are not listed: the next import brings them back. Use this before restore_deleted_sources, to see which rows would come back and to get their ids.',
  scope: 'import',
  input: z
    .object({
      ...profileArg,
      limit: z.number().int().min(1).max(DELETED_SOURCES_MAX_PAGE).default(DELETED_SOURCES_PAGE),
      offset: z.number().int().min(0).default(0),
    })
    .strict(),
  handler: async (c, args, profileId) =>
    guardSize(
      await listDeletedSources(c.env.DB, profileId, { limit: args.limit, offset: args.offset })
    ),
});

defineTool({
  name: 'restore_deleted_sources',
  title: 'Let deleted rows come back with the next import',
  description:
    'Restore the source records of imported rows that were deleted in the app, by id from list_deleted_sources, or all of them with all: true. The next import of the file or sync of the sheet then brings those rows back as new transactions; nothing is imported now. Transfer decisions that name a restored row go with its record, so the next import can pair it afresh. An id of a row that was not deleted, or of another profile, refuses the whole call.',
  scope: 'import',
  input: z
    .object({
      ...profileArg,
      ids: z.array(z.number().int().positive()).min(1).max(RESTORE_MAX_IDS).optional(),
      all: z.literal(true).optional(),
    })
    .strict()
    .refine((args) => (args.ids === undefined) !== (args.all === undefined), {
      message: 'Give either ids or all: true.',
    }),
  handler: async (c, args, profileId) => {
    const { status, body } = await restoreDeletedSources(
      c.env.DB,
      profileId,
      args.all ? { all: true } : { ids: [...new Set(args.ids ?? [])] }
    );
    if (status !== 200) throw new HttpError(status, String(body.error));
    return body;
  },
});

const categoryRuleInputSchema = z
  .object({
    category: z.string().min(1).max(120),
    formerly: z.array(z.string().min(1).max(120)).max(20).optional(),
    keywords: z
      .array(z.string().min(1).max(200))
      .min(1)
      .max(300)
      .describe(
        'Case-insensitive; a plain keyword matches anywhere, inside longer words too. "[word]" matches only the whole word, "[word" only where a word starts, "word]" only where one ends.'
      ),
  })
  .strict();

const transferRulesInputSchema = z
  .object({
    ownAccounts: z.array(z.string().min(1).max(120)).max(100).optional(),
    keywords: z.array(z.string().min(1).max(120)).max(200).optional(),
    counterparts: z.record(z.string().min(1).max(120), z.string().min(1).max(120)).optional(),
  })
  .strict();

// The sheet parts (shared/bankImport/rulesSpec.ts ImportPlannerRules). Values are checked by
// checkBankImportRulesSpec, which names each refused one, so these stay loose here.
const nameRolesInputSchema = z
  .record(z.string().min(1).max(120), z.string())
  .describe(
    'What a value in a sheet\'s Category or Means of Payment column is, by name: "account", "income", "expense", "excluded" or "loan". The answers the Map columns step asks for, saved; the profile\'s imports and syncs type these names this way. "excluded" files a row under that category with its own type (its Type column or its amount\'s sign) and keeps the category out of totals and charts: a category the import creates for it gets Exclude from totals & charts on, and an existing one with the switch off is never changed, the import says so instead. "loan" does the same and also marks the category as holding money lent or borrowed, extracting the person from the counterparty column and tracking open balances in Who owes whom. Names match without case.'
  );
const subAccountPhrasesInputSchema = z
  .array(z.string().min(1).max(120))
  .max(100)
  .describe(
    'More wording that marks a statement row as money moving between a bank account and its own sub-account (a pocket, a vault, a savings space), on top of each bank\'s built-in wording. A phrase matches the start of a row\'s description, without case; <CCY> stands for a currency code and <name> for the sub-account\'s name, such as "To <CCY> <name>" or "Move to savings". Where nothing in the phrase follows <CCY> but <name>, the code must end the description or be followed by a word not written in capitals, so "To BOB SMITH" stays a payment; spell out a pocket whose name is in capitals, such as "To EUR SAVINGS". Such a row books as a transfer to or from the account the description names; with no such account it files under Sub-account moves, out of totals, and waits in the transfers to check for the move that funded it. Never income or spending.'
  );
const accountTypesInputSchema = z
  .record(z.string().min(1).max(120), z.string())
  .describe(
    'The type an account the import creates gets, by name: giro, savings, ib (an investment account), cash or credit.'
  );
const handlingInputSchema = z
  .record(z.string(), z.union([z.string(), z.number(), z.null()]))
  .describe(
    'How rows a Type column does not describe are read, and how a move recorded by both accounts links. accountInCategory: transfer | category. transferWithCategory: reread | hold. swappedColumns: reread | as-written. mirroredMoves: link | keep-both (link, the default, makes the two rows of one move one transfer with both sources; keep-both imports both; keep-one is read as link). linkWindowDays: rows at most this many days apart link on their own, 0 to 14, default 2. reviewWindowDays: rows at most this many days apart wait in the transfers to check, 0 to 14, default 5. autoLinkFrom: YYYY-MM-DD, pairs dated before it never link on their own; empty or null for none. Unset settings keep the defaults.'
  );

defineTool({
  name: 'get_bank_import_rules',
  title: 'Get bank import categorization and transfer rules',
  description:
    'Read the profile’s account-synced personal bank-import rules (baseGroup, mode, categoryRules, transferRules, and the sheet parts nameRoles, accountTypes, handling and subAccountPhrases when set) plus effective rule counts. Pass includeEffective: true to include the full merged rule set.',
  scope: 'read',
  input: z
    .object({
      ...profileArg,
      includeEffective: z
        .boolean()
        .default(false)
        .describe('Include the full resolved effectiveCategoryRules and effectiveTransferRules.'),
    })
    .strict(),
  handler: async (c, args, profileId) => {
    const loaded = await loadProfileBankImportRules(c.env.DB, profileId);
    const payload = bankImportRulesPayload(loaded);
    if (args.includeEffective) return guardSize(payload);
    const { effectiveCategoryRules: _c, effectiveTransferRules: _t, ...summary } = payload;
    return guardSize(summary);
  },
});

defineTool({
  name: 'upsert_bank_import_rules',
  title: 'Create, merge, or replace bank import rules',
  description:
    'Update the profile’s account-synced bank-import category and transfer rules, and the sheet parts: nameRoles, accountTypes, handling and subAccountPhrases. Defaults to strategy "merge" and mode "extend" so personal keywords layer onto built-in rules without losing upstream improvements. A sheet part you leave out keeps its stored value; with merge, a part you send wins for the names and settings it gives, and an empty part with replace clears it. Pass dryRun: true to preview the diff without saving.',
  scope: 'write',
  input: z
    .object({
      ...profileArg,
      mode: z.enum(['extend', 'replace']).optional(),
      baseGroup: z.enum(['croatian', 'worldwide']).optional(),
      notes: z.string().max(1000).optional(),
      strategy: z
        .enum(['merge', 'replace'])
        .default('merge')
        .describe(
          'merge layers onto existing personal rules; replace overwrites stored personal rules.'
        ),
      categoryRules: z.array(categoryRuleInputSchema).max(500).optional(),
      transferRules: transferRulesInputSchema.optional(),
      nameRoles: nameRolesInputSchema.optional(),
      accountTypes: accountTypesInputSchema.optional(),
      handling: handlingInputSchema.optional(),
      subAccountPhrases: subAccountPhrasesInputSchema.optional(),
      dryRun: z
        .boolean()
        .default(false)
        .describe('Preview the diff and warnings without writing to the database.'),
    })
    .strict(),
  handler: async (c, args, profileId) => {
    const current = await loadProfileBankImportRules(c.env.DB, profileId);
    const incoming = accept(
      checkBankImportRulesSpec({
        version: 1,
        mode: args.mode ?? current.spec.mode,
        baseGroup: args.baseGroup ?? current.spec.baseGroup,
        ...(args.notes !== undefined
          ? { notes: args.notes }
          : current.spec.notes
            ? { notes: current.spec.notes }
            : {}),
        categoryRules: args.categoryRules ?? [],
        transferRules: {
          ownAccounts: args.transferRules?.ownAccounts ?? [],
          keywords: args.transferRules?.keywords ?? [],
          counterparts: args.transferRules?.counterparts ?? {},
        },
        ...(args.nameRoles !== undefined ? { nameRoles: args.nameRoles } : {}),
        ...(args.accountTypes !== undefined ? { accountTypes: args.accountTypes } : {}),
        ...(args.handling !== undefined ? { handling: args.handling } : {}),
        ...(args.subAccountPhrases !== undefined
          ? { subAccountPhrases: args.subAccountPhrases }
          : {}),
      })
    );
    const { next, diff } = mergeBankImportRulesSpec(current.spec, incoming, args.strategy);
    const saved = args.dryRun
      ? {
          spec: next,
          hasStoredRules: current.hasStoredRules,
          updatedAt: current.updatedAt,
          effective: resolveEffectiveRules(next),
        }
      : await saveProfileBankImportRules(c.env.DB, profileId, next);
    const {
      effectiveCategoryRules: _c,
      effectiveTransferRules: _t,
      ...summary
    } = bankImportRulesPayload(saved);
    return guardSize({
      dryRun: args.dryRun,
      strategy: args.strategy,
      diff,
      rules: summary,
    });
  },
});

defineTool({
  name: 'test_bank_import_rules',
  title: 'Test bank import rules against descriptions or recent uncategorized transactions',
  description:
    'Dry-run current vs candidate bank-import category rules against sample descriptions or the profile’s recent uncategorized / "Other" transactions, returning before/after matches, counts, and collision warnings. Each row also says whether its category after the change is set to "excluded" in nameRoles (excludedAfter), and which sub-account phrase it matches, if any (subAccountPhrase: the rule set\'s phrases and every bank\'s built-in wording): such a row imports as a move, never as income or spending.',
  scope: 'read',
  input: z
    .object({
      ...profileArg,
      descriptions: z
        .array(z.string().min(1).max(500))
        .max(200)
        .optional()
        .describe(
          'Explicit transaction descriptions to test. When omitted, tests recent uncategorized/"Other" transactions.'
        ),
      limit: z
        .number()
        .int()
        .min(1)
        .max(200)
        .default(50)
        .describe(
          'Max recent uncategorized/"Other" transactions to pull when descriptions is omitted.'
        ),
      candidate: z
        .object({
          mode: z.enum(['extend', 'replace']).optional(),
          baseGroup: z.enum(['croatian', 'worldwide']).optional(),
          strategy: z.enum(['merge', 'replace']).default('merge'),
          categoryRules: z.array(categoryRuleInputSchema).max(500).optional(),
          nameRoles: nameRolesInputSchema.optional(),
          subAccountPhrases: subAccountPhrasesInputSchema.optional(),
        })
        .strict()
        .optional()
        .describe('Optional candidate rule changes to preview against the current stored rules.'),
    })
    .strict(),
  handler: async (c, args, profileId) => {
    const current = await loadProfileBankImportRules(c.env.DB, profileId);
    const categories = await db.all<{ name: string }>(
      c.env.DB,
      'SELECT name FROM categories WHERE profile_id = ?',
      profileId
    );
    const categoryNames = categories.map((cat) => cat.name);

    let candidateEffective = current.effective;
    let candidateSpec = current.spec;
    if (args.candidate) {
      const incoming = accept(
        checkBankImportRulesSpec({
          version: 1,
          mode: args.candidate.mode ?? current.spec.mode,
          baseGroup: args.candidate.baseGroup ?? current.spec.baseGroup,
          categoryRules: args.candidate.categoryRules ?? [],
          transferRules: current.spec.transferRules,
          ...(args.candidate.nameRoles !== undefined
            ? { nameRoles: args.candidate.nameRoles }
            : {}),
          ...(args.candidate.subAccountPhrases !== undefined
            ? { subAccountPhrases: args.candidate.subAccountPhrases }
            : {}),
        })
      );
      const { next } = mergeBankImportRulesSpec(current.spec, incoming, args.candidate.strategy);
      candidateEffective = resolveEffectiveRules(next);
      candidateSpec = next;
    }

    let samples: Array<{ description: string; counterparty?: string }>;
    let source: 'descriptions' | 'recent_uncategorized';

    if (args.descriptions && args.descriptions.length > 0) {
      source = 'descriptions';
      samples = args.descriptions.map((description) => ({ description }));
    } else {
      source = 'recent_uncategorized';
      const rows = await db.all<{
        description: string | null;
        beneficiary: string | null;
        payor: string | null;
      }>(
        c.env.DB,
        `SELECT t.description, t.beneficiary, t.payor
           FROM transactions t
           LEFT JOIN categories c ON c.id = t.category_id
          WHERE t.profile_id = ?
            AND t.type IN ('expense', 'income')
            AND (t.category_id IS NULL OR lower(trim(c.name)) = 'other')
          ORDER BY t.date DESC, t.id DESC
          LIMIT ?`,
        profileId,
        args.limit
      );
      samples = rows
        .map((r) => ({
          description: (r.description ?? '').trim(),
          counterparty: (r.beneficiary || r.payor || '').trim() || undefined,
        }))
        .filter((s) => s.description || s.counterparty);
    }

    const report = testBankImportRules(
      samples,
      current.effective.categoryRules,
      candidateEffective.categoryRules,
      categoryNames,
      {
        ...(candidateSpec.nameRoles ? { nameRoles: candidateSpec.nameRoles } : {}),
        subAccountPhrases: [
          ...(candidateSpec.subAccountPhrases ?? []),
          ...Object.values(DEFAULT_SUB_ACCOUNT_PHRASES).flat(),
        ],
      }
    );
    return guardSize({ source, ...report });
  },
});
