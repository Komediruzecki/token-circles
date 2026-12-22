/**
 * Net worth's rows on the Worker: the accounts and loans of the profiles a read covers, handed to
 * the one rule both runtimes use (shared/netWorth.ts). Local-first reads its own in
 * frontend/src/core/storage/handlers/netWorth.ts.
 */
import * as db from './db';
import { refuse } from './http';
import { anchorsByAccount, rowEffects } from '../../shared/balanceAnchors';
import type { AnchorLike, LedgerRow, RowEffect } from '../../shared/balanceAnchors';
import { dayOfInstant } from '../../shared/calendarDate';
import { bankTermsOf } from '../../shared/loanSchedule';
import type { LoanPrepayment, LoanRatePeriod } from '../../shared/loanSchedule';
import { LOAN_MESSAGES } from '../../shared/loanSchema';
import {
  isPropertyAccount,
  netWorthBook,
  PROPERTY_ACCOUNT_TYPE,
  propertySwitchAfterLoanWrite,
} from '../../shared/netWorth';
import type { NetWorthAccount, NetWorthBook, NetWorthLoan } from '../../shared/netWorth';

export interface NetWorthAccountRow extends NetWorthAccount {
  name: string;
  type: string;
  currency: string;
  balance: number | null;
  profile_id: number;
}

export interface NetWorthLoanRow extends NetWorthLoan {
  name: string;
  profile_id: number;
}

export interface NetWorthRows {
  accounts: NetWorthAccountRow[];
  loans: NetWorthLoanRow[];
  book: NetWorthBook;
}

/** Rows grouped by their loan_id. */
function byLoan<T extends { loan_id: number }>(rows: readonly T[]): Map<number, T[]> {
  const groups = new Map<number, T[]>();
  for (const row of rows) {
    const group = groups.get(row.loan_id);
    if (group) group.push(row);
    else groups.set(row.loan_id, [row]);
  }
  return groups;
}

/**
 * The accounts and loans of `pids`, and the book that answers net worth for any day. `timeZone`
 * gives a property made without a starting date or a check the day it was made. With `history`,
 * each property carries its balance checks and rows, so its value on a day in the past is its own;
 * without, every day reads its stored balance.
 */
export async function loadNetWorth(
  DB: D1Database,
  pids: readonly number[],
  timeZone: string,
  options: { history?: boolean } = {}
): Promise<NetWorthRows> {
  const inClause = db.inList(pids);
  const [accountRows, loanRows, ratePeriods, prepayments] = await Promise.all([
    db.all<NetWorthAccountRow & { created_at?: string | null }>(
      DB,
      `SELECT id, name, type, currency, balance, starting_balance, starting_date, in_net_worth,
              created_at, profile_id
         FROM accounts WHERE profile_id ${inClause.sql}`,
      inClause.param
    ),
    db.all<Record<string, any>>(
      DB,
      `SELECT * FROM loans WHERE profile_id ${inClause.sql} ORDER BY created_at DESC, id DESC`,
      inClause.param
    ),
    db.all<LoanRatePeriod & { loan_id: number }>(
      DB,
      `SELECT loan_id, rate, start_month, end_month FROM loan_rate_periods
        WHERE loan_id IN (SELECT id FROM loans WHERE profile_id ${inClause.sql})
        ORDER BY start_month, id`,
      inClause.param
    ),
    db.all<LoanPrepayment & { loan_id: number }>(
      DB,
      `SELECT loan_id, month, amount, note, paid_on FROM loan_prepayments
        WHERE loan_id IN (SELECT id FROM loans WHERE profile_id ${inClause.sql})
        ORDER BY month, id`,
      inClause.param
    ),
  ]);

  const accounts: NetWorthAccountRow[] = accountRows.map(({ created_at, ...row }) => ({
    ...row,
    ...(isPropertyAccount(row.type) && created_at
      ? { created_day: dayOfInstant(created_at, timeZone) }
      : {}),
  }));

  const propertyIds = accounts.filter((a) => isPropertyAccount(a.type)).map((a) => a.id);
  if (options.history && propertyIds.length > 0) {
    const ids = db.inList(propertyIds);
    const [anchors, moved] = await Promise.all([
      db.all<AnchorLike>(
        DB,
        `SELECT id, account_id, as_of_date, balance, source FROM account_anchors
          WHERE account_id ${ids.sql} ORDER BY as_of_date, id`,
        ids.param
      ),
      db.all<LedgerRow>(
        DB,
        `SELECT account_id, transfer_account_id, type, amount, amount_local, date, transfer_date
           FROM transactions
          WHERE profile_id ${inClause.sql}
            AND (account_id ${ids.sql} OR transfer_account_id ${ids.sql})`,
        inClause.param,
        ids.param,
        ids.param
      ),
    ]);
    const anchorsOf = anchorsByAccount(anchors);
    const effectsOf = new Map<number, RowEffect[]>();
    for (const row of moved) {
      for (const effect of rowEffects(row)) {
        const list = effectsOf.get(effect.accountId);
        if (list) list.push(effect);
        else effectsOf.set(effect.accountId, [effect]);
      }
    }
    for (const account of accounts) {
      if (!isPropertyAccount(account.type)) continue;
      account.anchors = anchorsOf.get(account.id) ?? [];
      account.effects = effectsOf.get(account.id) ?? [];
    }
  }

  const periodsOf = byLoan(ratePeriods);
  const extrasOf = byLoan(prepayments);
  const loans: NetWorthLoanRow[] = loanRows.map((loan) => ({
    id: loan.id,
    name: String(loan.name ?? ''),
    profile_id: loan.profile_id,
    in_net_worth: loan.in_net_worth,
    property_account_id: loan.property_account_id,
    engine: {
      principal: loan.principal,
      interest_rate: loan.interest_rate,
      start_date: loan.start_date,
      term_months: loan.term_months,
      rate_periods: periodsOf.get(loan.id) ?? [],
      prepayments: extrasOf.get(loan.id) ?? [],
      ...bankTermsOf(loan),
    },
  }));

  return { accounts, loans, book: netWorthBook(accounts, loans) };
}

/**
 * Refuses a loan's `property_account_id` that is not a property account of the loan's own
 * profile, at the field, as a 400.
 */
export async function checkLoanProperty(
  DB: D1Database,
  profileId: number,
  accountId: number | null | undefined
): Promise<void> {
  if (accountId === null || accountId === undefined) return;
  const account = await db.first<{ id: number }>(
    DB,
    'SELECT id FROM accounts WHERE id = ? AND profile_id = ? AND type = ?',
    accountId,
    profileId,
    PROPERTY_ACCOUNT_TYPE
  );
  if (!account) throw refuse({ property_account_id: LOAN_MESSAGES.propertyAccount });
}

/**
 * After a loan's write, its property's switch follows the loan's answer (shared/netWorth.ts
 * propertySwitchAfterLoanWrite): a home and its loan count together, or not at all.
 */
export async function followLoanWithProperty(
  DB: D1Database,
  profileId: number,
  edit: Readonly<Record<string, unknown>>,
  loanAfter: Readonly<Record<string, unknown>>
): Promise<void> {
  const change = propertySwitchAfterLoanWrite(edit, loanAfter);
  if (!change) return;
  await db.run(
    DB,
    'UPDATE accounts SET in_net_worth = ? WHERE id = ? AND profile_id = ? AND type = ?',
    change.in_net_worth,
    change.account_id,
    profileId,
    PROPERTY_ACCOUNT_TYPE
  );
}
