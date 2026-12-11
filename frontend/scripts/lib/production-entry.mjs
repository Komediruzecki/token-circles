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
// - each marker must still be found somewhere else in the build, so a rename in the rail or the
//   fan fails here instead of turning the check into one that always passes;
// - the entry must hold ENTRY_CONTROLS, which every entry has, so it cannot pass by reading the
//   wrong files.
//
// The gate's browser overrides (src/core/redesignGate.ts) are left out of a production build at
// compile time, and so is the head script's copy of them (src/redesignHead.ts); OVERRIDE_MARKERS
// must be in neither the entry nor the page.
//
// Run by scripts/check-production-entry.mjs, in CI right after the production build. Tested in
// src/__tests__/productionEntry.test.ts.
// ============================================================

/**
 * Only the rail's code has these. `kind` is where they live: its chunk's JS or its stylesheet.
 * Not Intl.Segmenter, which the household's initials use: html2canvas has it too.
 */
export const RAIL_MARKERS = [
  { kind: 'js', text: 'rail-household', what: "the household popover's id, RailHousehold.tsx" },
  { kind: 'js', text: 'data-sat', what: "a page's satellite, RailGroup.tsx" },
  { kind: 'js', text: 'data-group-disc', what: "a group's disc, RailGroup.tsx" },
  { kind: 'js', text: '--moon-x', what: "the moon's offset, set by OrbitRail.tsx" },
  { kind: 'css', text: '--sat-r', what: "a satellite's orbit, OrbitRail.module.css" },
  { kind: 'css', text: '--moon-x', what: "the moon's offset, OrbitRail.module.css" },
  { kind: 'css', text: 'data-warm', what: 'the warm token, OrbitRail.module.css' },
]

/** Only the add fan's code has these: its chunk's JS or its stylesheet. */
export const FAN_MARKERS = [
  { kind: 'js', text: 'orbit-add-menu', what: "the fan's menu id, OrbitAdd.tsx" },
  { kind: 'js', text: 'data-pill', what: "a chip's label pill, OrbitAdd.tsx" },
  { kind: 'js', text: '--overshoot', what: "the orbit line's run past the chips, OrbitAdd.tsx" },
  {
    kind: 'css',
    text: '--oa-focus-blur',
    what: 'the soft focus behind the fan, OrbitAdd.module.css',
  },
  { kind: 'css', text: '--oa-halo-hover', what: "the button's halo, OrbitAdd.module.css" },
  { kind: 'css', text: '--overshoot', what: 'the orbit line, OrbitAdd.module.css' },
]

/** Every entry has these: the old sidebar's profile button, and the sidebar's ground. */
export const ENTRY_CONTROLS = [
  { kind: 'js', text: 'profile-dropdown-btn', what: "the sidebar's profile button, App.tsx" },
  { kind: 'css', text: '--sidebar-bg', what: "the sidebar's ground, a theme token" },
]

/** The gate's browser overrides: the stored choice's key. Production has none. */
export const OVERRIDE_MARKERS = ['tc_redesign']

const TAG = /<(script|link)\b([^>]*)>/gi
const ATTRIBUTE = /\b(src|href|rel)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi

/** A page's path as a path in the build: `./a.js` and `/a.js` are `a.js`; other origins, null. */
function inBuild(path) {
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(path)) return null
  return path.replace(/^\.?\//, '')
}

/**
 * What a built page loads before the app starts, in page order: its scripts and module preloads
 * (`js`) and its stylesheets (`css`), as paths in the build.
 */
export function pageLoads(html) {
  const loads = { js: [], css: [] }
  for (const [, tag, attributes] of html.matchAll(TAG)) {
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
 * The problems with a build, none when its entry is free of the rail and the fan.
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
  const parts = [
    { name: 'rail', list: 'RAIL_MARKERS', markers: RAIL_MARKERS },
    { name: 'add fan', list: 'FAN_MARKERS', markers: FAN_MARKERS },
  ]
  for (const part of parts) {
    for (const marker of part.markers) {
      const kind = marker.kind.toUpperCase()
      if (has(entry[marker.kind], marker.text)) {
        problems.push(`${part.name} code in the entry ${kind}: ${marker.text} (${marker.what})`)
      } else if (!has(rest[marker.kind], marker.text)) {
        problems.push(
          `marker not found anywhere in the build: ${marker.text} (${marker.what}, ${kind}); ` +
            `update ${part.list} in scripts/lib/production-entry.mjs`
        )
      }
    }
  }
  for (const marker of OVERRIDE_MARKERS) {
    if (has(entry.js, marker)) problems.push(`gate override in the entry: ${marker}`)
    if (html.includes(marker)) problems.push(`gate override in the page: ${marker}`)
  }
  return problems
}
