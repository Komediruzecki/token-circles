/**
 * Which accounts hold money and which are property (migration 0075), on their own so the app's
 * first screen can tell them apart without loading net worth's rule and the loan schedule it reads
 * (shared/netWorth.ts re-exports these).
 */
import { storedAccountType } from './accountSchema';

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
