/**
 * The currency an account counts in, when a backup is restored.
 *
 * The balances of a profile add up in the profile's currency, whatever an account's own label says
 * (docs/account-balance-currency.md), so the app, the import and the MCP endpoint take no account in
 * another one. A backup can still hold one: from before that rule, or made where a second currency
 * got through. It comes back all the same, with the balance it had, in the currency it counts in, and
 * the restore names it. A balance is never converted: it added up as it is all along.
 */
import { readCurrencyCode } from './settingsSchema';

/** What a profile counts in while nobody has chosen its currency (GET /api/settings). */
export const UNCHOSEN_CURRENCY = 'EUR';

/** An account that came back in another currency than its backup says. */
export interface RelabelledAccount {
  name: string;
  /** The profile it is in, by its name. */
  profile: string;
  from: string;
  to: string;
}

type Row = Record<string, unknown>;

/**
 * The currency each profile of a backup chose, by the profile's id in it, or null for one that never
 * did. An account's backup has a row for each setting of each profile. One from before those rows has
 * one set of settings, which a restore gives to its first profile. A browser has one currency for all
 * its profiles: it is that of every profile without a row of its own.
 */
export function profileCurrencies(backup: {
  storage_mode?: unknown;
  profiles?: unknown;
  settings?: unknown;
  settingsRows?: unknown;
}): (profileId: unknown) => string | null {
  const rows = Array.isArray(backup.settingsRows) ? (backup.settingsRows as Row[]) : [];
  const settings = (backup.settings ?? {}) as Row;
  const [first] = Array.isArray(backup.profiles) ? (backup.profiles as Row[]) : [];
  const chosen =
    rows.length > 0
      ? rows.filter((row) => row?.key === 'currency')
      : [{ profile_id: first?.id, value: settings.currency }];
  const own = new Map(
    chosen.map((row) => [Number(row.profile_id), readCurrencyCode(row.value)] as const)
  );
  const shared = backup.storage_mode === 'serverless' ? readCurrencyCode(settings.currency) : null;
  return (profileId) => own.get(Number(profileId)) ?? shared;
}

/**
 * A backup's accounts, each in the currency `countsIn` answers for it, and the ones that said another,
 * with the name `profileOf` gives their profile. Null leaves the account as it is.
 */
export function relabelAccounts<
  T extends { name?: unknown; currency?: unknown; profile_id?: unknown },
>(
  accounts: readonly T[],
  countsIn: (account: T) => string | null,
  profileOf: (profileId: number) => string
): { accounts: T[]; relabelled: RelabelledAccount[] } {
  const relabelled: RelabelledAccount[] = [];
  const counted = accounts.map((account) => {
    const to = countsIn(account);
    if (to === null || account.currency === to) return account;
    const from = readCurrencyCode(account.currency);
    if (from !== null && from !== to) {
      const profile = profileOf(Number(account.profile_id));
      relabelled.push({ name: String(account.name ?? '').trim(), profile, from, to });
    }
    return { ...account, currency: to };
  });
  return { accounts: counted, relabelled };
}

/** The accounts a restore named, read back from its answer: anything that names none is left out. */
export function readRelabelledAccounts(value: unknown): RelabelledAccount[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry: unknown) => {
    const { name, profile, from, to } = (entry ?? {}) as Row;
    const codes = { from: readCurrencyCode(from), to: readCurrencyCode(to) };
    if (typeof name !== 'string' || !name || !codes.from || !codes.to) return [];
    return [
      {
        name,
        profile: typeof profile === 'string' ? profile : '',
        from: codes.from,
        to: codes.to,
      },
    ];
  });
}
