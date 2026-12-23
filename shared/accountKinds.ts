/**
 * The account types, and which of them hold money and which are property (migration 0075). On their
 * own, importing nothing: the app's first screen tells them apart without loading the rules a
 * writer checks by (accountSchema.ts), or net worth's and the loan schedule it reads (netWorth.ts).
 * Both re-export what stands here.
 */

/**
 * The account types the app has: the one list every writer checks, in both runtimes (the
 * accounts routes and handlers, the import, the MCP's create_account). The app's readers keep a
 * type that is not on it and show it as a plain account (frontend/src/core/accountTypes.ts), so a
 * type a later build adds does not empty this build's account list.
 */
export const ACCOUNT_TYPES = ['giro', 'savings', 'ib', 'cash', 'credit', 'property'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const DEFAULT_ACCOUNT_TYPE: AccountType = 'giro';

/** The type names v4 replaced, which rows older versions stored still hold. */
export const LEGACY_ACCOUNT_TYPES: Readonly<Record<string, AccountType>> = {
  checking: 'giro',
  investment: 'ib',
  retirement: 'ib',
};

/**
 * A stored type as the app reads it back: none is a giro account, a name v4 replaced is the type
 * that replaced it, and any other is kept as it is. A type this build does not have (one a later
 * build adds, or one an API client stored before the writers checked) shows as a plain account,
 * and an edit sends it back unchanged.
 */
export function storedAccountType(stored: unknown): string {
  if (stored === undefined || stored === null) return DEFAULT_ACCOUNT_TYPE;
  const type = String(stored);
  if (typeof stored === 'string' && type.trim() === '') return DEFAULT_ACCOUNT_TYPE;
  return Object.prototype.hasOwnProperty.call(LEGACY_ACCOUNT_TYPES, type)
    ? LEGACY_ACCOUNT_TYPES[type]
    : type;
}

/** Whether `value` is one of the types the app has, exactly as it stores them. */
export function isAccountType(value: unknown): value is AccountType {
  return typeof value === 'string' && (ACCOUNT_TYPES as readonly string[]).includes(value);
}

/** The account type of a home, a car or another thing whose value counts in net worth. */
export const PROPERTY_ACCOUNT_TYPE = 'property';

/** Whether an account of this stored type is a property: worth its balance, no money moves in it. */
export function isPropertyAccount(type: unknown): boolean {
  return storedAccountType(type) === PROPERTY_ACCOUNT_TYPE;
}

/**
 * Whether money moves through an account of this stored type: every type but property, a type
 * this build does not know included, which shows as a plain account.
 */
export function isMoneyAccount(type: unknown): boolean {
  return !isPropertyAccount(type);
}
