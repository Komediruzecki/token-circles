/**
 * What the entry chunk may not reach. index.html loads one script before anything draws, and
 * Rollup puts everything that script reaches through static imports into it. In one release the
 * entry doubled (104 kB to 222 kB gzip) because index.tsx and App.tsx reached the local database's
 * import logic, zod, and dialogs nobody had opened, all through static imports.
 *
 * This follows the static imports from src/index.tsx through the source (a superset of what the
 * bundler keeps, since it reads no tree shaking) and fails naming the chain that reaches a module
 * on the list. scripts/lib/entryBudget.mjs measures the built chunk itself in CI; this names the
 * import to change, in the unit suite, without a build.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- reads only files under src/ and shared/ */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const FRONTEND = resolve(__dirname, '../..')
const ALIASES: Record<string, string> = {
  '@pwa-kit': resolve(FRONTEND, '../packages/pwa-kit/src/index.ts'),
  '@': resolve(FRONTEND, 'src'),
}

/** Modules that must arrive on demand, never with the entry. */
const ON_DEMAND = [
  // Response schemas: core/apiSchemas.ts, loaded by ApiClient.request beside its request.
  'zod',
  'src/schemas/models.ts',
  // The local database: storageFactory imports it when an adapter is asked for, and the local
  // API router (its own chunk) for every local read.
  'src/core/storage/idb.ts',
  '../shared/importPlan.ts',
  // The badge evaluator and the loan schedule maths it brings: the badge store loads them beside
  // its reads, a moment after the first screen (core/achievementsStore.ts, badgeRules).
  'src/core/achievements/evaluate.ts',
  '../shared/loanSchedule.ts',
  // The passkey ceremonies: the nudge after a sign-in loads them once it shows (PasskeyNudge.tsx).
  'src/core/webauthn.ts',
  // The badges' names and words: the store's records need only their ids (achievements/ids.ts).
  'src/core/achievements/definitions.ts',
  // What says a badge was earned comes with the rules that find it.
  'src/core/achievements/badgeNews.ts',
  // Dialogs and screens App draws inside <OnDemand>.
  'src/components/ConfirmEmailScreen.tsx',
  'src/components/KeyboardShortcutsModal.tsx',
  'src/components/LoginScreen.tsx',
  'src/components/ProfileModal.tsx',
  'src/components/ResetPassword.tsx',
  'src/components/Spotlight.tsx',
  'src/components/TourSelectionModal.tsx',
  // The quick-entry sheets, mounted once their chunk is in, and the entry parser only the command
  // bar reads.
  'src/components/GuidedOrbit.tsx',
  'src/components/CommandBar.tsx',
  'src/core/entry/parseEntry.ts',
  // Notices App draws inside <OnDemand> once it knows they apply.
  'src/components/ExampleDataBanner.tsx',
  'src/components/VerifyEmailBanner.tsx',
  'src/components/PasskeyNudge.tsx',
  // Public card makers and their WebGL/GIF stack: loaded only on /where-it-went and /in-the-jar.
  'three',
  'gifenc',
  'src/features/publicCards/PublicCards.tsx',
  'src/features/publicCards/viewLoader.ts',
  'src/features/whereItWent/WhereItWentPage.tsx',
  'src/features/inTheJar/view.tsx',
  'src/features/inTheJar/column/webglColumn.ts',
  'src/features/inTheJar/column/pourData.ts',
]

// `import x from`, `import { a, b } from`, `import 'side-effect'`, `export { a } from`; not
// `import type`/`export type`, which compile away, and not `import()`, which makes a chunk.
// eslint-disable-next-line security/detect-unsafe-regex -- runs over this repo's own sources
const STATIC_IMPORT = /^\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/gm

function resolveFile(base: string): string | null {
  const stripped = base.replace(/\.js$/, '')
  for (const candidate of [
    base,
    `${stripped}.ts`,
    `${stripped}.tsx`,
    `${base}/index.ts`,
    `${base}/index.tsx`,
  ]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate
  }
  return null
}

/** The file or package a specifier names, or null for what the bundler handles itself (CSS). */
function resolveSpecifier(specifier: string, from: string): string | null {
  const bare = specifier.split('?')[0]
  if (/\.(css|svg|png|json)$/.test(bare)) return null
  if (bare.startsWith('.')) return resolveFile(resolve(dirname(from), bare))
  for (const [alias, target] of Object.entries(ALIASES)) {
    if (bare === alias) return resolveFile(target)
    if (bare.startsWith(`${alias}/`))
      return resolveFile(resolve(target, bare.slice(alias.length + 1)))
  }
  // A package: named by its own name, scope included.
  const parts = bare.split('/')
  return bare.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
}

const name = (id: string) => (id.startsWith('/') ? relative(FRONTEND, id) : id)

/** Every module index.tsx reaches through static imports, with the chain that first reaches it. */
function staticGraph(): Map<string, string | null> {
  const entry = resolve(FRONTEND, 'src/index.tsx')
  const reachedFrom = new Map<string, string | null>([[entry, null]])
  const queue = [entry]
  while (queue.length > 0) {
    const file = queue.shift()!
    const source = readFileSync(file, 'utf8')
    for (const match of source.matchAll(STATIC_IMPORT)) {
      const target = resolveSpecifier(match[1], file)
      if (target === null || reachedFrom.has(target)) continue
      reachedFrom.set(target, file)
      if (target.startsWith('/')) queue.push(target)
    }
  }
  return reachedFrom
}

function chain(graph: Map<string, string | null>, id: string): string {
  const steps: string[] = []
  for (let at: string | null | undefined = id; at; at = graph.get(at)) steps.unshift(name(at))
  return steps.join(' > ')
}

describe('the entry chunk', () => {
  const graph = staticGraph()

  it('follows index.tsx through the app it draws', () => {
    // A resolver that lost its way would find nothing and pass the next test vacuously.
    expect([...graph.keys()].map(name)).toEqual(
      expect.arrayContaining(['src/App.tsx', 'src/core/api.ts', 'solid-js'])
    )
  })

  it.each(ON_DEMAND)('does not reach %s through a static import', (module) => {
    const id = module.includes('/') ? resolve(FRONTEND, module) : module
    expect(graph.has(id) ? chain(graph, id) : null).toBeNull()
  })
})
