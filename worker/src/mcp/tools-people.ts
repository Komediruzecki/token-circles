import { z } from 'zod';
import { defineTool, guardSize } from './registry';
import { profileArg } from './args';
import { HttpError, refuse } from '../http';
import * as db from '../db';
import { configuredBaseCurrency } from '../base-currency';
import { requestTimeZone } from '../local-date';
import { recalcGoalsByCategory } from '../recalc-goals';
import { reversibleTransferGroups, unlinkTransferGroups } from '../transfer-halves';
import { ensureLoanCategory } from '../routes/transfers';
import {
  findOrCreatePerson,
  loadPersonLedger,
  loadProfilePeopleSummary,
  loadUnnamedLoanRows,
  mergePeopleRecords,
} from '../routes/people';
import {
  assignChronologicalLoanRoles,
  LOAN_ROLES,
  PERSON_MESSAGES,
  personNameKey,
  validateTransactionLoanFields,
  type LoanRole,
  type PersonRecord,
} from '../../../shared/peopleLedger';
import { FORGIVE_MESSAGES } from '../../../shared/peopleForgive';

defineTool({
  name: 'list_people',
  title: 'List people and open loan balances',
  description:
    'List everyone in Who owes whom for the profile, with their per-currency open balances (positive = they owe you, negative = you owe them, never converted across currencies), last activity date, row count, role-disagreement flag count, any unlinked household members with cross-profile transfers, and the count/totals of unnamed loan rows.',
  scope: 'read',
  input: z.object({ ...profileArg }).strict(),
  handler: async (c, _args, profileId) => {
    // HH-207: the MCP server reaches the token owner's own profiles only, so it names no profile
    // another account owns.
    const summary = await loadProfilePeopleSummary(c.env.DB, c.get('userId'), profileId, {
      ownProfileNamesOnly: true,
    });
    return guardSize(summary);
  },
});

defineTool({
  name: 'get_person_rows',
  title: 'Get chronological loan rows for a person or unnamed loans',
  description:
    'Read the chronological loan ledger for one person (by personId or personName) including running per-currency open balance after each row and any role-disagreement flags, or pass unnamed: true to read loan rows that do not name a person yet.',
  scope: 'read',
  input: z
    .object({
      ...profileArg,
      personId: z.number().int().positive().optional(),
      personName: z.string().trim().min(1).max(120).optional(),
      unnamed: z.literal(true).optional(),
    })
    .strict()
    .refine(
      (args) =>
        Number(args.personId !== undefined) +
          Number(args.personName !== undefined) +
          Number(args.unnamed === true) ===
        1,
      { message: 'Provide exactly one of personId, personName, or unnamed: true.' }
    ),
  handler: async (c, args, profileId) => {
    if (args.unnamed) {
      return guardSize(await loadUnnamedLoanRows(c.env.DB, profileId));
    }
    let personId = args.personId;
    if (personId === undefined && args.personName !== undefined) {
      const found = await db.first<{ id: number }>(
        c.env.DB,
        'SELECT id FROM people WHERE profile_id = ? AND name_key = ?',
        profileId,
        personNameKey(args.personName)
      );
      if (!found) {
        throw new HttpError(404, `No person named "${args.personName.trim()}" in this profile.`);
      }
      personId = found.id;
    }
    const ledger = await loadPersonLedger(c.env.DB, c.get('userId'), profileId, personId!, {
      ownProfileNamesOnly: true,
    });
    if (!ledger) throw new HttpError(404, 'Person not found.');
    return guardSize(ledger);
  },
});

defineTool({
  name: 'mark_loan_rows',
  title: 'Mark transactions as loan rows',
  description:
    'Move existing expense/income transactions into a loan category (creating one with holds_loans and exclude_from_totals if needed), optionally name a person (by personId or personName), and assign chronological loan roles. Defaults to dryRun: true so you can inspect the plan before writing.',
  scope: 'write',
  input: z
    .object({
      ...profileArg,
      transactionIds: z.array(z.number().int().positive()).min(1).max(500),
      personId: z.number().int().positive().optional(),
      personName: z.string().trim().min(1).max(120).optional(),
      loanRole: z.enum(LOAN_ROLES).optional(),
      dryRun: z.boolean().default(true),
    })
    .strict()
    .refine((args) => !(args.personId !== undefined && args.personName !== undefined), {
      message: 'Provide either personId or personName, not both.',
    }),
  handler: async (c, args, profileId) => {
    const uniqueIds = [...new Set(args.transactionIds)];
    const rows: Array<{
      id: number;
      date: string;
      description: string;
      type: string;
      amount: number;
      currency: string | null;
      category_id: number | null;
      transfer_group_id: string | null;
      forgives_person_id: number | null;
      category_holds_loans: number;
    }> = [];

    for (let i = 0; i < uniqueIds.length; i += 80) {
      const chunk = uniqueIds.slice(i, i + 80);
      const ph = db.inList(chunk);
      const batch = await db.all<(typeof rows)[number]>(
        c.env.DB,
        `SELECT t.id, t.date, t.description, t.type, t.amount, t.currency, t.category_id,
                t.transfer_group_id, t.forgives_person_id,
                COALESCE(c.holds_loans, 0) AS category_holds_loans
           FROM transactions t
           LEFT JOIN categories c ON t.category_id = c.id AND c.profile_id = t.profile_id
          WHERE t.profile_id = ? AND t.id ${ph.sql}`,
        profileId,
        ph.param
      );
      rows.push(...batch);
    }
    if (rows.length === 0) {
      throw new HttpError(404, 'No matching transactions found in this profile.');
    }

    for (const row of rows) {
      // A forgive row stays spending: moving it into loans would count it twice.
      if (row.forgives_person_id != null) {
        throw refuse({ transactionIds: FORGIVE_MESSAGES.rowForgives });
      }
      if (row.type !== 'expense' && row.type !== 'income') {
        throw new HttpError(
          400,
          'Only money out (expense) and money in (income) transactions can be marked as loans.'
        );
      }
      if (args.loanRole) {
        const errs = validateTransactionLoanFields({
          type: row.type,
          categoryHoldsLoans: true,
          personId: null,
          loanRole: args.loanRole,
        });
        if (Object.keys(errs).length > 0) throw refuse(errs);
      }
    }

    const linked = rows.filter((r) => r.transfer_group_id);
    const reversible =
      linked.length > 0
        ? await reversibleTransferGroups(
            c.env.DB,
            linked.map((r) => ({ id: r.id, transfer_group_id: r.transfer_group_id }))
          )
        : new Set<string>();
    if (reversible.size > 0) {
      throw new HttpError(
        409,
        'One or more selected rows are part of an active cross-profile transfer and cannot be marked as one-sided loans.'
      );
    }
    const unlinkGroups = [...new Set(linked.map((r) => String(r.transfer_group_id)))];

    let existingPerson: PersonRecord | null = null;
    let wouldCreatePerson = false;
    if (args.personId !== undefined) {
      existingPerson = await db.first<PersonRecord>(
        c.env.DB,
        'SELECT id, profile_id, name, name_key, note, linked_profile_id, created_at, updated_at FROM people WHERE id = ? AND profile_id = ?',
        args.personId,
        profileId
      );
      if (!existingPerson) throw refuse({ person_id: PERSON_MESSAGES.person });
    } else if (args.personName !== undefined) {
      const key = personNameKey(args.personName);
      existingPerson = await db.first<PersonRecord>(
        c.env.DB,
        'SELECT id, profile_id, name, name_key, note, linked_profile_id, created_at, updated_at FROM people WHERE profile_id = ? AND name_key = ?',
        profileId,
        key
      );
      if (!existingPerson) wouldCreatePerson = true;
    }

    const fallbackCurrency = (await configuredBaseCurrency(c.env.DB, profileId)) ?? 'EUR';
    let inferredRoles: Map<number, LoanRole> | null = null;
    if (!args.loanRole && (existingPerson || wouldCreatePerson)) {
      const priorRows = existingPerson
        ? ((await loadPersonLedger(c.env.DB, c.get('userId'), profileId, existingPerson.id))
            ?.rows ?? [])
        : [];
      inferredRoles = assignChronologicalLoanRoles(
        priorRows,
        rows.map((r) => ({
          id: r.id,
          date: r.date,
          type: r.type,
          amount: Number(r.amount) || 0,
          currency: r.currency ?? fallbackCurrency,
        })),
        fallbackCurrency
      );
    }

    const planRows = rows.map((row) => ({
      id: row.id,
      date: row.date,
      description: row.description,
      type: row.type,
      amount: row.amount,
      currency: row.currency ?? fallbackCurrency,
      loanRole: (args.loanRole ??
        inferredRoles?.get(row.id) ??
        (row.type === 'expense' ? 'lent' : 'borrowed')) as LoanRole,
    }));

    if (args.dryRun) {
      return guardSize({
        dryRun: true,
        count: planRows.length,
        person: existingPerson
          ? { id: existingPerson.id, name: existingPerson.name }
          : args.personName
            ? { id: null, name: args.personName.trim() }
            : null,
        wouldCreatePerson,
        rows: planRows,
      });
    }

    const resolvedPerson =
      existingPerson ??
      (args.personName ? await findOrCreatePerson(c.env.DB, profileId, args.personName) : null);

    const needsExpenseCat = rows.some((r) => r.type === 'expense' && !r.category_holds_loans);
    const needsIncomeCat = rows.some((r) => r.type === 'income' && !r.category_holds_loans);
    const expenseCatId = needsExpenseCat
      ? await ensureLoanCategory(c.env.DB, profileId, 'expense')
      : null;
    const incomeCatId = needsIncomeCat
      ? await ensureLoanCategory(c.env.DB, profileId, 'income')
      : null;

    const affectedCats = new Set<number>();
    const stmts: D1PreparedStatement[] = [];
    if (unlinkGroups.length > 0) stmts.push(unlinkTransferGroups(c.env.DB, unlinkGroups));
    const roleById = new Map(planRows.map((r) => [r.id, r.loanRole]));
    for (const row of rows) {
      const targetCatId = row.category_holds_loans
        ? (row.category_id as number)
        : row.type === 'expense'
          ? (expenseCatId as number)
          : (incomeCatId as number);
      if (row.category_id != null) affectedCats.add(row.category_id);
      affectedCats.add(targetCatId);
      stmts.push(
        c.env.DB.prepare(
          "UPDATE transactions SET category_id = ?, person_id = ?, loan_role = ?, updated_at = datetime('now') WHERE id = ? AND profile_id = ?"
        ).bind(targetCatId, resolvedPerson?.id ?? null, roleById.get(row.id)!, row.id, profileId)
      );
    }
    for (let i = 0; i < stmts.length; i += 100) {
      await c.env.DB.batch(stmts.slice(i, i + 100));
    }
    for (const catId of affectedCats) {
      await recalcGoalsByCategory(c.env.DB, catId, [profileId], requestTimeZone(c));
    }

    return guardSize({
      dryRun: false,
      updated: rows.length,
      person: resolvedPerson ? { id: resolvedPerson.id, name: resolvedPerson.name } : null,
      rows: planRows,
    });
  },
});

defineTool({
  name: 'merge_people',
  title: 'Merge two people into one',
  description:
    'Move every loan row from sourcePersonId onto intoPersonId, preserve notes and linked household profile if blank on the target, and delete the source person. Defaults to dryRun: true so you can confirm the merge before writing.',
  scope: 'write',
  input: z
    .object({
      ...profileArg,
      sourcePersonId: z.number().int().positive(),
      intoPersonId: z.number().int().positive(),
      dryRun: z.boolean().default(true),
    })
    .strict(),
  handler: async (c, args, profileId) => {
    if (args.sourcePersonId === args.intoPersonId) {
      throw refuse({ into_person_id: PERSON_MESSAGES.mergeSame });
    }
    const [source, target] = await Promise.all([
      db.first<PersonRecord>(
        c.env.DB,
        'SELECT id, profile_id, name, name_key, note, linked_profile_id FROM people WHERE id = ? AND profile_id = ?',
        args.sourcePersonId,
        profileId
      ),
      db.first<PersonRecord>(
        c.env.DB,
        'SELECT id, profile_id, name, name_key, note, linked_profile_id FROM people WHERE id = ? AND profile_id = ?',
        args.intoPersonId,
        profileId
      ),
    ]);
    if (!source) throw new HttpError(404, 'Source person not found.');
    if (!target) throw new HttpError(404, 'Target person not found.');

    const countRow = await db.first<{ c: number }>(
      c.env.DB,
      'SELECT COUNT(*) AS c FROM transactions WHERE profile_id = ? AND (person_id = ? OR forgives_person_id = ?)',
      profileId,
      source.id,
      source.id
    );
    const rowsToMove = countRow?.c ?? 0;

    if (args.dryRun) {
      return {
        dryRun: true,
        source: { id: source.id, name: source.name },
        into: { id: target.id, name: target.name },
        rowsToMove,
      };
    }

    const res = await mergePeopleRecords(c.env.DB, profileId, source.id, target.id);
    return {
      dryRun: false,
      mergedRows: res.merged_rows,
      intoPersonId: res.target.id,
      intoPersonName: res.target.name,
      deletedPersonId: res.source.id,
    };
  },
});
