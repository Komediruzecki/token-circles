import { UNCHOSEN_CURRENCY } from '../../shared/accountCurrency';
import {
  baseCurrencyLocked,
  readCurrencyCode,
  SETTINGS_MESSAGES,
} from '../../shared/settingsSchema';
import { normalizeCurrencyCode } from './currency';
import * as db from './db';
import { HttpError, refuse } from './http';

export async function configuredBaseCurrency(
  DB: D1Database,
  profileId: number
): Promise<string | null> {
  const row = await db.first<{ value: string }>(
    DB,
    "SELECT value FROM settings WHERE profile_id = ? AND key = 'currency'",
    profileId
  );
  return row?.value ? normalizeCurrencyCode(row.value, 'EUR') : null;
}

async function persistBaseCurrency(
  DB: D1Database,
  profileId: number,
  currency: string,
  relabelAccounts: boolean
): Promise<void> {
  await db.run(
    DB,
    'INSERT OR REPLACE INTO settings (key, value, profile_id) VALUES (?, ?, ?)',
    'currency',
    currency,
    profileId
  );
  if (relabelAccounts) {
    await db.run(DB, 'UPDATE accounts SET currency = ? WHERE profile_id = ?', currency, profileId);
  }
}

/**
 * Resolve the persisted profile-wide unit for account balances. This can run in
 * read-only preview paths; pass persist=true only when the operation will commit.
 */
export async function resolveProfileBaseCurrency(
  DB: D1Database,
  profileId: number,
  requested: unknown,
  persist = false
): Promise<string> {
  const normalized = normalizeCurrencyCode(requested, 'EUR');
  const configured = await configuredBaseCurrency(DB, profileId);
  if (configured) {
    if (requested && normalized !== configured) {
      throw new HttpError(
        409,
        `Account balances use ${configured}. Change the base currency in Settings before adding financial data.`
      );
    }
    return configured;
  }

  if (persist) await persistBaseCurrency(DB, profileId, normalized, true);
  return normalized;
}

/**
 * The currency for an account made over the MCP endpoint, `asked` being what the call names, if
 * anything: the one its profile counts in, and another is refused. In the app the first currency
 * somebody names becomes the one of every account and amount there is. A tool call is not that person
 * looking at them, so it never chooses, and two calls at once can't choose two.
 */
export async function currencyForToolAccount(
  DB: D1Database,
  profileId: number,
  asked: string | undefined
): Promise<string> {
  const currency = (await configuredBaseCurrency(DB, profileId)) ?? UNCHOSEN_CURRENCY;
  if (asked === undefined || readCurrencyCode(asked) === currency) return currency;
  // Of the choice in Settings only what is so in every profile: one in use can't make it any more.
  throw new HttpError(
    409,
    `This profile counts in ${currency}. Leave currency out, or send ${currency}. In the app's Settings another one can be chosen only while the profile has no accounts and no transactions. Nothing was added.`
  );
}

/**
 * Persist an explicit Settings choice. Once financial data exists, changing the
 * unit is rejected because historical amount_local values cannot be re-denominated
 * without a dedicated FX migration.
 */
export async function setProfileBaseCurrency(
  DB: D1Database,
  profileId: number,
  requested: unknown
): Promise<string> {
  const raw = readCurrencyCode(requested);
  if (!raw) throw refuse({ currency: SETTINGS_MESSAGES.currency });

  const configured = await configuredBaseCurrency(DB, profileId);
  if (configured === raw) return raw;
  if (configured) {
    const counts = await db.first<{ account_count: number; transaction_count: number }>(
      DB,
      `SELECT
         (SELECT COUNT(*) FROM accounts WHERE profile_id = ?) AS account_count,
         (SELECT COUNT(*) FROM transactions WHERE profile_id = ?) AS transaction_count`,
      profileId,
      profileId
    );
    if ((counts?.account_count || 0) > 0 || (counts?.transaction_count || 0) > 0) {
      // At the currency, in the words local-first uses (shared/settingsSchema.ts).
      const fields = baseCurrencyLocked(configured);
      throw new HttpError(409, fields.currency, fields);
    }
  }

  await persistBaseCurrency(DB, profileId, raw, true);
  return raw;
}
