// ============================================================
// check-production-entry — fail when a production build's entry carries the Orbit rail or the
// add fan, or what only the open gate draws (the column that stands in for the rail, the add
// button's pieces outside its chunk), or its page names the gate-open chunks for the service
// worker.
//
//   node scripts/check-production-entry.mjs [dist]
//
// Reads dist/index.html for what the page loads before the app starts (its scripts, module
// preloads and stylesheets), reads those files and every other JS and CSS file under
// dist/assets/, and runs checkEntry from lib/production-entry.mjs, which says what it looks for
// and why. Exits 1 with the problems, 0 with the files it read.
//
// CI runs it right after `pnpm run build` (.github/workflows/e2e.yml). The build must be a
// production one with the gate closed: a dev-mode build opens the redesign gate and keeps its
// overrides, and any build whose gate can open keeps the failed column and the gate-only code in
// its entry.
// ============================================================
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  checkEntry,
  FAILED_COLUMN_MARKERS,
  FAN_MARKERS,
  GATE_ONLY_MARKERS,
  pageLoads,
  RAIL_MARKERS,
} from './lib/production-entry.mjs'

const dist = resolve(process.argv[2] ?? 'dist')

function fail(lines) {
  console.error([`check-production-entry: ${dist}`, ...lines.map((line) => `  ${line}`)].join('\n'))
  process.exit(1)
}

const page = join(dist, 'index.html')
if (!existsSync(page)) fail([`no index.html in it: build first (pnpm run build)`])
const assets = join(dist, 'assets')
if (!existsSync(assets) || !statSync(assets).isDirectory()) fail(['no assets/ in it'])

const html = readFileSync(page, 'utf8')
const loads = pageLoads(html)
const missing = [...loads.js, ...loads.css].filter((file) => !existsSync(join(dist, file)))
if (missing.length > 0) fail(missing.map((file) => `the page loads ${file}, which is not in it`))

const read = (file) => readFileSync(join(dist, file), 'utf8')
const entry = { js: loads.js.map(read), css: loads.css.map(read) }
const loaded = new Set([...loads.js, ...loads.css])
const rest = { js: [], css: [] }
for (const name of readdirSync(assets).sort()) {
  const file = `assets/${name}`
  if (loaded.has(file)) continue
  if (name.endsWith('.js')) rest.js.push(read(file))
  else if (name.endsWith('.css')) rest.css.push(read(file))
}

const problems = checkEntry({ html, entry, rest })
if (problems.length > 0) fail(problems)

const sizes = [...loaded].map((file) => `${file} (${statSync(join(dist, file)).size} B)`)
console.log(
  [
    `check-production-entry: no rail code in what the page loads first, ` +
      `and all ${RAIL_MARKERS.length} markers found elsewhere in the build; ` +
      `none of the add fan's ${FAN_MARKERS.length} markers, the failed column's ` +
      `${FAILED_COLUMN_MARKERS.length} or the gate-only code's ${GATE_ONLY_MARKERS.length} ` +
      `in it either, and the page names no gate-open chunks:`,
    ...sizes.map((line) => `  ${line}`),
  ].join('\n')
)
