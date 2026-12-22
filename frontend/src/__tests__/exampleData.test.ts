/* eslint-disable security/detect-non-literal-fs-filename -- reads this repo's own tracked files */
/**
 * Example data is made up (AGENTS.md). An account number is the part of that rule a test can check:
 * an invented one fails its checksum, somebody's passes it.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(import.meta.dirname, '..', '..', '..')

/** Published as samples, so nobody's: the Bundesbank's and the IBAN registry's. */
const SAMPLES = new Set(['DE02120300000000202051', 'DE89370400440532013000'])

const IBAN =
  // eslint-disable-next-line security/detect-unsafe-regex -- every repeat is bounded
  /(?<![A-Za-z0-9])[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?(?![A-Za-z0-9])/g
const NOT_TEXT = /\.(?:png|jpe?g|webp|gif|ico|woff2?|ttf|otf|mp4|webm|pdf|xlsx?)$/

/** ISO 13616: the first four characters move to the end, letters count from 10, and 97 leaves 1. */
function passesChecksum(iban: string): boolean {
  const moved = iban.slice(4) + iban.slice(0, 4)
  let rest = 0
  for (const char of moved) {
    for (const digit of String(parseInt(char, 36))) rest = (rest * 10 + Number(digit)) % 97
  }
  return rest === 1
}

function realAccountNumbers(text: string): string[] {
  return [...text.matchAll(IBAN)]
    .map((match) => match[0].replaceAll(' ', ''))
    .filter((iban) => (iban.match(/\d/g) ?? []).length >= 12)
    .filter((iban) => passesChecksum(iban) && !SAMPLES.has(iban))
}

describe('example data', () => {
  it('tells an account number that could be real from an invented one', () => {
    // Two valid numbers, joined here so that this file holds neither.
    const spaced = ['HR17', '2360', '0001', '1012', '3456', '5'].join(' ')
    const closed = ['GB29', 'NWBK60161331926819'].join('')
    expect(realAccountNumbers(`Pay to ${spaced} today`)).toEqual([spaced.replaceAll(' ', '')])
    expect(realAccountNumbers(`iban=${closed};`)).toEqual([closed])
    expect(realAccountNumbers('HR1234567890123456789')).toEqual([])
    expect(realAccountNumbers('DE02120300000000202051')).toEqual([])
  })

  it('has no account number in the repository that could be real', () => {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- the developer's or CI's own git
    const files = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' })
      .split('\0')
      .filter((file) => file && !NOT_TEXT.test(file) && existsSync(join(ROOT, file)))
    expect(files.length).toBeGreaterThan(1000)
    const found = files.flatMap((file) =>
      realAccountNumbers(readFileSync(join(ROOT, file), 'utf8')).map(() => file)
    )
    expect(found, 'files holding a valid account number').toEqual([])
  })
})
