/**
 * The build's stylesheets say what the sources say. The minifier wrote `border-image: none` as
 * `border-image:`, which is no declaration at all: in the build every date row of the transactions
 * list on a phone kept the ground that only the held one needs, while the dev server showed it
 * right. Skipped without a build (see shell-chunks-build.spec.ts for how to make one).
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is joined from
   REDESIGN_BUILD_DIR, the tester's own build */
import { expect, test } from '@playwright/test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const BUILD = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
  ?.env?.REDESIGN_BUILD_DIR

// Skipped unless a build is given: the dev server serves the sources as they are.
test.skip(!BUILD, 'set REDESIGN_BUILD_DIR to a build made with --mode dev')

test('no stylesheet of the build holds a declaration without a value', () => {
  const assets = join(BUILD as string, 'assets')
  const files = readdirSync(assets).filter((name) => name.endsWith('.css'))
  expect(files.length).toBeGreaterThan(10)
  // A custom property may be empty on purpose.
  const emptied = files.flatMap((name) =>
    [...readFileSync(join(assets, name), 'utf8').matchAll(/([^{}]*)\{([^{}]*)\}/g)].flatMap(
      ([, selector, body]) =>
        body!
          .split(';')
          .filter((line) => /^\s*[a-z][a-z-]*\s*:\s*$/.test(line))
          .map((line) => `${name} ${selector!.trim()} { ${line} }`)
    )
  )
  expect(emptied).toEqual([])
})
