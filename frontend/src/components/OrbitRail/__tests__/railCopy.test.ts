/**
 * The words on the Orbit rail (components/OrbitRail): every string literal and every run of JSX
 * text in its source, and in the messages files beside its folder that it reads. None carries an em dash or a word the product voice retired: the mood
 * words, the sales filler of the owner's two approved batches, the stock phrasing. Nothing on the
 * rail names end-to-end encryption, which the app does not claim.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- the paths are this folder's own files. */
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const DIR = resolve(__dirname, '..')

const RETIRED = [
  // Never a mood, a benefit or a promise.
  'calm',
  'calmer',
  'calmest',
  'calming',
  'calmly',
  // Batch 1.
  'seamless',
  'effortless',
  'intuitive',
  'delightful',
  'elevate',
  'empower',
  'unlock',
  'journey',
  'reimagine',
  'curated',
  // Batch 2.
  'supercharge',
  'turbocharge',
  'skyrocket',
  'revolutionize',
  'unleash',
  'unveil',
  'harness',
  'catapult',
  'embark',
  'game-changer',
  'cutting-edge',
  'stellar',
  'fantastic',
  'mind-blowing',
  'powerful',
  'compelling',
  'captivating',
  'formidable',
  'imaginative',
  'cornerstone',
  'paramount',
  'crucial',
  'critical',
  'tailored',
  'enhance',
  'engage',
  'incorporate',
  'navigate',
  'tackle',
  'convey',
  'realm',
  'arsenal',
  // Stock phrasing.
  'delve',
  'foster',
  'leverage',
  'tapestry',
  'testament',
  'pivotal',
  'moreover',
  // A claim the app does not make.
  'end-to-end',
  'e2ee',
]

const read = (name: string) => [name, readFileSync(join(DIR, name), 'utf8')] as const

/** The rail's source files, tests left out. */
const own = readdirSync(DIR)
  .filter((name) => /\.tsx?$/.test(name))
  .map(read)

/** The messages files next to the rail's folder that its files take their words from. */
const messages = [
  ...new Set(
    own.flatMap(([, source]) =>
      [...source.matchAll(/from '(\.\.\/[\w-]+\.messages)'/g)].map((m) => `${m[1]}.ts`)
    )
  ),
].map(read)

const sources = [...own, ...messages]

/** String literals and JSX text, comments taken out first. */
function words(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/.*$/gm, '$1')
  const literals = [
    ...code.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g),
  ].map((m) => m[1] ?? m[2] ?? m[3])
  const text = [...code.matchAll(/>([^<>{}]+)</g)].map((m) => m[1]).filter((t) => t.trim())
  return [...literals, ...text]
}

describe("the Orbit rail's words", () => {
  it('reads the copy it is meant to read', () => {
    const all = sources.flatMap(([, source]) => words(source)).join('\n')
    for (const phrase of ['Keep the sidebar open', 'Tours', 'Create profile', 'Manage account']) {
      expect(all).toContain(phrase)
    }
  })

  it.each(sources)('%s carries no em dash and no retired word', (_name, source) => {
    const found: string[] = []
    for (const text of words(source)) {
      if (text.includes('—')) found.push(`em dash in "${text.trim()}"`)
      for (const word of RETIRED) {
        // eslint-disable-next-line security/detect-non-literal-regexp -- built from RETIRED above
        const pattern = new RegExp(`(^|[^a-z0-9-])${word.replace(/-/g, '\\-')}($|[^a-z0-9-])`, 'i')
        if (pattern.test(text)) found.push(`"${word}" in "${text.trim()}"`)
      }
    }
    expect(found).toEqual([])
  })
})
