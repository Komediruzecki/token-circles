/**
 * The English diff (scripts/i18n-english-diff.mjs) says whether moving a screen's texts changed a
 * word. Its own tests are beside it, written for Node's runner as in MercuryPitch, where it comes
 * from. This runs them with the rest.
 */
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const FRONTEND = join(import.meta.dirname, '..', '..')

it('the English diff keeps its own tests', () => {
  const run = spawnSync(process.execPath, ['--test', 'scripts/i18n-english-diff.test.mjs'], {
    cwd: FRONTEND,
    encoding: 'utf8',
    // Node's runner stays silent when it finds itself inside another one.
    env: { ...process.env, NODE_TEST_CONTEXT: undefined },
  })
  expect(run.stdout).toMatch(/^. pass \d\d+$/mu)
  expect(run.status, run.stdout).toBe(0)
}, 60_000)
