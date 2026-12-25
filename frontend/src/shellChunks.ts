/**
 * Lists the chunks the service worker must hold for an offline start in the built HTML inside a
 * `<template>`, so its install precaches them alongside the entry (`firstPaintAssets` in
 * packages/pwa-kit/src/sw-runtime.ts).
 *
 * The browser parses a `<template>` without fetching or running its contents, so missing files
 * while offline never trigger index.html's boot watchdog, while the service worker still reads
 * every `href` inside it and brings the chunks into the build's cache before activation.
 */
import { resolve } from 'node:path'
import type { Plugin } from 'vite'

/**
 * Chunks the worker's install fetches beside the entry, relative to the frontend folder. The
 * worker fetches nothing else ahead of time: a chunk left off this list works offline only once the
 * page has asked for it while online, and a deploy renames every chunk.
 *
 * - Shell chunks loaded on demand at start. OrbitRail and OrbitAdd each own a ChunkBoundary in
 *   App.tsx; apiSchemas is what every checked API answer waits for (core/api.ts), so without it
 *   no data loads offline. localApiRouter answers every local-first request (core/apiFetch.ts),
 *   GlobalUtilityHost is preloaded by index.tsx, and DashboardRedesign is the page the app opens
 *   on: without any one of them the first offline start after an update stays on the boot screen.
 *   tests/redesign/shell-chunks-build.spec.ts fails when the first screen fetches a chunk that
 *   this list does not bring in.
 * - Parts drawn inside <OnDemand> in App.tsx. They used to ride in the entry chunk, and so came
 *   with every install; listing them keeps them working offline without putting them back on the
 *   first screen's critical path. ConnectionNotice is one: it shows nothing until the connection
 *   goes, and an offline start is when it has to. So are the quick-entry sheets (GuidedOrbit,
 *   CommandBar), which an offline add opens, and the notices only some sessions see: the example
 *   data strip, the address notices (ExampleDataBanner, VerifyEmailBanner), the Home Screen
 *   notice of an iPhone's Safari tab (HomeScreenNotice) and the offer of a passkey (PasskeyNudge).
 * - Code App.tsx imports only when it needs it. core/startAgain.ts runs after a start that got
 *   no answer from the Worker, which is an offline start. core/entryQueueWrites.ts keeps the
 *   quick entries that wait on the device, core/entrySender.ts sends them, and
 *   WaitingEntriesDialog lists them: all after an add that got no answer. core/themeChoice.ts
 *   takes the account's theme once somebody is signed in, and core/badgeChoice.ts its view of the
 *   badges.
 * - The drawn ground, components/Ground/drawGround.ts, which every start loads once its first screen
 *   is painted (core/ground.ts). Its worker is a file of its own, in SHELL_WORKERS.
 * - features/billLinksLoad.ts, which the badge store (core/achievementsStore.ts) loads on demand on
 *   every first screen: the charges that pay a bill, for Getting started's count. Kept out of the
 *   entry chunk for its size, it is still a chunk the first screen fetches. So are the badge
 *   rules, core/achievements/badgeRules.ts, which the store loads beside its reads.
 * - Parts a page loads on demand inside it. The bill editor's loan payment row (BillEditorLoanRow),
 *   the loan a transaction pays (ChargeLoanRow) and "This is a loan payment" (LoanPaymentPicker), both
 *   of which LoanPaymentAction loads, open from the Dashboard, a transaction's drawer and the bulk bar;
 *   without them, offline after an update, opening a bill from Upcoming took the app down. Each is drawn
 *   in features/loans/LoanLazyPart.
 */
export const SHELL_CHUNKS: readonly string[] = [
  'src/components/OrbitRail/OrbitRail.tsx',
  'src/components/OrbitAdd/OrbitAdd.tsx',
  'src/core/apiSchemas.ts',
  'src/core/storage/localApiRouter.ts',
  'src/components/GlobalUtility/GlobalUtilityHost.tsx',
  'src/features/dashboardRedesign/DashboardRedesign.tsx',
  'src/components/ConfirmEmailScreen.tsx',
  'src/components/KeyboardShortcutsModal.tsx',
  'src/components/LoginScreen.tsx',
  'src/components/ProfileModal.tsx',
  'src/components/ReauthDialog.tsx',
  'src/components/ResetPassword.tsx',
  'src/components/Spotlight.tsx',
  'src/components/TourSelectionModal.tsx',
  'src/components/ConnectionNotice.tsx',
  'src/components/GuidedOrbit.tsx',
  'src/components/CommandBar.tsx',
  'src/components/ExampleDataBanner.tsx',
  'src/components/VerifyEmailBanner.tsx',
  'src/components/HomeScreenNotice.tsx',
  'src/components/PasskeyNudge.tsx',
  'src/core/startAgain.ts',
  'src/components/WaitingEntriesDialog.tsx',
  'src/core/entrySender.ts',
  'src/core/entryQueueWrites.ts',
  'src/core/themeChoice.ts',
  'src/core/badgeChoice.ts',
  'src/components/Ground/drawGround.ts',
  'src/features/billLinksLoad.ts',
  'src/core/achievements/badgeRules.ts',
  'src/features/loans/BillEditorLoanRow.tsx',
  'src/features/loans/ChargeLoanRow.tsx',
  'src/features/loans/LoanPaymentPicker.tsx',
]

/** The web workers of those chunks, by name. The build writes each as a file, not as a chunk. */
export const SHELL_WORKERS: readonly string[] = ['groundWorker']

/** What shellChunkFiles reads of a build's output: Rollup's chunks, with Vite's CSS for each. */
export interface BuiltChunk {
  readonly type: 'chunk'
  readonly fileName: string
  readonly facadeModuleId: string | null
  /** Every module in it. */
  readonly moduleIds: readonly string[]
  readonly imports: readonly string[]
  readonly viteMetadata?: { readonly importedCss: ReadonlySet<string> }
}

export type BuiltFile = BuiltChunk | { readonly type: 'asset'; readonly fileName: string }

/**
 * Files to name in the page head for `modules`: each module's chunk and stylesheet, and every
 * chunk it imports except the entry, deduplicated. Throws if a listed module produced no chunk
 * so the service worker cannot silently miss it.
 */
export function shellChunkFiles(
  bundle: Readonly<Record<string, BuiltFile>>,
  modules: readonly string[],
  root: string,
  entry: string | undefined
): string[] {
  const chunks = Object.values(bundle).filter((file): file is BuiltChunk => file.type === 'chunk')
  const files: string[] = []
  const add = (built: BuiltChunk) => {
    if (built.fileName === entry || files.includes(built.fileName)) return
    files.push(built.fileName)
    for (const css of built.viteMetadata?.importedCss ?? [])
      if (!files.includes(css)) files.push(css)
    for (const name of built.imports) {
      const imported = chunks.find((c) => c.fileName === name)
      if (imported) add(imported)
    }
  }
  for (const module of modules) {
    const id = resolve(root, module)
    // One that a page also imports outright shares a chunk with others, which is named for none.
    const built =
      chunks.find((c) => c.facadeModuleId === id) ?? chunks.find((c) => c.moduleIds.includes(id))
    if (!built) throw new Error(`shell-chunks: the build has no chunk made from ${module}`)
    add(built)
  }
  return files
}

/**
 * Every font file the build ships as woff2, sorted. They are the faces styles/index.css declares
 * for the first screen; each deploy keeps their names (a font's hash is its content), but the
 * worker's install fetches only what the page names, so without them here an install never holds
 * a font and the first offline start draws in fallback faces. The woff copies are left out: every
 * browser that runs the app reads woff2.
 */
export function shellFontFiles(bundle: Readonly<Record<string, BuiltFile>>): string[] {
  return Object.values(bundle)
    .filter((file) => file.type === 'asset' && file.fileName.endsWith('.woff2'))
    .map((file) => file.fileName)
    .sort()
}

/**
 * The built file of each web worker in `workers`. Throws when the build has none under that name, so
 * a renamed worker cannot go missing from the install unseen.
 */
export function shellWorkerFiles(
  bundle: Readonly<Record<string, BuiltFile>>,
  workers: readonly string[]
): string[] {
  const names = Object.values(bundle).map((file) => file.fileName)
  return workers.map((worker) => {
    const file = names.find((name) => name.includes(`/${worker}-`) && name.endsWith('.js'))
    if (!file) throw new Error(`shell-chunks: the build has no file made from the worker ${worker}`)
    return file
  })
}

const THEME_SCRIPT = /<script src="(\.?\/)theme-init\.js"><\/script>/

/**
 * Inserts `<template data-shell-chunks>` right after the theme script so the service worker
 * precaches `chunks` on install without the browser fetching them before hydration. A template's
 * content is inert, so the font preloads in it fetch nothing either.
 */
export function withShellChunks(html: string, chunks: readonly string[]): string {
  if (chunks.length === 0) return html
  const theme = THEME_SCRIPT.exec(html)
  if (!theme) throw new Error('shell-chunks: index.html has no <script src="/theme-init.js">')
  const at = theme.index + theme[0].length
  const links = chunks.map((chunk) => {
    const href = `${theme[1]}${chunk}`
    if (chunk.endsWith('.css')) return `<link rel="stylesheet" href="${href}">`
    if (chunk.endsWith('.woff2'))
      return `<link rel="preload" as="font" type="font/woff2" crossorigin href="${href}">`
    return `<link rel="modulepreload" href="${href}">`
  })
  return `${html.slice(0, at)}\n    <template data-shell-chunks>${links.join('')}</template>${html.slice(at)}`
}

/** Names SHELL_CHUNKS, their workers and the fonts in built HTML for the service worker's install precache. */
export function shellChunksPlugin(): Plugin {
  let root = ''
  return {
    name: 'shell-chunks',
    configResolved(config) {
      root = config.root
    },
    transformIndexHtml: {
      // After Vite's own pass over the page, which would otherwise try to resolve the new URLs.
      order: 'post',
      handler: (html, ctx) => {
        if (!ctx?.bundle) return html
        const bundle = ctx.bundle as Readonly<Record<string, BuiltFile>>
        return withShellChunks(html, [
          ...shellChunkFiles(bundle, SHELL_CHUNKS, root, ctx.chunk?.fileName),
          ...shellWorkerFiles(bundle, SHELL_WORKERS),
          ...shellFontFiles(bundle),
        ])
      },
    },
  }
}
