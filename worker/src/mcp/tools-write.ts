import { z } from 'zod';
import { hasLiveWord, stopWordsSoftly } from '../remembered';
import { defaultDriftCheck } from '../../../shared/balanceAnchors';
import { defineTool } from './registry';
import { executeImport } from '../routes/imports';
import { CLEAR_FILED } from '../filed-by';
import { recalcGoalsByCategory } from '../recalc-goals';
import { currencyForToolAccount } from '../base-currency';
import { HttpError, accept, refuse } from '../http';
import * as db from '../db';
import { localMonth, requestTimeZone } from '../local-date';
import {
  ACCOUNT_TYPES,
  ACCOUNT_TYPE_WORDS,
  DEFAULT_ACCOUNT_TYPE,
} from '../../../shared/accountSchema';
import { BUDGET_MESSAGES, checkBudgetCreate } from '../../../shared/budgetSchema';
import { addCalendarMonths } from '../../../shared/calendarMonths';
import { checkTagCreate, clashingTagName, defaultTagColor } from '../../../shared/tagSchema';
import { LOAN_ROLES } from '../../../shared/peopleLedger';

// Write tools: append plus curate. No arbitrary update or delete -- an agent should be able to
// add rows and to act on its own analysis, and its mistakes should stay additive and reversible
// (undo_import is the one delete, and it is scoped to a batch id).

import { profileArg, DATE } from './args';

const quoted = (names: readonly string[]) => names.map((name) => `"${name}"`);

/** "giro (a current account), savings (a savings account), ...": every type the app has. */
const TYPES_IN_WORDS = ACCOUNT_TYPES.map((type) => `${type} (${ACCOUNT_TYPE_WORDS[type]})`).join(
  ', '
);

/** The refusal for rows that name accounts the profile does not have. */
function unknownAccounts(unknown: readonly string[], existing: readonly string[]): string {
  const missing = quoted(unknown);
  const which =
    missing.length === 1
      ? missing[0]
      : `${missing.slice(0, -1).join(', ')} or ${missing[missing.length - 1]}`;
  const have =
    existing.length > 0
      ? `Its accounts are ${quoted(existing).join(', ')}.`
      : 'It has no accounts yet.';
  return `This profile has no account named ${which}. ${have} Create an account with create_account first, or leave accountName out. Nothing was added.`;
}

defineTool({
  name: 'create_transactions',
  title: 'Create transactions',
  description:
    'Add transactions in bulk. Duplicates of rows already present are skipped rather than inserted, so re-sending an overlapping batch is safe. Use this for data you parsed yourself (a PDF statement, a scraped page); for a CSV or XLSX file use prepare_import instead, which does not push the file through your context.',
  scope: 'write',
  input: z
    .object({
      ...profileArg,
      transactions: z
        .array(
          z.object({
            date: z.string().regex(DATE),
            description: z.string().min(1).max(500),
            amount: z.number().describe('Negative for an expense, positive for income.'),
            type: z.enum(['income', 'expense', 'transfer']).default('expense'),
            currency: z.string().length(3).optional(),
            accountName: z
              .string()
              .max(200)
              .optional()
              .describe(
                'The name of an account in the profile (list_reference_data lists them), any case. A name that matches none is refused: create the account with create_account first.'
              ),
            categoryName: z
              .string()
              .max(200)
              .optional()
              .describe(
                'Existing categories only. Left out, the row is filed as earlier rows of that payee are, or left without a category when they do not agree.'
              ),
            beneficiary: z.string().max(200).optional(),
            notes: z.string().max(1000).optional(),
            personName: z
              .string()
              .max(120)
              .optional()
              .describe('Optional person name when the category holds loans.'),
            loanRole: z
              .enum(LOAN_ROLES)
              .optional()
              .describe(
                'Optional loan role (lent, borrowed, repaid) when the category holds loans.'
              ),
          })
        )
        .min(1)
        .max(500),
      joins: z
        .enum(['sure'])
        .optional()
        .describe(
          'sure: a row that surely is a payment already in the app (same account and amount, at most 5 days apart, nothing speaking against it) joins that payment instead of coming in twice. Left out, every row comes in and the look-alikes are named.'
        ),
    })
    .strict(),
  handler: async (c, args, profileId) => {
    // Every account a row names must already exist. executeImport creates none here (no
    // categoryTypes), so a row naming an account that was not there landed with no account at
    // all, while this tool's description promised one would be created. The call is refused
    // before anything is written, and says which accounts there are, so an agent can correct it.
    const named = [
      ...new Set(args.transactions.map((t) => t.accountName?.trim() ?? '').filter(Boolean)),
    ];
    if (named.length > 0) {
      const accounts = await db.all<{ name: string }>(
        c.env.DB,
        'SELECT name FROM accounts WHERE profile_id = ? ORDER BY name',
        profileId
      );
      // Matched as executeImport matches them: trimmed, any case.
      const known = new Set(accounts.map((a) => a.name.trim().toLowerCase()));
      const unknown = named.filter((name) => !known.has(name.toLowerCase()));
      if (unknown.length > 0) {
        throw new HttpError(
          400,
          unknownAccounts(
            unknown,
            accounts.map((a) => a.name)
          )
        );
      }
    }

    // Routed through executeImport rather than a hand-written INSERT: that path already owns
    // account resolution, the multiplicity-aware duplicate check, category gating and the
    // balance recompute. A second insert path would drift from the transaction invariants.
    //
    // The account column is `means_of_payment`, NOT `account` -- that is the column
    // executeImport resolves account names from (see offerAccount / mopName in imports.ts).
    const mapping: Record<string, number> = {
      date: 0,
      description: 1,
      amount: 2,
      type: 3,
      currency: 4,
      means_of_payment: 5,
      category: 6,
      beneficiary: 7,
      notes: 8,
      person: 9,
      loan_role: 10,
    };
    const rows = args.transactions.map((t) => [
      t.date,
      t.description,
      String(t.amount),
      t.type,
      t.currency ?? '',
      t.accountName ?? '',
      t.categoryName ?? '',
      t.beneficiary ?? '',
      t.notes ?? '',
      t.personName ?? '',
      t.loanRole ?? '',
    ]);

    const tokenId = c.get('token')?.tokenId;
    const outcome = await executeImport(c.env.DB, profileId, {
      rows,
      mapping,
      importId: crypto.randomUUID(),
      // Each row's source record says an agent added it, and with which API token.
      source: { kind: 'mcp', ref: tokenId ? `token:${tokenId}` : null },
      // Categories must already exist: an agent inventing a taxonomy row by row is exactly
      // what the import gate refuses, and the same reasoning applies here.
      approvedCategories: [],
      // The caller's calendar: X-Time-Zone, else the zone their app last sent, else UTC's
      // (docs/mcp-server.md, "Dates"). Every row carries its own date and no categoryTypes means
      // no account is created, so it only reads a date cell that is an instant.
      timeZone: requestTimeZone(c),
      // Asked for, the sure look-alikes join the payment they look like (shared/joinedLines.ts).
      ...(args.joins ? { joins: args.joins } : {}),
    });
    if (outcome.status >= 400) {
      throw new HttpError(outcome.status, String(outcome.body.error ?? 'Could not create rows'));
    }
    const body = outcome.body;
    return {
      imported: Number(body.imported ?? 0),
      duplicates: Number(body.duplicates ?? 0),
      skipped: Number(body.skipped ?? 0),
      accountsCreated: Number(body.accounts_created ?? 0),
      // Rows that recorded a move another row already records, linked into its transfer, and
      // pairs left in the transfers to check (list_transfer_reviews).
      linked: Number(body.linked ?? 0),
      toCheck: Number(body.to_check ?? 0),
      // Rows that joined a payment already in the app, with no row of their own.
      joined: Number(body.joined ?? 0),
      // Rows left without a category, for the person or categorize_transactions.
      withoutCategory: Number(body.without_category ?? 0),
    };
  },
});

defineTool({
  name: 'create_account',
  title: 'Create an account',
  description: `Create an account in the profile: ${TYPES_IN_WORDS}. Returns its id, which create_transactions and list_transactions take, and its currency.`,
  scope: 'write',
  input: z
    .object({
      ...profileArg,
      name: z.string().min(1).max(200),
      // The app's own list (shared/accountSchema.ts). Any string used to be stored, and one type
      // the app did not have emptied its account list.
      type: z.enum(ACCOUNT_TYPES).default(DEFAULT_ACCOUNT_TYPE).describe(`${TYPES_IN_WORDS}.`),
      // Balances add up in the profile's currency whatever the account says, so there is no second
      // one (base-currency.ts). Any three letters used to be stored, and EUR when none were given.
      currency: z
        .string()
        .regex(/^[A-Za-z]{3}$/, 'Use a three-letter currency code, like EUR.')
        .optional()
        .describe(
          "Leave it out: the account gets the profile's currency, the only one its accounts can have. Another one is refused."
        ),
      bankName: z.string().max(200).optional(),
      startingBalance: z.number().default(0),
    })
    .strict(),
  handler: async (c, args, profileId) => {
    const existing = await db.first<{ id: number }>(
      c.env.DB,
      'SELECT id FROM accounts WHERE profile_id = ? AND lower(name) = lower(?)',
      profileId,
      args.name
    );
    if (existing) throw new HttpError(409, `An account named "${args.name}" already exists.`);
    const currency = await currencyForToolAccount(c.env.DB, profileId, args.currency);

    const res = await db.insert(c.env.DB, 'accounts', {
      name: args.name,
      type: args.type,
      currency,
      bank_name: args.bankName ?? '',
      balance: args.startingBalance,
      starting_balance: args.startingBalance,
      // The drift check starts off for a brokerage account until price feeds exist (decision 11).
      drift_check: defaultDriftCheck(args.type),
      profile_id: profileId,
    });
    return { id: Number(res.meta.last_row_id), name: args.name, currency };
  },
});

defineTool({
  name: 'categorize_transactions',
  title: 'Categorize transactions',
  description:
    'Set the category, and optionally add tags, on transactions you name by id. This is how you act on your own analysis. To make the change apply to future transactions too, follow it with upsert_tag_rule.',
  scope: 'write',
  input: z
    .object({
      ...profileArg,
      transactionIds: z.array(z.number().int()).min(1).max(500),
      categoryId: z.number().int().optional(),
      addTagIds: z.array(z.number().int()).max(20).optional(),
    })
    .strict(),
  handler: async (c, args, profileId) => {
    if (args.categoryId === undefined && !args.addTagIds?.length) {
      throw new HttpError(400, 'Provide categoryId, addTagIds, or both.');
    }
    let targetCatHoldsLoans = false;
    if (args.categoryId !== undefined) {
      const owned = await db.first<{ holds_loans: number | null }>(
        c.env.DB,
        'SELECT holds_loans FROM categories WHERE id = ? AND profile_id = ?',
        args.categoryId,
        profileId
      );
      if (!owned) throw new HttpError(403, 'That category does not belong to this profile.');
      targetCatHoldsLoans = Boolean(owned.holds_loans);
    }
    for (const tagId of args.addTagIds ?? []) {
      const owned = await db.first(
        c.env.DB,
        'SELECT 1 AS ok FROM tags WHERE id = ? AND profile_id = ?',
        tagId,
        profileId
      );
      if (!owned) throw new HttpError(403, `Tag ${tagId} does not belong to this profile.`);
    }

    const placeholders = db.inList(args.transactionIds);
    let updated = 0;
    if (args.categoryId !== undefined) {
      // The tool files for the person (shared/filedBy.ts), so a row it moves against a remembered
      // word stops that word, as a hand edit does. Read only when the profile has a live word, and
      // soft: the categories are what this call is for.
      const before = await (async () => {
        if (!(await hasLiveWord(c.env.DB, profileId))) return [];
        return db.all<{ id: number; category_id: number | null }>(
          c.env.DB,
          `SELECT id, category_id FROM transactions WHERE profile_id = ? AND id ${placeholders.sql}`,
          profileId,
          placeholders.param
        );
      })().catch(() => []);
      const sql = targetCatHoldsLoans
        ? `UPDATE transactions SET category_id = ?, ${CLEAR_FILED}
            WHERE profile_id = ? AND id ${placeholders.sql}`
        : `UPDATE transactions SET category_id = ?, ${CLEAR_FILED},
                  person_id = NULL, loan_role = NULL
            WHERE profile_id = ? AND id ${placeholders.sql}`;
      const res = await db.run(c.env.DB, sql, args.categoryId, profileId, placeholders.param);
      updated = res.meta.changes ?? 0;
      // Savings goals track category totals; the transactions routes recalc after any category
      // change, and skipping it here would leave goals stale in a way nothing surfaces.
      // Argument order is (db, categoryId, profileIds) -- easy to get backwards.
      await recalcGoalsByCategory(c.env.DB, args.categoryId, [profileId]);
      await stopWordsSoftly(
        c.env.DB,
        profileId,
        before.map((row) => [row.id, row.category_id] as const)
      );
    }

    let tagged = 0;
    for (const tagId of args.addTagIds ?? []) {
      const res = await db.run(
        c.env.DB,
        `INSERT OR IGNORE INTO transaction_tags (transaction_id, tag_id)
         SELECT id, ? FROM transactions WHERE profile_id = ? AND id ${placeholders.sql}`,
        tagId,
        profileId,
        placeholders.param
      );
      tagged += res.meta.changes ?? 0;
    }
    return { updated, tagged, requested: args.transactionIds.length };
  },
});

defineTool({
  name: 'upsert_tag_rule',
  title: 'Save a tagging rule',
  description:
    'Create or update a rule that tags matching transactions automatically, now and in future. Use this to persist a categorization insight instead of only fixing the rows in front of you. The tag is found by its name in any case, and created, with a name of up to 50 characters, when the profile has none by that name.',
  scope: 'write',
  input: z
    .object({
      ...profileArg,
      tagName: z.string().min(1).max(100),
      name: z.string().min(1).max(200).describe('Human label for the rule.'),
      criteria: z
        .record(z.string(), z.unknown())
        .describe('Rule criteria object as defined by shared/tagRules.ts.'),
      autoApply: z.boolean().default(true),
    })
    .strict(),
  handler: async (c, args, profileId) => {
    // The profile's tag of that name, in any case and with any space around it, as the Tags page
    // finds a name taken; a new one is checked and coloured as the Tags page creates one.
    const own = await db.all<{ id: number; name: string }>(
      c.env.DB,
      'SELECT id, name FROM tags WHERE profile_id = ? ORDER BY id',
      profileId
    );
    const taken = clashingTagName(own, args.tagName);
    let tag = taken === null ? undefined : own.find((row) => row.name === taken);
    if (!tag) {
      const { name, color } = accept(
        checkTagCreate({ name: args.tagName }, defaultTagColor(own.length))
      );
      const created = await db.insert(c.env.DB, 'tags', { name, color, profile_id: profileId });
      tag = { id: Number(created.meta.last_row_id), name };
    }

    const existing = await db.first<{ id: number }>(
      c.env.DB,
      'SELECT id FROM tag_rules WHERE profile_id = ? AND tag_id = ? AND name = ?',
      profileId,
      tag.id,
      args.name
    );
    const criteria = JSON.stringify(args.criteria);
    if (existing) {
      await db.update(
        c.env.DB,
        'tag_rules',
        { criteria, auto_apply: args.autoApply ? 1 : 0 },
        'id = ? AND profile_id = ?',
        existing.id,
        profileId
      );
      return { tagId: tag.id, ruleId: existing.id, created: false };
    }
    const created = await db.insert(c.env.DB, 'tag_rules', {
      profile_id: profileId,
      tag_id: tag.id,
      name: args.name,
      criteria,
      auto_apply: args.autoApply ? 1 : 0,
    });
    return { tagId: tag.id, ruleId: Number(created.meta.last_row_id), created: true };
  },
});

defineTool({
  name: 'upsert_budget',
  title: 'Create or adjust a budget',
  description:
    'Set the budget amount for a category and period, creating it if there is none. Use this to act on a recommendation about spending limits.',
  scope: 'write',
  // The amount and the start date are the app's to check (shared/budgetSchema.ts): zero or more,
  // to the cent, and a real date. The tool took any positive number and any date-shaped text.
  input: z
    .object({
      ...profileArg,
      categoryId: z.number().int(),
      amount: z.number(),
      period: z.enum(['monthly', 'yearly']).default('monthly'),
      startDate: z.string(),
    })
    .strict(),
  handler: async (c, args, profileId) => {
    const budget = accept(
      checkBudgetCreate(
        {
          category_id: args.categoryId,
          amount: args.amount,
          period: args.period,
          start_date: args.startDate,
        },
        { monthStart: `${localMonth(c)}-01` }
      )
    );
    // Another profile's category is refused at the category, as the app's budget routes refuse it.
    if (!(await db.categoryBelongsToProfile(c.env.DB, budget.category_id, profileId))) {
      throw refuse({ category_id: BUDGET_MESSAGES.category });
    }

    // The budget its month (a yearly one, its year) already has, whatever day that one starts, as
    // the app's Allocate finds it: matched on the exact date, a second budget was added. Of two, the
    // one saved last, which the Budgets page shows (shared/budgetSavedOrder.ts).
    const from =
      budget.period === 'yearly'
        ? `${budget.start_date.slice(0, 4)}-01-01`
        : `${budget.start_date.slice(0, 7)}-01`;
    const existing = await db.first<{ id: number }>(
      c.env.DB,
      `SELECT id FROM budgets
        WHERE profile_id = ? AND category_id = ? AND period = ? AND start_date >= ? AND start_date < ?
        ORDER BY replace(substr(created_at, 1, 19), 'T', ' ') DESC, id DESC`,
      profileId,
      budget.category_id,
      budget.period,
      from,
      addCalendarMonths(from, budget.period === 'yearly' ? 12 : 1)
    );
    if (existing) {
      await db.update(
        c.env.DB,
        'budgets',
        { amount: budget.amount },
        'id = ? AND profile_id = ?',
        existing.id,
        profileId
      );
      return { id: existing.id, created: false, amount: budget.amount };
    }
    const created = await db.insert(c.env.DB, 'budgets', {
      profile_id: profileId,
      category_id: budget.category_id,
      amount: budget.amount,
      period: budget.period,
      start_date: budget.start_date,
    });
    return { id: Number(created.meta.last_row_id), created: true, amount: budget.amount };
  },
});
