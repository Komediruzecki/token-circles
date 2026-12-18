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
// 23: the quick entry's key (idb.ts `by_client_key`). 22 is held by the bill payments stack, whose
// own upgrade block runs on its own whichever lands first.
export const DB_VERSION = 23
