/**
 * A form does not explain itself in a sentence under every field. What always reads the same is an
 * explanation, and goes in `Field`'s `info`, behind the "i" beside the label. A `hint` stays in
 * sight, so it is worked out: a warning about the date typed, where a value came from.
 *
 * The setup wizard keeps its three: it is the first screen of the app, met once.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is walked from src/, not
   taken from input. */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { expect, it } from 'vitest'

const SRC = join(__dirname, '..')
const KEPT = ['components/onboarding/OnboardingWizard.tsx']

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(path)
    return entry.name.endsWith('.tsx') ? [path] : []
  })
}

it('no field has a fixed sentence under it', () => {
  const fixed = sources(SRC).flatMap((path) => {
    const name = relative(SRC, path)
    if (KEPT.includes(name)) return []
    const found = readFileSync(path, 'utf8').match(/\shint=(?:"[^"]*"|\{\s*['"`][^{}]*\})/g) ?? []
    return found.map((hint) => `${name}: ${hint.trim()}`)
  })
  expect(fixed).toEqual([])
})
