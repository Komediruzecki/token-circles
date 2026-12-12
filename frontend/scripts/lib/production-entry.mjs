// ============================================================
// production-entry — are the Orbit rail and the add fan out of a production build's entry?
//
// The rail (src/components/OrbitRail) and the add button's fan (src/components/OrbitAdd) are
// chunks of their own, fetched only when the redesign gate is open (lazyOrbitRail.ts and
// lazyOrbitAdd.ts), and a production build keeps the gate closed. One static import of one of
// their modules would put it back into what every visitor downloads first, and nothing on the page
// would show it. This reads what a built page loads before the app starts and looks there for
// strings that only their code has and that minification keeps (ids, attribute names, CSS custom
// properties).
//
// Two guards keep the check honest:
// - each rail marker must still be found somewhere else in the build, so a rename in the rail
//   fails here instead of turning the check into one that always passes;
// - the entry must hold ENTRY_CONTROLS, which every entry has, so it cannot pass by reading the
//   wrong files.
//
// A production build with the gate closed has no fan chunk at all (lazyOrbitAdd.ts leaves its
// import out there), so the fan's markers cannot be looked for elsewhere in that build: like the
// markers below that a closed build has nowhere, src/__tests__/productionEntry.test.ts holds each
// to the source file it names instead.
//
// The gate's browser overrides (src/core/redesignGate.ts) are left out of a production build at
// compile time, and so is the head script's copy of them (src/redesignHead.ts); OVERRIDE_MARKERS
// must be in neither the entry nor the page.
//
// So is the column that stands in for the rail when its chunk fails to load, and so is what the
// add button brings into the entry where the gate can open (GATE_ONLY_MARKERS): App and the
// components it draws test REDESIGN_CAN_OPEN (src/core/redesignGate.ts) where they use them, so a
// production build with the gate closed has none of them. FAILED_COLUMN_MARKERS and
// GATE_ONLY_MARKERS must not be in the entry. A build whose gate can open keeps all of it in its
// entry, so the check is for a production build with the gate closed, as CI's is.
//
// Nor does that build's page name the gate-open chunks for the service worker (GATE_CHUNKS_MARK):
// the worker fetches what a page names, so a closed page that named them would have every visitor
// fetch the rail and the fan.
//
// Run by scripts/check-production-entry.mjs, in CI right after the production build. Tested in
// src/__tests__/productionEntry.test.ts.
// ============================================================

/**
 * Only the rail's code has these, written as the minified build writes them. `kind` is where they
 * live: its chunk's JS or its stylesheet. Each is a whole form (a string with its quotes, a
 * property with its colon, a selector with its brackets), so a longer name elsewhere, such as a
 * `data-saturation` attribute, cannot match. Every file of the rail that could reach the entry by
 * itself has one; RailToken and RailPin import OrbitRail.module.css, so its markers cover them.
 * Not Intl.Segmenter, which the household's initials use: html2canvas has it too.
 */
export const RAIL_MARKERS = [
  { kind: 'js', text: '`rail-household`', what: "the household popover's id, RailHousehold.tsx" },
  { kind: 'js', text: '`data-sat`', what: "a page's satellite, RailGroup.tsx" },
  { kind: 'js', text: '`data-group-disc`', what: "a group's disc, RailGroup.tsx" },
  { kind: 'js', text: '`--moon-x`', what: "the moon's offset, set by OrbitRail.tsx" },
  {
    kind: 'js',
    text: 'd="M4.64 18.25a8.5 8.5 0 1 1 14.72 0"',
    what: "the dashboard glyph's arc, icons.tsx",
  },
  {
    kind: 'js',
    text: '[`compound`,`emergency`,`rentBuy`]',
    what: "the Calculators group's pages, railModel.ts",
  },
  { kind: 'js', text: 'touchReach:60', what: "a flyout's reach on touch, orbitGeometry.ts" },
  { kind: 'css', text: '--sat-r:', what: "a satellite's orbit, OrbitRail.module.css" },
  { kind: 'css', text: 'var(--moon-x)', what: "the moon's offset, OrbitRail.module.css" },
  { kind: 'css', text: '[data-warm]', what: 'the warm token, OrbitRail.module.css' },
  {
    kind: 'css',
    text: '._pop-head_',
    what: "the household popover's head, RailHousehold.module.css",
  },
]

/**
 * Of what the page loads first, only the failed column has these (RailFailed and its own
 * stylesheet, the boundary that draws it, and the one glyph it draws, which the rail's chunk draws
 * too as its refresh glyph), written as the minified build writes them. A production build with
 * the gate closed has none of them in its entry, and most of them nowhere, so unlike the rail's
 * they cannot be looked for elsewhere in the build: src/__tests__/productionEntry.test.ts holds
 * each to the source file it names instead.
 */
export const FAILED_COLUMN_MARKERS = [
  {
    kind: 'js',
    text: 'The menu did not load.',
    file: 'src/components/OrbitRail/RailFailed.tsx',
    what: "the failed column's line, RailFailed.tsx",
  },
  {
    kind: 'js',
    text: '`A part of the page failed to load`',
    file: 'src/components/ChunkBoundary.tsx',
    what: "the boundary's log line, ChunkBoundary.tsx",
  },
  {
    kind: 'js',
    text: 'd="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"',
    file: 'src/components/OrbitRail/RailIcon.tsx',
    what: 'the reload glyph, RailIcon.tsx',
  },
  {
    kind: 'css',
    text: '._rail-failed_',
    file: 'src/components/OrbitRail/RailFailed.module.css',
    what: 'the failed column, RailFailed.module.css',
  },
  {
    kind: 'css',
    text: '._rail-reload_',
    file: 'src/components/OrbitRail/RailFailed.module.css',
    what: 'its Reload, RailFailed.module.css',
  },
  {
    kind: 'js',
    text: '`:scope > [data-drawer]`',
    file: 'src/components/OrbitRail/RailDrawer.tsx',
    what: 'the phone drawer lookup, RailDrawer.tsx',
  },
  {
    kind: 'css',
    text: '._scrim_',
    file: 'src/components/OrbitRail/RailDrawer.module.css',
    what: 'the phone drawer scrim, RailDrawer.module.css',
  },
  {
    kind: 'css',
    text: '._strip_',
    file: 'src/components/OrbitRail/RailDrawer.module.css',
    what: 'the phone top strip, RailDrawer.module.css',
  },
]

/**
 * Only the add fan's code has these (its chunk's JS and its stylesheet), written as the minified
 * build writes them, each a whole form as RAIL_MARKERS are. A production build with the gate closed
 * has none of them anywhere, so src/__tests__/productionEntry.test.ts holds each to the source file
 * it names.
 */
export const FAN_MARKERS = [
  {
    kind: 'js',
    text: '`orbit-add-menu`',
    file: 'src/components/OrbitAdd/OrbitAdd.tsx',
    what: "the fan's menu id, OrbitAdd.tsx",
  },
  {
    kind: 'js',
    text: '`[data-pill]`',
    file: 'src/components/OrbitAdd/OrbitAdd.tsx',
    what: "a chip's label pill, OrbitAdd.tsx",
  },
  {
    kind: 'js',
    text: '`--overshoot`',
    file: 'src/components/OrbitAdd/OrbitAdd.tsx',
    what: "the orbit line's run past the chips, OrbitAdd.tsx",
  },
  {
    kind: 'css',
    text: '--oa-focus-blur:',
    file: 'src/components/OrbitAdd/OrbitAdd.module.css',
    what: 'the soft focus behind the fan, OrbitAdd.module.css',
  },
  {
    kind: 'css',
    text: '--oa-halo-hover:',
    file: 'src/components/OrbitAdd/OrbitAdd.module.css',
    what: "the button's halo, OrbitAdd.module.css",
  },
  {
    kind: 'css',
    text: 'var(--overshoot)',
    file: 'src/components/OrbitAdd/OrbitAdd.module.css',
    what: 'the orbit line, OrbitAdd.module.css',
  },
]

/**
 * What the add button brings into the entry of a build whose gate can open, written as the
 * minified build writes it: the quick entry's way to the full form, the shortcuts guide's note,
 * the N, T and ? switch's stored choice, and the stylesheet with their classes and the lane the
 * button keeps clear on a wide screen. A production build with the gate closed has none of it
 * anywhere, so src/__tests__/productionEntry.test.ts holds each to the source file it names.
 */
export const GATE_ONLY_MARKERS = [
  {
    kind: 'js',
    text: 'Transfer or more fields',
    file: 'src/components/GuidedOrbit.tsx',
    what: "the quick entry's way to the full form, GuidedOrbit.tsx",
  },
  {
    kind: 'js',
    text: 'N, T and ? are off on this device.',
    file: 'src/components/KeyboardShortcutsModal.tsx',
    what: "the shortcuts guide's note, KeyboardShortcutsModal.tsx",
  },
  {
    kind: 'js',
    text: '`finance-single-key-shortcuts`',
    file: 'src/core/singleKeySwitch.ts',
    what: "the switch's stored choice, singleKeySwitch.ts",
  },
  {
    kind: 'css',
    text: '._more-fields_',
    file: 'src/components/OrbitAdd/OrbitAddEntry.module.css',
    what: 'the way to the full form, OrbitAddEntry.module.css',
  },
  {
    kind: 'css',
    text: '._single-keys-off_',
    file: 'src/components/OrbitAdd/OrbitAddEntry.module.css',
    what: "the guide's note, OrbitAddEntry.module.css",
  },
  {
    kind: 'css',
    text: '--fab-lane-gap:',
    file: 'src/components/OrbitAdd/OrbitAddEntry.module.css',
    what: "the button's lane, OrbitAddEntry.module.css",
  },
]

/** Every entry has these: the old sidebar's profile button, and the sidebar's ground. */
export const ENTRY_CONTROLS = [
  { kind: 'js', text: 'profile-dropdown-btn', what: "the sidebar's profile button, App.tsx" },
  { kind: 'css', text: '--sidebar-bg', what: "the sidebar's ground, a theme token" },
]

/** The gate's browser overrides: the stored choice's key. Production has none. */
export const OVERRIDE_MARKERS = ['tc_redesign']

/**
 * The attribute of the template in which a build whose gate is open by default names the rail's
 * chunk and stylesheet, for the service worker (src/redesignHead.ts). A closed page has none.
 */
export const GATE_CHUNKS_MARK = 'data-gate-chunks'

const TAG = /<(script|link)\b([^>]*)>/gi
// A template's contents are parsed but never loaded: a build whose gate is open by default names
// the rail's chunk in one, for the service worker (src/redesignHead.ts).
const TEMPLATE = /<template\b[^>]*>[\s\S]*?<\/template>/gi
const ATTRIBUTE = /\b(src|href|rel)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi

/** A page's path as a path in the build: `./a.js` and `/a.js` are `a.js`; other origins, null. */
function inBuild(path) {
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(path)) return null
  return path.replace(/^\.?\//, '')
}

/**
 * What a built page loads before the app starts, in page order: its scripts and module preloads
 * (`js`) and its stylesheets (`css`), as paths in the build. Not what a `<template>` holds.
 */
export function pageLoads(html) {
  const loads = { js: [], css: [] }
  for (const [, tag, attributes] of html.replace(TEMPLATE, '').matchAll(TAG)) {
    const values = {}
    for (const [, name, double, single, bare] of attributes.matchAll(ATTRIBUTE)) {
      values[name.toLowerCase()] = double ?? single ?? bare
    }
    const rel = (values.rel ?? '').toLowerCase()
    let kind = null
    if (tag.toLowerCase() === 'script' && values.src) kind = 'js'
    else if (rel === 'modulepreload' && values.href) kind = 'js'
    else if (rel === 'stylesheet' && values.href) kind = 'css'
    if (kind === null) continue
    const path = inBuild(kind === 'js' && values.src ? values.src : values.href)
    if (path !== null) loads[kind].push(path)
  }
  return loads
}

/**
 * The problems with a build, none when its entry is free of the rail, the fan and what only the
 * open gate draws.
 * `entry` holds the contents of what the page loads first (pageLoads), `rest` every other JS and
 * CSS file of the build, and `html` the page itself.
 */
export function checkEntry({ html, entry, rest }) {
  const has = (files, text) => files.some((file) => file.includes(text))

  // Read the wrong files and nothing else said here would mean anything.
  const notEntry = ENTRY_CONTROLS.filter((control) => !has(entry[control.kind], control.text))
  if (notEntry.length > 0) {
    return notEntry.map(
      (control) =>
        `not an entry: no ${control.text} (${control.what}) in the ${control.kind.toUpperCase()} ` +
        'the page loads first'
    )
  }

  const problems = []
  for (const marker of RAIL_MARKERS) {
    const kind = marker.kind.toUpperCase()
    if (has(entry[marker.kind], marker.text)) {
      problems.push(`rail code in the entry ${kind}: ${marker.text} (${marker.what})`)
    } else if (!has(rest[marker.kind], marker.text)) {
      problems.push(
        `marker not found anywhere in the build: ${marker.text} (${marker.what}, ${kind}); ` +
          'update RAIL_MARKERS in scripts/lib/production-entry.mjs'
      )
    }
  }
  for (const marker of FAN_MARKERS) {
    if (has(entry[marker.kind], marker.text)) {
      problems.push(
        `add fan code in the entry ${marker.kind.toUpperCase()}: ${marker.text} (${marker.what})`
      )
    }
  }
  const neverDrawn = [
    { name: 'failed column', markers: FAILED_COLUMN_MARKERS },
    { name: 'gate-only code', markers: GATE_ONLY_MARKERS },
  ]
  for (const { name, markers } of neverDrawn) {
    for (const marker of markers) {
      if (has(entry[marker.kind], marker.text)) {
        problems.push(
          `${name} in the entry ${marker.kind.toUpperCase()}: ${marker.text} ` +
            `(${marker.what}); a production build with the gate closed never draws it`
        )
      }
    }
  }
  for (const marker of OVERRIDE_MARKERS) {
    if (has(entry.js, marker)) problems.push(`gate override in the entry: ${marker}`)
    if (html.includes(marker)) problems.push(`gate override in the page: ${marker}`)
  }
  if (html.includes(GATE_CHUNKS_MARK)) {
    problems.push(
      `gate-open chunks named in the page: ${GATE_CHUNKS_MARK} (src/redesignHead.ts); the service ` +
        'worker would fetch the rail and the fan for every visitor of a production build with the ' +
        'gate closed'
    )
  }
  return problems
}
