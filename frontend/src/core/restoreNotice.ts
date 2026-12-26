/**
 * The notice after a restore that brought a shared profile back private (worker/src/backup.ts
 * RestoreSummary.profiles_made_private), brought receipts back without their file
 * (RestoreSummary.receipts_without_file), or brought an account back in another currency
 * (RestoreSummary.accounts_relabelled). A restore never makes a household, so a shared profile
 * goes back to its household only while that household exists and the person restoring is in it;
 * otherwise it comes back private, and the person is told which. A receipt whose file in the backup
 * had no bytes comes back with none, and the notice says how many. Accounts of one profile count in
 * one currency (shared/accountCurrency.ts), so one that said another comes back in the profile's,
 * with its balance as it was, and the notice names it, with its profile where several are named.
 *
 * Settings reloads the page once a restore is done, so what it says crosses the reload in
 * sessionStorage, the way the notice after a sign-in does (accessCleared.ts), and Settings shows
 * the notice once when it opens again.
 */
import { readRelabelledAccounts } from '../../../shared/accountCurrency'
import { formatList } from '../../../shared/i18n/format'
import { BACKUP } from './backup.messages'
import type { RelabelledAccount } from '../../../shared/accountCurrency'

const KEY = 'tc:restore-made-private'

/** The notice for the profiles that came back private, or null when none did. */
export function madePrivateNotice(names: readonly string[]): string | null {
  if (names.length === 0) return null
  return BACKUP.madePrivate(names.length, { names: formatList(names) })
}

/** The line for the receipts that came back without their file, or null when none did. */
export function receiptsWithoutFileNotice(count: number): string | null {
  if (!Number.isInteger(count) || count < 1) return null
  return BACKUP.withoutFile(count)
}

/** How many accounts a line names before it counts the rest: a phone on its side has room for these. */
const NAMED = 3

/**
 * The lines for the accounts that came back in another currency than the backup has them in: one for
 * each pair of currencies, naming its accounts.
 */
export function otherCurrencyNotices(accounts: readonly RelabelledAccount[]): string[] {
  const severalProfiles = new Set(accounts.map((account) => account.profile)).size > 1
  const nameOf = ({ name, profile }: RelabelledAccount) =>
    severalProfiles && profile !== '' ? BACKUP.accountOf({ name, profile }) : name
  const named = (same: readonly RelabelledAccount[]) => {
    const names = same.map(nameOf)
    return names.length > NAMED + 1
      ? [...names.slice(0, NAMED), BACKUP.moreAccounts({ n: names.length - NAMED })]
      : names
  }
  const pairs = new Map<string, RelabelledAccount[]>()
  for (const account of accounts) {
    const pair = `${account.from} ${account.to}`
    pairs.set(pair, [...(pairs.get(pair) ?? []), account])
  }
  return [...pairs.values()].map((same) =>
    BACKUP.otherCurrency(same.length, {
      names: formatList(named(same)),
      from: same[0].from,
      to: same[0].to,
    })
  )
}

/** What a restore leaves for Settings to say after the reload. */
interface Kept {
  madePrivate: string[]
  receiptsWithoutFile: number
  relabelled: RelabelledAccount[]
}

/** Keep what to say for Settings after the reload. Nothing to say, nothing kept. */
export function keepRestoreNotice(
  names: readonly string[],
  receiptsWithoutFile = 0,
  relabelled: readonly RelabelledAccount[] = []
): void {
  if (names.length === 0 && receiptsWithoutFile < 1 && relabelled.length === 0) return
  const kept: Kept = {
    madePrivate: [...names],
    receiptsWithoutFile,
    relabelled: [...relabelled],
  }
  try {
    sessionStorage.setItem(KEY, JSON.stringify(kept))
  } catch {
    // No storage, no notice: the restore itself is done either way.
  }
}

/**
 * The notice waiting from a restore, taken once, or null. A kept value that says nothing is
 * dropped. A list of names alone is what this kept before it said receipts too.
 */
export function takeRestoreNotice(): string | null {
  try {
    const kept = sessionStorage.getItem(KEY)
    if (kept === null) return null
    sessionStorage.removeItem(KEY)
    const parsed: unknown = JSON.parse(kept)
    const value = (Array.isArray(parsed) ? { madePrivate: parsed } : parsed) as Partial<
      Record<keyof Kept, unknown>
    > | null
    const names = Array.isArray(value?.madePrivate)
      ? value.madePrivate.filter((name): name is string => typeof name === 'string' && name !== '')
      : []
    const lines = [
      madePrivateNotice(names),
      receiptsWithoutFileNotice(Number(value?.receiptsWithoutFile ?? 0)),
      ...otherCurrencyNotices(readRelabelledAccounts(value?.relabelled)),
    ].filter((line): line is string => line !== null)
    return lines.length === 0 ? null : lines.join(' ')
  } catch {
    return null
  }
}
