/**
 * The check that keeps the Orbit rail and the add fan out of a production build's entry
 * (scripts/check-production-entry.mjs, run in CI right after the production build).
 *
 * The rail and the fan are chunks of their own (components/OrbitRail/lazyOrbitRail.ts,
 * components/OrbitAdd/lazyOrbitAdd.ts), fetched only when the redesign gate is open, and production
 * builds keep the gate closed. One static import of one of their modules would put it back in every
 * visitor's first download, and nothing would look different. The check reads what a built page
 * loads before the app starts (dist/index.html: its scripts, module preloads and stylesheets) and
 * looks there for strings that only their code has and that survive minification. Each of the
 * rail's must still be found elsewhere in the build, so a rename in the rail cannot turn the check
 * into one that always passes; a closed build has no fan chunk at all, so the fan's markers, and
 * those of what only the open gate draws, are held to the source files they name instead. Two
 * strings that every entry has must be found in it, so it cannot pass by reading the wrong files
 * either.
 *
 * Fixtures are made-up file contents in the shape a build writes, minified.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- this test's own mkdtemp, and the
   source files its markers name */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  checkEntry,
  ENTRY_CONTROLS,
  FAILED_COLUMN_MARKERS,
  FAN_MARKERS,
  GATE_ONLY_MARKERS,
  OVERRIDE_MARKERS,
  pageLoads,
  RAIL_MARKERS,
} from '../../scripts/lib/production-entry.mjs'
import { withRedesignHeadScript } from '../redesignHead'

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
// What each file of the rail that could reach the entry alone looks like in a minified build, cut
// from a real one, with its marker in it.
const ALONE = [
  {
    file: 'icons.tsx',
    kind: 'js',
    code: 'var T=e(`<svg><path d="M4.64 18.25a8.5 8.5 0 1 1 14.72 0"></svg>`);',
  },
  {
    file: 'railModel.ts',
    kind: 'js',
    code: '$=[{id:`calculators`,label:`Calculators`,pages:[`compound`,`emergency`,`rentBuy`]}];',
  },
  {
    file: 'orbitGeometry.ts',
    kind: 'js',
    code: 'Y={gap:6,padTop:36,padBottom:12,margin:8,reach:52,touchReach:60,minNodeX:18};',
  },
  {
    file: 'RailHousehold.module.css',
    kind: 'css',
    code: '._pop-head_13hs4_31{justify-content:space-between;padding:6px 10px 4px;display:flex}',
  },
] as const
// The rail's own chunk and stylesheet, with every marker in it.
const alone = (kind: 'js' | 'css') =>
  ALONE.filter((file) => file.kind === kind)
    .map((file) => file.code)
    .join('')
const RAIL_JS = [
  'var a=`rail-household`,b=new Intl.Segmenter(void 0,{granularity:`grapheme`});',
  'n.setAttribute(`data-sat`,``);g.setAttribute(`data-group-disc`,``);',
  's.style.setProperty(`--moon-x`,`2px`);',
  alone('js'),
].join('')
const RAIL_CSS = [
  '.rail{--sat-r:4px;--moon-x:0}.tok[data-warm]{opacity:1}.moon{translate:var(--moon-x) 0}',
  alone('css'),
].join('')
// The add fan's chunk and stylesheet as a build whose gate can open writes them, cut from a real
// one, with every marker in them. A build with the gate closed has neither.
const FAN_JS = [
  'K=`orbit-add-menu`,q=`(pointer: coarse)`;',
  'n=Y().map(e=>e.querySelector(`[data-pill]`)?.offsetWidth??0);',
  'm!==r.h&&h(e,`--overshoot`,r.h=m);',
].join('')
const FAN_CSS =
  '._root_e4w0f_7{--oa-dim:.6;--oa-focus-blur:12px;--oa-halo-mix:16%;--oa-halo-hover:28%}' +
  '._line_e4w0f_201{mask:conic-gradient(#000 0deg,transparent var(--overshoot))}'

const clean = () => ({
  html: PAGE,
  entry: { js: [ENTRY_JS], css: [ENTRY_CSS] },
  rest: { js: [RAIL_JS], css: [RAIL_CSS] },
})

// The column that stands in for the rail when its chunk fails, as a build whose gate can open
// writes it into the entry, cut from a real one.
const FAILED_JS = [
  'var j9=R(`<p id=rail-failed-line>The menu did not load.`);',
  'O_.errorWithStack(`A part of the page failed to load`,t,`ChunkBoundary`);',
  'var w9=R(`<svg><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"></svg>`,!1,!0,!1);',
  'const d9=e=>e?.querySelector(`:scope > [data-drawer]`)??null;',
].join('')
const FAILED_CSS =
  '._rail-failed_1mmqd_1{--tok:40px;--inset:18px;flex-direction:column;display:flex}' +
  '._rail-reload_1mmqd_38{align-items:center;gap:12px;width:100%;display:flex}' +
  '._scrim_1ab2c_11{display:none}._strip_1ab2c_54{display:none}'

// What the add button brings into the entry of a build whose gate can open, cut from a real one.
const GATE_ONLY_JS = [
  'var D5=R(`<button type=button data-test-id=orbit-more-fields>Transfer or more fields`);',
  'K5=R(`<p data-test-id=shortcuts-off>N, T and ? are off on this device. Settings turns them ',
  'back on, under Appearance.`);var N5=`finance-single-key-shortcuts`,P5=!0;',
].join('')
const GATE_ONLY_CSS =
  '._more-fields_19w4f_11{min-height:40px}._single-keys-off_19w4f_38{margin:0 0 12px}' +
  ':root[data-redesign]{--fab-halo:6px;--fab-lane-gap:8px}'

/** A marker as its source file writes it: a class as declared, a string in single quotes. */
function asWritten(marker: { kind: 'js' | 'css'; text: string }): string {
  if (marker.kind === 'css') {
    const local = /^\._(.+)_$/.exec(marker.text)
    if (local) return `.${local[1]} {`
    return marker.text.endsWith(':') ? `${marker.text} ` : marker.text
  }
  return marker.text.replace(/^`(.*)`$/, "'$1'")
}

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

  it('leaves out what a <template> names: the browser never loads it', () => {
    // A build whose gate is open by default names the rail's chunk there, for the service worker.
    const page = PAGE.replace(
      '<script>/* boot watchdog */</script>',
      '<template data-gate-chunks><link rel="modulepreload" href="./assets/OrbitRail-R1.js">' +
        '<link rel="stylesheet" href="./assets/OrbitRail-R2.css"></template>\n' +
        '    <script>/* boot watchdog */</script>'
    )
    expect(pageLoads(page)).toEqual(pageLoads(PAGE))
  })
})

describe('checkEntry', () => {
  it('passes an entry without the rail, in a build with no fan chunk', () => {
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

  it.each(ALONE)('finds $file when it reaches the entry by itself', ({ file, kind, code }) => {
    const build = clean()
    build.entry[kind] = [`${build.entry[kind][0]}${code}`]
    const problems = checkEntry(build)
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain(`rail code in the entry ${kind.toUpperCase()}`)
    expect(problems[0]).toContain(file)
  })

  it('passes an entry with longer names that only start like a marker', () => {
    const build = clean()
    build.entry.js = [
      `${ENTRY_JS}n.setAttribute(\`data-saturation\`,\`\`);s.style.setProperty(\`--moon-x2\`,0);`,
    ]
    build.entry.css = [`${ENTRY_CSS}.a[data-warmup]{--sat-rail:0;width:var(--moon-x2)}`]
    expect(checkEntry(build)).toEqual([])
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
    build.rest.js = [RAIL_JS.replace('rail-household', 'rail-people')]
    expect(checkEntry(build)).toEqual([
      expect.stringMatching(/^marker not found anywhere in the build: `rail-household`/),
    ])
  })

  it('finds each part of the failed column in the entry: a closed build never draws it', () => {
    for (const marker of FAILED_COLUMN_MARKERS) {
      const build = clean()
      const sample = marker.kind === 'js' ? FAILED_JS : FAILED_CSS
      build.entry[marker.kind] = [`${build.entry[marker.kind][0]}${sample}`]
      expect(checkEntry(build), marker.text).toContainEqual(
        expect.stringContaining(
          `failed column in the entry ${marker.kind.toUpperCase()}: ${marker.text}`
        )
      )
    }
  })

  it('finds each piece of gate-only code in the entry: a closed build never draws it', () => {
    for (const marker of GATE_ONLY_MARKERS) {
      const build = clean()
      const sample = marker.kind === 'js' ? GATE_ONLY_JS : GATE_ONLY_CSS
      build.entry[marker.kind] = [`${build.entry[marker.kind][0]}${sample}`]
      expect(checkEntry(build), marker.text).toContainEqual(
        expect.stringContaining(
          `gate-only code in the entry ${marker.kind.toUpperCase()}: ${marker.text}`
        )
      )
    }
  })

  // A closed build has none of these in its entry, and most of them nowhere, so the check cannot
  // hold them to the build, as it does the rail's: they are held to the source files they name.
  it.each([
    ['the failed column', FAILED_COLUMN_MARKERS],
    ['the add fan', FAN_MARKERS],
    ['the gate-only code', GATE_ONLY_MARKERS],
  ] as const)("finds each of %s's markers where its source writes it", (_, markers) => {
    for (const marker of markers) {
      const source = readFileSync(resolve(__dirname, '../..', marker.file), 'utf8')
      expect(source, marker.text).toContain(asWritten(marker))
    }
  })

  it('finds the gate-open chunks named in the page: a closed build names none', () => {
    // The page as the build's head plugin writes it when the gate is open by default: the service
    // worker would fetch the rail for every visitor.
    const build = clean()
    build.html = withRedesignHeadScript(PAGE, 'assets/redesign-gate-AbCd1234.js', [
      'assets/OrbitRail-Mn0p3456.js',
      'assets/OrbitRail-Qr7s8901.css',
    ])
    expect(checkEntry(build)).toEqual([
      expect.stringContaining('gate-open chunks named in the page: data-gate-chunks'),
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

  it('exits 1 and names the gate-only code when it is in the entry', () => {
    build({
      ...files,
      'assets/index-AbCd1234.js': `${ENTRY_JS}${GATE_ONLY_JS}`,
      'assets/index-IjKl9012.css': `${ENTRY_CSS}${GATE_ONLY_CSS}`,
    })
    const { code, out } = run()
    expect(code).toBe(1)
    expect(out).toContain('Transfer or more fields')
    expect(out).toContain('--fab-lane-gap:')
  })

  it('exits 1 and names the failed column when it is in the entry', () => {
    build({
      ...files,
      'assets/index-AbCd1234.js': `${ENTRY_JS}${FAILED_JS}`,
      'assets/index-IjKl9012.css': `${ENTRY_CSS}${FAILED_CSS}`,
    })
    const { code, out } = run()
    expect(code).toBe(1)
    expect(out).toContain('The menu did not load.')
    expect(out).toContain('._rail-failed_')
  })

  it('exits 1 when the page names the gate-open chunks', () => {
    build({
      ...files,
      'index.html': withRedesignHeadScript(PAGE, 'assets/redesign-gate-AbCd1234.js', [
        'assets/OrbitRail-Mn0p3456.js',
        'assets/OrbitRail-Qr7s8901.css',
      ]),
      'assets/redesign-gate-AbCd1234.js': 'document.documentElement.dataset.x=1',
    })
    const { code, out } = run()
    expect(code).toBe(1)
    expect(out).toContain('data-gate-chunks')
  })

  it('exits 1 when there is no build to read', () => {
    dist = mkdtempSync(join(tmpdir(), 'production-entry-'))
    const { code, out } = run()
    expect(code).toBe(1)
    expect(out).toContain('index.html')
  })
})
