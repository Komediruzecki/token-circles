/**
 * How the pages show an account's type.
 *
 * The reader keeps a type this build does not have as it is (`storedAccountType` in
 * shared/accountSchema.ts): one a later build adds, or one an API client stored before the writers
 * checked. The pages show such an account as a plain one: "Other account", with no type's icon
 * or colour. An edit sends the stored type back unchanged, so opening one here changes nothing.
 */
import { isAccountType, storedAccountType } from '../../../shared/accountKinds'
import { ACCOUNT_TYPE_NAMES as NAMES } from './accountTypes.messages'
import type { AccountType } from '../../../shared/accountKinds'

/**
 * Each type's name, as the account form lists it and the type badge shows it. The badge showed
 * the stored id ("giro", "credit") before (first-week test run, B7).
 */
export const ACCOUNT_TYPE_NAMES: Readonly<Record<AccountType, string>> = {
  get giro() {
    return NAMES.name('giro')
  },
  get savings() {
    return NAMES.name('savings')
  },
  get ib() {
    return NAMES.name('ib')
  },
  get cash() {
    return NAMES.name('cash')
  },
  get credit() {
    return NAMES.name('credit')
  },
  get property() {
    return NAMES.name('property')
  },
}

/**
 * What the form says for an account of a type this build does not have, until the form reads its own
 * text for it. The badge has it from accountTypes.messages.ts.
 */
export const PLAIN_ACCOUNT = 'Other account'

/**
 * The type, when it is one this build has, a type v4 renamed read as the one that replaced it (a
 * page that reads accounts without the checked reader gets the stored value); null for a plain
 * account.
 */
export function knownAccountType(type: unknown): AccountType | null {
  const read = storedAccountType(type)
  return isAccountType(read) ? read : null
}

/** The words a type badge shows: the type's name, or "Other account". */
export function accountTypeBadge(type: unknown): string {
  const known = knownAccountType(type)
  return known ? NAMES.name(known) : NAMES.other
}

/** The badge colour each type has on the Accounts page; a plain account has the plain one. */
export type AccountTypeTone = 'primary' | 'success' | 'info' | 'warning' | 'expense' | 'default'

const TONES: Readonly<Record<AccountType, AccountTypeTone>> = {
  giro: 'primary',
  savings: 'success',
  ib: 'info',
  cash: 'warning',
  credit: 'expense',
  property: 'default',
}

export function accountTypeTone(type: unknown): AccountTypeTone {
  const known = knownAccountType(type)
  return known ? TONES[known] : 'default'
}

/** The SVG path of each type's icon on an Accounts card (24 x 24, stroked). */
const ICONS: Readonly<Record<AccountType, string>> = {
  giro: 'M3 21h18M3 10h18M5 6l7-3 7 3M4 10v11m16-11v11M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01M16 18h.01',
  // The jar the app keeps savings in. It was a dollar coin, whatever the account's currency.
  savings:
    'M7.5 3.5h9M8.5 3.5v2.3c0 .8-.4 1.4-1 1.9-1.3 1-2 2.3-2 3.9V18a3 3 0 003 3h7a3 3 0 003-3v-6.4c0-1.6-.7-2.9-2-3.9-.6-.5-1-1.1-1-1.9V3.5M5.5 14.5h13',
  ib: 'M12 16V8m-4 8v-3.5m8 3.5v-2M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
  // Banknotes. The card below was cash's icon until cards became a type of their own.
  cash: 'M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z',
  credit: 'M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z',
  // A house: a home, or anything else of value held as property.
  property: 'M3 11l9-7 9 7M5 9.5V20a1 1 0 001 1h4v-6h4v6h4a1 1 0 001-1V9.5',
}

/** A plain account's icon: a briefcase. */
const PLAIN_ACCOUNT_ICON =
  'M21 13.255A23.931 23.931 0 0112 15c-3.183 0-6.22-.62-9-1.745M16 6V4a2 2 0 00-2-2h-4a2 2 0 00-2 2v2m4 6h.01M5 20h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z'

export function accountTypeIcon(type: unknown): string {
  const known = knownAccountType(type)
  return known ? ICONS[known] : PLAIN_ACCOUNT_ICON
}
