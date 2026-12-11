/**
 * The check that keeps the Orbit rail out of a production build's entry
 * (scripts/check-production-entry.mjs, run in CI right after the production build).
 *
 * The rail is a chunk of its own (components/OrbitRail/lazyOrbitRail.ts), fetched only when the
 * redesign gate is open, and production builds keep the gate closed. One static import of a rail
 * module would put it back in every visitor's first download, and nothing would look different.
 * The check reads what a built page loads before the app starts (dist/index.html: its scripts,
 * module preloads and stylesheets) and looks there for strings that only the rail's code has and
 * that survive minification. Each must still be found elsewhere in the build, so a rename in the
 * rail cannot turn the check into one that always passes; and two strings that every entry has must
 * be found in it, so it cannot pass by reading the wrong files either.
 *
 * Fixtures are made-up file contents in the shape a build writes, minified.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is this test's own mkdtemp */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  checkEntry,
  ENTRY_CONTROLS,
  FAN_MARKERS,
  OVERRIDE_MARKERS,
  pageLoads,
  RAIL_MARKERS,
} from '../../scripts/lib/production-entry.mjs'

const PAGE = `<!doctype html>
<html lang="en">
  <head>
    <script src="./theme-init.js"></script>
    <link rel="icon" href="./favicon.svg" />
    <script>/* boot watchdog */</script>
    <script type="module" crossorigin src="./assets/index-AbCd1234.js"></script>
    <link rel="modulepreload" crossorigin href="./assets/vendor-EfGh5678.js">
    <link rel="stylesheet" crossorigin href="./assets/index-IjKl9012.css">
    <link rel="preconnect" href="https://api.example.test" />
  </head>
  <body><div id="root"></div></body>
</html>`

// An entry as it should be: the old sidebar, the shell's tokens, and a dynamic import of the rail.
const ENTRY_JS =
  'var e=`profile-dropdown-btn`,t=`Toggle sidebar`;' +
  'const n=()=>import(`./OrbitRail-Mn0p3456.js`).then(e=>({default:e.OrbitRail}));'
const ENTRY_CSS = ':root{--sidebar-bg:#fff}.main{margin-left:var(--rail-offset)}'
// The rail's own chunk and stylesheet, with every marker in it.
const RAIL_JS =
  'var a=`rail-household`,b=new Intl.Segmenter(void 0,{granularity:`grapheme`});' +
  'n.setAttribute(`data-sat`,``);g.setAttribute(`data-group-disc`,``);' +
  's.style.setProperty(`--moon-x`,`2px`)'
const RAIL_CSS =
  '.rail{--sat-r:4px;--moon-x:0}.tok[data-warm]{opacity:1}.moon{translate:var(--moon-x) 0}'
// The add fan's chunk and stylesheet, with every marker in it.
const FAN_JS =
  'var m=`orbit-add-menu`;p.setAttribute(`data-pill`,``);f.style.setProperty(`--overshoot`,`12deg`)'
const FAN_CSS =
  '.r{--oa-focus-blur:10px;--oa-halo-hover:28%}.l{mask:conic-gradient(#000 0deg,transparent var(--overshoot))}'

const clean = () => ({
  html: PAGE,
  entry: { js: [ENTRY_JS], css: [ENTRY_CSS] },
  rest: { js: [RAIL_JS, FAN_JS], css: [RAIL_CSS, FAN_CSS] },
})

describe('pageLoads', () => {
  it('lists what the page loads before the app starts: scripts, module preloads, stylesheets', () => {
    expect(pageLoads(PAGE)).toEqual({
      js: ['theme-init.js', 'assets/index-AbCd1234.js', 'assets/vendor-EfGh5678.js'],
      css: ['assets/index-IjKl9012.css'],
    })
  })

  it('takes root paths as the dev server writes them, and leaves other origins out', () => {
    const page =
      '<script src="/theme-init.js"></script><script type="module" src="/assets/index-x.js">' +
      '</script><script src="https://cdn.example.test/a.js"></script>'
    expect(pageLoads(page)).toEqual({ js: ['theme-init.js', 'assets/index-x.js'], css: [] })
  })
})

describe('checkEntry', () => {
  it('passes an entry without the rail', () => {
    expect(checkEntry(clean())).toEqual([])
  })

  it('finds each rail marker in the entry JS or CSS', () => {
    for (const marker of RAIL_MARKERS) {
      const build = clean()
      const sample = marker.kind === 'js' ? RAIL_JS : RAIL_CSS
      build.entry[marker.kind] = [`${build.entry[marker.kind][0]}${sample}`]
      expect(checkEntry(build), marker.text).toContainEqual(
        expect.stringContaining(`rail code in the entry ${marker.kind.toUpperCase()}`)
      )
      expect(checkEntry(build).join('\n'), marker.text).toContain(marker.text)
    }
  })

  it('finds each add fan marker in the entry JS or CSS', () => {
    for (const marker of FAN_MARKERS) {
      const build = clean()
      const sample = marker.kind === 'js' ? FAN_JS : FAN_CSS
      build.entry[marker.kind] = [`${build.entry[marker.kind][0]}${sample}`]
      expect(checkEntry(build), marker.text).toContainEqual(
        expect.stringContaining(`add fan code in the entry ${marker.kind.toUpperCase()}`)
      )
      expect(checkEntry(build).join('\n'), marker.text).toContain(marker.text)
    }
  })

  it('fails when an add fan marker is nowhere in the build', () => {
    const build = clean()
    build.rest.js = [RAIL_JS, FAN_JS.replace('orbit-add-menu', 'orbit-add-list')]
    expect(checkEntry(build)).toEqual([
      expect.stringMatching(
        /^marker not found anywhere in the build: orbit-add-menu .*update FAN_MARKERS/
      ),
    ])
  })

  it('finds the gate override in the entry or in the page', () => {
    for (const marker of OVERRIDE_MARKERS) {
      const inScript = clean()
      inScript.entry.js = [`${ENTRY_JS}localStorage.getItem(\`${marker}\`)`]
      expect(checkEntry(inScript), marker).toContainEqual(
        expect.stringContaining(`gate override in the entry: ${marker}`)
      )
      const inPage = clean()
      inPage.html = PAGE.replace('/* boot watchdog */', `localStorage.getItem('${marker}')`)
      expect(checkEntry(inPage), marker).toContainEqual(
        expect.stringContaining(`gate override in the page: ${marker}`)
      )
    }
  })

  it('fails when a marker is nowhere in the build: the list is out of date', () => {
    const build = clean()
    build.rest.js = [RAIL_JS.replace('rail-household', 'rail-people'), FAN_JS]
    expect(checkEntry(build)).toEqual([
      expect.stringMatching(/^marker not found anywhere in the build: rail-household/),
    ])
  })

  it('fails when the entry lacks what every entry has: the wrong files were read', () => {
    for (const control of ENTRY_CONTROLS) {
      const build = clean()
      build.entry[control.kind] = [build.entry[control.kind][0].replace(control.text, 'x')]
      expect(checkEntry(build), control.text).toEqual([
        expect.stringContaining(`not an entry: no ${control.text} `),
      ])
    }
  })
})

describe('check-production-entry.mjs', () => {
  const script = resolve(__dirname, '../../scripts/check-production-entry.mjs')
  let dist = ''

  afterEach(() => {
    if (dist) rmSync(dist, { recursive: true, force: true })
    dist = ''
  })

  function build(files: Record<string, string>) {
    dist = mkdtempSync(join(tmpdir(), 'production-entry-'))
    mkdirSync(join(dist, 'assets'))
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dist, name), text)
  }

  function run(): { code: number; out: string } {
    try {
      return { code: 0, out: execFileSync(process.execPath, [script, dist], { encoding: 'utf8' }) }
    } catch (error) {
      const failed = error as { status: number; stdout: string; stderr: string }
      return { code: failed.status, out: `${failed.stdout}${failed.stderr}` }
    }
  }

  const files = {
    'index.html': PAGE,
    'theme-init.js': 'document.documentElement.style.background=`#fff`',
    'assets/index-AbCd1234.js': ENTRY_JS,
    'assets/vendor-EfGh5678.js': 'export const v=1',
    'assets/index-IjKl9012.css': ENTRY_CSS,
    'assets/OrbitRail-Mn0p3456.js': RAIL_JS,
    'assets/OrbitRail-Qr7s8901.css': RAIL_CSS,
    'assets/OrbitAdd-Tu2v3456.js': FAN_JS,
    'assets/OrbitAdd-Wx7y8901.css': FAN_CSS,
  }

  it('exits 0 on a build whose entry has no rail, naming the files it read', () => {
    build(files)
    const { code, out } = run()
    expect(code).toBe(0)
    expect(out).toContain('assets/index-AbCd1234.js')
    expect(out).toContain('assets/index-IjKl9012.css')
  })

  it('exits 1 and names the markers when the rail is in the entry', () => {
    build({
      ...files,
      'assets/index-AbCd1234.js': `${ENTRY_JS}${RAIL_JS}`,
      'assets/index-IjKl9012.css': `${ENTRY_CSS}${RAIL_CSS}`,
    })
    const { code, out } = run()
    expect(code).toBe(1)
    expect(out).toContain('rail-household')
    expect(out).toContain('--sat-r')
  })

  it('exits 1 and names the markers when the add fan is in the entry', () => {
    build({
      ...files,
      'assets/index-AbCd1234.js': `${ENTRY_JS}${FAN_JS}`,
      'assets/index-IjKl9012.css': `${ENTRY_CSS}${FAN_CSS}`,
    })
    const { code, out } = run()
    expect(code).toBe(1)
    expect(out).toContain('orbit-add-menu')
    expect(out).toContain('--oa-focus-blur')
  })

  it('exits 1 when there is no build to read', () => {
    dist = mkdtempSync(join(tmpdir(), 'production-entry-'))
    const { code, out } = run()
    expect(code).toBe(1)
    expect(out).toContain('index.html')
  })
})
