/**
 * The IndexedDB schema version this build opens `finance-manager` at (idb.ts).
 *
 * It sits in a module of its own so the build can stamp it into version.json (vite.config.ts,
 * buildOutputFiles.ts) without loading idb.ts into the Vite config.
 *
 * A browser that has opened the database at version N refuses every later open below N with a
 * VersionError, and the app then cannot read its local data at all. So a deploy must never put a
 * build with a lower number in front of browsers that already hold a higher one:
 * deploy-frontend.yml reads this number from the new build's version.json, compares it with the
 * live build's, and refuses to deploy a lower one.
 */
// 26: a loan's linked payments and "Not this loan" decisions (idb.ts LOAN_PAYMENTS_STORE and
// LOAN_DECISIONS_STORE, worker migration 0070).
// 25: the keys of deleted transactions (idb.ts KEY_TOMBSTONES_STORE, worker migration 0064).
// 24: bills.loan_id's unique index (idb.ts `by_loan`, worker migration 0057), with the repair of two
// bills naming one loan. 23 is the quick entry's key (idb.ts `by_client_key`, worker migration 0059).
// The loan payments stack wrote its block as 22 and shipped after 23, so it took the next number.
//
// The rule for the next upgrade:
// - Gate the upgrade's work on what is missing (an index, a store, a row's field), not on
//   oldVersion alone, so a database another branch moved past your number still gets it.
// - Always bump past main's version when you merge, even if your block was written for a lower
//   number; never reuse or lower one.
export const DB_VERSION = 26
