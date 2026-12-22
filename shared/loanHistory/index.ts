/**
 * A loan's payment history (worker migration 0070, IndexedDB v26): the matcher that proposes which
 * transactions paid the loan, the checks of the routes that link and take back a run, and the
 * shapes both runtimes answer. See types.ts for the tables and match.ts for the rules.
 */
export * from './types';
export * from './identity';
export * from './match';
export * from './schema';
