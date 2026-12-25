import { defineConfig, devices } from '@playwright/test'

/**
 * The specs that run against a real build instead of the dev server, which the main config skips
 * unless given one. They serve the build themselves (a Playwright route, or a static host on
 * REDESIGN_OFFLINE_PORT), so this config starts no server: no Worker, no mailbox, no vite.
 *
 *   pnpm exec vite build --mode dev --outDir <first>
 *   git commit --allow-empty -m tmp && pnpm exec vite build --mode dev --outDir <second>
 *   REDESIGN_BUILD_DIR=<first> REDESIGN_UPDATE_DIR=<second> pnpm run test:e2e:build
 *
 * The second build is for the specs that need two builds with different commit ids (rail-offline,
 * update-reload-build, offline-recovery-build); the others read REDESIGN_BUILD_DIR. CI runs this
 * in e2e.yml's "Build specs" job.
 */
export default defineConfig({
  testDir: './tests/redesign',
  testMatch:
    /(rail-build|add-button-build|dialog-prefetch-build|rail-offline|shell-chunks-build|styles-build|update-reload-build|offline-recovery-build|where-it-went-build|in-the-jar-build)\.spec\.ts$/,
  // rail-offline.spec.ts serves each build on one port in turn.
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: {
    trace: 'retain-on-failure',
    headless: true,
    testIdAttribute: 'data-test-id',
  },
  projects: [{ name: 'build', use: { ...devices['Desktop Chrome'] } }],
})
