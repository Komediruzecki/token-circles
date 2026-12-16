/**
 * The build stamp the test Worker is built with (vitest.config.ts `define`), standing in for the
 * one deploy-worker.yml passes to `wrangler deploy --define`. Invented values.
 */
export const TEST_BUILD_STAMP = {
  version: '0.0.0-test',
  gitSha: '0123456789abcdef0123456789abcdef01234567',
} as const;
