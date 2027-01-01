/**
 * Every floating surface draws its own edge (UI-28).
 *
 * A menu, dropdown, popover, tooltip or toast opens over a page painted much like itself: a white
 * dropdown over a white card in Dawn, a navy one over a navy card in Orbit. Its edge is the only
 * thing that says where it ends. Measured on 19 Nov 2026, most of them drew that edge in
 * `--border`, the hairline between cards: 1.27:1 against the card under them in Dawn and 1.32:1
 * in Orbit. Chart tooltips drew none, and in Orbit their 80% black sat 1.22:1 on the card.
 *
 * So every floating surface paints itself from one pair of theme tokens, `--surface-floating`
 * and `--border-floating`, which each theme sets where it sets its grounds, at values its own
 * grounds can see: an edge of at least 2:1 against them in a light theme and 3:1 in a dark one.
 * The pair is the card menu's (OverflowMenu), measured at 2.35:1 and 3.07:1 on the card.
 *
 * This file checks both halves: each theme's pair meets the numbers, and each floating surface
 * uses the pair. Dialogs are checked in dialogEdges.test.ts.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is walked from src/, not
   supplied by anything outside this file. */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  colour,
  contrast,
  cssFiles,
  over,
  paint,
  ratio,
  rules,
  setBy,
  SRC,
  THEMED,
} from './themeCss'
import type { Rgba, Rule, Tokens } from './themeCss'

/** Every floating surface, by the stylesheet and selector that paint it. */
const FLOATING: ReadonlyArray<readonly [file: string, selector: string, what: string]> = [
  [
    'components/OverflowMenu.module.css',
    '.menu',
    'the card menu on Loans and the other card lists',
  ],
  [
    'components/MultiSelectDropdown.module.css',
    '.popover',
    'the redesigned multi-select filter dropdowns',
  ],
  ['components/InfoTip.module.css', '.panel', 'the explanation behind an (i)'],
  ['components/ExampleDataBanner.module.css', '.panel', "the example data's Refresh panel"],
  ['components/Spotlight.module.css', '.tooltip', "a guided tour's step"],
  ['components/Profile.module.css', '.profileDropdownMenu.visible', 'the profile switcher'],
  ['components/Toast.module.css', '.toast', 'toasts, in every kind'],
  ['components/PasskeyNudge.module.css', '.nudge', 'the passkey offer after a sign-in'],
  [
    'components/HomeScreenNotice.module.css',
    '.notice',
    "the Home Screen notice in an iPhone's Safari tab",
  ],
  ['components/charts/charts.module.css', '.tooltip', 'the SVG dashboard chart tooltip'],
  [
    'components/CaptchaCheck.module.css',
    '.bottomSheet',
    'the interactive Turnstile verification bottom sheet',
  ],
  [
    'features/transactionsRedesign/TransactionsRedesign.module.css',
    '.backToTop',
    'Back to top, over the Transactions list',
  ],
  [
    'features/transactionsRedesign/TransactionsRedesign.module.css',
    '.bulkBar',
    'the bulk bar, floating over the Transactions list while rows are selected',
  ],
  [
    'features/transactionsRedesign/TransactionsRedesign.module.css',
    '.listKeys:focus-visible',
    "the phone list's keyboard stop, over the list's top while it has focus",
  ],
  [
    'features/whereItWent/WhereItWent.module.css',
    '.findMenu',
    'the cross-group category finder menu on Where It Went',
  ],
]

/**
 * The Orbit rail's own floating surfaces (the redesign): a token's
 * label pill, a group's flyout and the profile popover. They open from the navy rail over the page, so
 * they are painted from the rail's pair, `--sidebar-raise` and `--sidebar-edge`, which each theme sets beside its
 * other rail tokens. The edge, laid over the raise, meets UI-28's numbers on every page ground,
 * and the text on them reads 4.5:1 on the raise. The rail itself is the app's frame.
 */
const RAIL_FLOATING: ReadonlyArray<readonly [file: string, selector: string, what: string]> = [
  ['components/OrbitRail/OrbitRail.module.css', '.pill', "a rail token's label, opened as a pill"],
  ['components/OrbitRail/OrbitRail.module.css', '.orbit', "a rail group's flyout"],
  [
    'components/OrbitRail/RailHousehold.module.css',
    '.popover',
    "the profile popover beside the rail's chip",
  ],
]

/** Where the text on the rail's floating surfaces is styled. */
const TEXT_ON_RAIL_FLOATING: ReadonlyArray<readonly [file: string, inside: RegExp]> = [
  ['components/OrbitRail/OrbitRail.module.css', /^\.(?:pill|orbit|caption|sub)\b/],
  ['components/OrbitRail/RailHousehold.module.css', /^\.pop/],
]

/**
 * Positioned, stacked and painted, yet not a surface floating over content. Backdrops are not
 * listed: a rule pinned to all four edges of the screen is a backdrop or a screen, not a surface.
 */
const NOT_FLOATING: Record<string, string> = {
  'components/Layout.module.css .sidebar': 'the app frame the content sits beside',
  'components/Layout.module.css .mobile-toggle': 'a button',
  'components/Layout.module.css .fab': 'a button filled with --action',
  'features/billsRedesign/RecurringOrbit.module.css .group':
    'a circle on the wheel of bills, drawn into its card',
  'features/billsRedesign/RecurringOrbit.module.css .groupName':
    'a name on the wheel, on its card, which the orbit stops short of',
  'features/firstMonth/MonthPanels.module.css .mark':
    "where a car's cost stands on its strip, drawn into the screen",
  'components/GuidedOrbit.module.css .key::before': 'the print of a finger under a digit',
  'components/OrbitAdd/OrbitAdd.module.css .button': 'a button filled with --action',
  'components/OrbitAdd/OrbitAdd.module.css .disc':
    "the add menu's disc, filled with --action, which stands off every ground at 7:1",
  'styles/materials.css .tc-track::before': 'the plate under the chosen word of a switcher',
  'styles/materials.css .tc-dialog .tc-track::before':
    'the plate under the chosen word of a switcher',
  'features/dashboardRedesign/SubscriptionsView.module.css .stackFace':
    'a circle in a same-day stack on the bills line, not a surface over content',
  'features/dashboardRedesign/HeaderPanel.module.css .dialog':
    'the redesigned dashboard views dialog: dialogEdges.test.ts checks its edge',
  'components/GlobalUtility/GlobalUtilityHost.module.css .dialog':
    'the app-wide search and activity dialog: dialogEdges.test.ts checks its edge',
  'styles/index.css body::before': 'the strip under the phone status bar, painted in --bg',
  'features/progress/Years.module.css .cursor::before':
    'the ring on the year being read, on the line of years',
  'components/OrbitalDivider.module.css .dot': 'the dot on a section line',
  'features/dashboardRedesign/MonthLine.module.css .dot': 'today, a dot on the month line',
  'features/dashboardRedesign/MonthLine.module.css .due': "a due day's button on the month line",
  'styles/lines.css .tc-traveller-head': 'the spark that runs along a section line',
  'components/PeriodOrbit.module.css .monthBtn': "a month's button on the period orbit",
  'components/PeriodOrbit.module.css .core': "the period orbit's centre disc",
  'components/TokenOrbitLink.module.css .token': 'the dot that orbits a link',
  'components/guidance/BenchmarkCards.module.css .mark': "the marker on a benchmark's scale",
  'components/onboarding/Onboarding.module.css .doneSatellite::after': "a finished step's dot",
  'components/tours/TourPath.module.css .doneCheck': "the tick on a finished tour's circle",
  'features/loans/Loans.module.css .card-handle': "the pull on a loan card's bottom edge",
  'components/OrbitRail/OrbitRail.module.css .rail':
    'the Orbit rail, the app frame the content sits beside',
  'components/Layout.module.css .rail-placeholder':
    "the Orbit rail's column while its chunk loads, the same frame with nothing on it",
  'components/OrbitRail/OrbitRail.module.css .moon':
    'the dot on the rail that marks the page on screen',
  'components/OrbitRail/OrbitRail.module.css .pin': "a button on the rail's edge",
  "components/OrbitRail/RailDrawer.module.css [data-rail='drawer'] > .strip":
    "a phone's top strip, the band the drawer's toggle sits in: the app frame, painted in --bg",
}

/**
 * Styles written in script that position and paint a box, by file: a JSX style object, a style
 * string or a cssText. A floating surface belongs in a stylesheet, where the checks below read it;
 * these are the ones that stay, and why.
 */
const INLINE: Record<string, string> = {
  'components/BillingPlans.tsx': "the badge on a plan card's top edge, not a surface over content",
}

/** Every script in src/ but the tests. */
function scriptFiles(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      if (entry !== '__tests__') scriptFiles(full, found)
    } else if (/\.tsx?$/.test(entry) && !/\.(?:test|d)\.tsx?$/.test(entry)) found.push(full)
  }
  return found
}

/** The text between the braces around `at`, nested braces and all. */
function enclosingBraces(source: string, at: number): string {
  let start = at
  for (let depth = 0; start > 0; start--) {
    const c = source.charAt(start - 1)
    if (c === '}') depth++
    else if (c === '{' && depth-- === 0) break
  }
  let end = at
  for (let depth = 0; end < source.length; end++) {
    const c = source.charAt(end)
    if (c === '{') depth++
    else if (c === '}' && depth-- === 0) break
  }
  return source.slice(start, end)
}

/**
 * Each style a script writes inline that positions its box: a CSS string (`style="..."` or a
 * cssText), or an object around a `position: 'fixed'` or `'absolute'` (a JSX style, a style
 * signal, a constant). An object's values are read up to the first comma, which is enough to tell
 * a background from none.
 */
function inlineStyles(file: string): Array<Map<string, string>> {
  const source = readFileSync(file, 'utf8')
  const strings = [...source.matchAll(/(?:cssText\s*=\s*'|style=")([^'"]*)['"]/g)].map(([, css]) =>
    [...css.matchAll(/([\w-]+)\s*:\s*([^;]+)/g)].map(([, k, v]) => [k, v.trim()] as const)
  )
  const objects = [...source.matchAll(/position:\s*['"](?:fixed|absolute)['"]/g)].map((match) =>
    [...enclosingBraces(source, match.index).matchAll(/['"]?([\w-]+)['"]?\s*:\s*([^,\n]+)/g)].map(
      ([, k, v]) => [k, v.trim().replace(/^['"`]|['"`]$/g, '')] as const
    )
  )
  return [...strings, ...objects]
    .map((entries) => new Map(entries))
    .filter((d) => /^(?:fixed|absolute)$/.test(d.get('position') ?? ''))
}

/** The grounds a floating surface opens over at rest. The hover grounds are under the pointer. */
const GROUNDS = ['--bg', '--bg-secondary', '--surface', '--card-bg', '--table-header-bg']

/** The edge each colour scheme needs against every ground: UI-28's numbers. */
const MIN_EDGE = { light: 2, dark: 3 } as const

/**
 * Where the text on each floating surface is styled: the surface's stylesheet, and the rules in
 * it that paint inside the surface. A stylesheet that holds only its surface takes every rule but
 * the ones on the page (the trigger that opens a menu), so a rule added to it is checked; one
 * that also styles the page names the surface's rules. Dots, colour bars and dividers carry no
 * text and are left out.
 */
const TEXT_ON_FLOATING: ReadonlyArray<readonly [file: string, inside: RegExp]> = [
  ['components/OverflowMenu.module.css', /^\.(?!trigger\b)/],
  ['components/MultiSelectDropdown.module.css', /^\.(?!trigger|swatch|chevron|divider|optionDot)/],
  ['components/InfoTip.module.css', /^\.(?!trigger\b)/],
  ['components/ExampleDataBanner.module.css', /^\.panel/],
  ['components/Spotlight.module.css', /^\.(?!overlay\b|backdropSvg\b)/],
  ['components/Profile.module.css', /^\.profileDropdown(?:Menu|Item|Header|Status)\b/],
  ['components/Toast.module.css', /^\.(?!toastContainer\b)/],
  ['components/PasskeyNudge.module.css', /^\./],
  ['components/HomeScreenNotice.module.css', /^\./],
  ['components/charts/charts.module.css', /^\.tooltip/],
  ['components/CaptchaCheck.module.css', /^\.(?:bottomSheet|sheet)/],
  // The bulk bar's dot is a mark beside its count, not a ground any text is painted on.
  [
    'features/transactionsRedesign/TransactionsRedesign.module.css',
    /^\.(?:backToTop|bulk(?!Dot)|listKeys)/,
  ],
  ['features/whereItWent/WhereItWent.module.css', /^\.(?:findMenu|findOption|findAddOption)/],
]

/** Text needs 4.5:1 on whatever it is painted on (WCAG 1.4.3). */
const MIN_TEXT = 4.5

/** A focus ring is a mark, not text: 3:1 on what it is drawn over (WCAG 1.4.11). */
const MIN_RING = 3

/** Strips every bracketed group, so `transparent` inside a colour function is not read as one. */
function outside(value: string): string {
  let rest = value
  while (/\([^()]*\)/.test(rest)) rest = rest.replace(/\([^()]*\)/g, '')
  return rest
}

/** A border someone can see: not `none`, not zero wide, not the bare `transparent` keyword. */
function isVisible(border: string | undefined): boolean {
  if (border === undefined || /^(?:none|0)(?:\s|$)/.test(border)) return false
  return !/\btransparent\b/.test(outside(border))
}

function background(rule: Rule): string | undefined {
  return rule.decls.get('background') ?? rule.decls.get('background-color')
}

/** Covers the screen from edge to edge: a backdrop, a boot screen, never a surface over content. */
function coversScreen(d: Map<string, string>): boolean {
  if (/^0(?:px)?$/.test(d.get('inset') ?? '')) return true
  const zero = (side: string) => /^0(?:px|%)?$/.test(d.get(side) ?? '')
  const full = (size: string) => /^100(?:%|vw|vh|dvh)$/.test(d.get(size) ?? '')
  return (
    zero('top') &&
    zero('left') &&
    (zero('right') || full('width')) &&
    (zero('bottom') || full('height'))
  )
}

const all = cssFiles().sort().flatMap(rules)
const find = (file: string, selector: string) =>
  all.find((r) => r.file === file && r.selector === selector)

describe('every floating surface draws its own edge', () => {
  it('finds no floating surface that is not on the list', () => {
    const listed = new Set(
      [...FLOATING, ...RAIL_FLOATING].map(([file, selector]) => `${file} ${selector}`)
    )
    const unlisted = all
      .filter((r) => /^(?:absolute|fixed)$/.test(r.decls.get('position') ?? ''))
      // Set apart from what is under it: stacked over it, shadowed, or edged.
      .filter(
        (r) =>
          r.decls.has('z-index') || r.decls.has('box-shadow') || isVisible(r.decls.get('border'))
      )
      .filter((r) => {
        const bg = background(r)
        return bg !== undefined && !/^(?:none|transparent)$/.test(bg)
      })
      .filter((r) => !coversScreen(r.decls))
      .map((r) => `${r.file} ${r.selector}`)
      .filter((key) => !listed.has(key) && !(key in NOT_FLOATING))
    // A new menu, popover or tooltip lands here. Paint it from the pair, as the ones on the
    // list are, and add it to FLOATING; if it is not a surface over content, say why in
    // NOT_FLOATING.
    expect(unlisted).toEqual([])
  })

  it('finds no style written in script that positions and paints a box it does not know', () => {
    const found = scriptFiles(SRC)
      .filter((file) =>
        inlineStyles(file).some((d) => {
          const bg = d.get('background') ?? d.get('background-color')
          return bg !== undefined && !/^(?:none|transparent)$/.test(bg) && !coversScreen(d)
        })
      )
      .map((file) => relative(SRC, file))
      .sort()
    // A menu, card or tooltip styled inline lands here, out of reach of every check in this file.
    // Move it to a stylesheet and paint it from the pair; if it is not a surface over content,
    // say what it is in INLINE.
    expect(found).toEqual(Object.keys(INLINE).sort())
  })

  it.each(FLOATING)(
    '%s %s, %s, paints the floating surface and draws the floating edge',
    (file, selector) => {
      const rule = find(file, selector)
      expect(rule, `${file} has no ${selector}`).toBeDefined()
      expect(background(rule!)).toMatch(/var\(--surface-floating\)/)
      const border = rule!.decls.get('border')
      expect(isVisible(border)).toBe(true)
      expect(border).toMatch(/var\(--border-floating\)/)
    }
  )
})

describe.each(THEMED)(
  "$id's floating pair meets UI-28's numbers on its own grounds",
  ({ scheme, tokens }) => {
    it('is opaque, with an edge it can see', () => {
      for (const name of ['--surface-floating', '--border-floating'])
        expect(paint(`var(${name})`, tokens)?.[3], name).toBe(1)
      const weak = GROUNDS.map(
        (ground) => [ground, contrast(tokens, '--border-floating', ground)] as const
      ).filter(([, found]) => found < MIN_EDGE[scheme])
      expect(weak).toEqual([])
    })
  }
)

/** A hover or focus state: it repaints a rule that is already there. */
const STATE = /:(?:hover|focus-visible|focus|active)\b/
const painted = (value: string | undefined): value is string =>
  value !== undefined && !/^(?:none|transparent)$/.test(value)

interface TextPair {
  where: string
  ink: string
  /** What the text sits on, laid over the floating surface; the surface itself when undefined. */
  ground?: string
}

/**
 * Each colour of text in a scope with what it is painted on. A rule that paints its own
 * background is measured on it. Text that does not is measured on the surface and on every block
 * in the scope that paints one under text, such as a popover's header band. A hover that only
 * changes the background is measured with the text of the rule it repaints. A class that only
 * recolours another rule's element, such as the card menu's `.danger`, is measured on the surface
 * but not on that rule's hover tint: a stylesheet does not say which elements wear both.
 */
function textPairs(scope: readonly Rule[]): TextPair[] {
  const bands = scope.filter(
    (r) =>
      painted(background(r)) &&
      !r.decls.has('color') &&
      !STATE.test(r.selector) &&
      !r.selector.includes('::')
  )
  const pairs: TextPair[] = []
  for (const rule of scope) {
    const ink = rule.decls.get('color')
    const own = background(rule)
    if (ink === undefined) {
      if (!painted(own) || !STATE.test(rule.selector)) continue
      const base = rule.selector.split(STATE).join('')
      const text = scope.find((r) => r.selector === base)?.decls.get('color')
      if (text !== undefined) pairs.push({ where: rule.selector, ink: text, ground: own })
    } else if (/^(?:inherit|currentColor)$/i.test(ink)) {
      continue
    } else if (painted(own)) {
      pairs.push({ where: rule.selector, ink, ground: own })
    } else {
      pairs.push({ where: rule.selector, ink })
      for (const band of bands) {
        pairs.push({ where: `${rule.selector} on ${band.selector}`, ink, ground: background(band) })
      }
    }
  }
  return pairs
}

/**
 * The custom properties a scope sets for itself, one set per rule that sets them, each over the
 * first: a toast's kinds each give its accent and ink.
 */
function kindsOf(
  scope: readonly Rule[]
): Array<readonly [kind: string, props: Map<string, string>]> {
  const own = (r: Rule) => [...r.decls].filter(([name]) => name.startsWith('--'))
  const setters = scope.filter((r) => own(r).length > 0)
  if (setters.length === 0) return [['', new Map()]]
  return setters.map((r) => [r.selector, new Map([...own(setters[0]), ...own(r)])] as const)
}

/** What `tc-floating` sets on the surfaces that take it. */
const TAKEN = [...find('styles/materials.css', '.tc-floating')!.decls].filter(([name]) =>
  name.startsWith('--')
)
const takes = (scope: readonly Rule[]) =>
  scope.some((r) => /\btc-floating\b/.test(r.decls.get('composes') ?? ''))
const tokensOn = (theme: Tokens, scope: readonly Rule[], local: Tokens): Tokens =>
  new Map([...theme, ...(takes(scope) ? TAKEN : []), ...local])

/**
 * The row under the pointer or the arrow keys. The cards' step is as light as a floating surface: on
 * 25 Dec 2026 a menu's marked row stood 1.02:1 off the next one in Dark, and nothing else marked it.
 */
describe('the row you are on, on a floating surface', () => {
  it.each(TEXT_ON_FLOATING)('%s: takes its step from the surface', (file, inside) => {
    const scope = all.filter((r) => r.file === file && inside.test(r.selector))
    const steps = scope.some((r) => /--(?:surface|table)-hover/.test(background(r) ?? ''))
    // Give the surface `composes: tc-floating from global;`.
    const own = scope.some((r) => r.decls.has('--surface-hover'))
    expect(!steps || takes(scope) || own).toBe(true)
  })

  it.each(THEMED)('$id: shows on it', ({ tokens }) => {
    const on = setBy('.tc-floating', '--surface-hover', tokens)
    expect(ratio(on, colour(tokens, '--surface-floating'))).toBeGreaterThanOrEqual(1.12)
  })

  it.each(THEMED)('$id: a ticked row in a filter list has a line round it', ({ tokens }) => {
    const rules = all.filter(
      (r) => r.file.includes('MultiSelectDropdown') && r.selector.includes('.optionSelected')
    )
    const on = rules.filter((r) => /:hover|\.optionHighlighted/.test(r.selector))
    const lines = on.map(
      (r) => /inset .*var\((--[\w-]+)\)/.exec(r.decls.get('box-shadow') ?? '')?.[1]
    )
    expect(lines.length).toBeGreaterThan(0)
    for (const line of lines) {
      const ground = setBy('.tc-floating', '--surface-hover', tokens)
      expect(ratio(colour(tokens, line!), ground)).toBeGreaterThanOrEqual(2)
    }
  })
})

describe('text on a floating surface reads 4.5:1 on it, in every theme', () => {
  it('scopes the text of every floating surface, and each scope finds text', () => {
    const files = [...new Set(FLOATING.map(([file]) => file))].sort()
    expect(TEXT_ON_FLOATING.map(([file]) => file).sort()).toEqual(files)
    for (const [file, inside] of TEXT_ON_FLOATING) {
      const scope = all.filter((r) => r.file === file && inside.test(r.selector))
      expect(
        scope.some((r) => r.decls.has('color')),
        `${file}: its scope paints no text`
      ).toBe(true)
    }
  })

  it.each(THEMED)('$id: every text colour on a floating surface', ({ tokens: theme }) => {
    const grounds = GROUNDS.map((g) => paint(`var(${g})`, theme)).filter(
      (c): c is Rgba => c !== undefined
    )
    const weak: string[] = []
    const measure = (where: string, pair: TextPair, props: Tokens): void => {
      const surface = paint('var(--surface-floating)', props)!
      const ink = paint(pair.ink, props)
      const ground = pair.ground === undefined ? undefined : paint(pair.ground, props)
      if (ink === undefined || (pair.ground !== undefined && ground === undefined)) {
        weak.push(`${where}: cannot read ${pair.ink} on ${pair.ground}`)
        return
      }
      // The rail's labels are the floating surface itself, see-through over the page.
      const under = pair.ground?.includes('--surface-floating') ? grounds : [surface]
      const worst = Math.min(...under.map((u) => ratio(ink, ground ? over(ground, u) : u)))
      if (worst < MIN_TEXT) weak.push(`${where}: ${pair.ink} at ${worst.toFixed(2)}:1`)
    }
    for (const [file, inside] of TEXT_ON_FLOATING) {
      const scope = all.filter((r) => r.file === file && inside.test(r.selector))
      for (const [kind, local] of kindsOf(scope)) {
        const props = tokensOn(theme, scope, local)
        for (const pair of textPairs(scope)) {
          measure(`${file} ${pair.where}${kind ? ` (${kind})` : ''}`, pair, props)
        }
      }
    }
    expect(weak).toEqual([])
  })

  it.each(THEMED)('$id: every focus ring on one reads 3:1 on it', ({ tokens: theme }) => {
    const weak: string[] = []
    let rings = 0
    for (const [file, inside] of TEXT_ON_FLOATING) {
      const scope = all.filter((r) => r.file === file && inside.test(r.selector))
      for (const [kind, local] of kindsOf(scope)) {
        const props = tokensOn(theme, scope, local)
        const surface = paint('var(--surface-floating)', props)!
        for (const rule of scope) {
          const colour = ringColour(rule)
          if (colour === undefined) continue
          rings += 1
          const ink = paint(colour, props)
          const where = `${file} ${rule.selector}${kind ? ` (${kind})` : ''}`
          if (ink === undefined) weak.push(`${where}: cannot read ${colour}`)
          else if (ratio(ink, surface) < MIN_RING) {
            weak.push(`${where}: ${colour} at ${ratio(ink, surface).toFixed(2)}:1`)
          }
        }
      }
    }
    expect(rings, 'no focus ring found to measure').toBeGreaterThan(0)
    expect(weak).toEqual([])
  })
})

/** The colour a rule draws its focus ring in, or undefined when it draws none. */
function ringColour(rule: Rule): string | undefined {
  const outline = rule.decls.get('outline-color') ?? rule.decls.get('outline')
  if (outline === undefined) return undefined
  return /var\(--[\w-]+\)|#[\da-f]{3,8}\b|(?:rgb|hsl)a?\([^)]*\)/i.exec(outline)?.[0]
}

describe("the Orbit rail's floating surfaces meet the same numbers, painted from the rail's pair", () => {
  it.each(RAIL_FLOATING)(
    "%s %s, %s, paints the rail's raised surface and draws its edge",
    (file, selector) => {
      const rule = find(file, selector)
      expect(rule, `${file} has no ${selector}`).toBeDefined()
      expect(background(rule!)).toMatch(/var\(--sidebar-raise\)/)
      const border = rule!.decls.get('border')
      expect(isVisible(border)).toBe(true)
      expect(border).toMatch(/var\(--sidebar-edge\)/)
    }
  )

  it.each(THEMED)("$id: the rail's edge meets UI-28's numbers", ({ scheme, tokens: props }) => {
    const raise = paint('var(--sidebar-raise)', props)
    const edge = paint('var(--sidebar-edge)', props)
    expect(raise?.[3]).toBe(1)
    expect(edge).toBeDefined()
    const drawn = over(edge!, raise!)
    const weak = GROUNDS.map((ground) => [ground, paint(`var(${ground})`, props)] as const)
      .filter((pair): pair is readonly [string, Rgba] => pair[1] !== undefined)
      .map(([ground, under]) => [ground, Math.round(ratio(drawn, under) * 100) / 100] as const)
      .filter(([, value]) => value < MIN_EDGE[scheme])
    expect(weak).toEqual([])
  })

  it.each(THEMED)('$id: text and focus rings on them read on the raise', ({ tokens: props }) => {
    const raise = paint('var(--sidebar-raise)', props)!
    const scope = all.filter((r) =>
      TEXT_ON_RAIL_FLOATING.some(([file, inside]) => r.file === file && inside.test(r.selector))
    )
    const weak: string[] = []
    let inks = 0
    let rings = 0
    for (const rule of scope) {
      const ink = rule.decls.get('color')
      if (ink !== undefined && !/^(?:inherit|currentColor)$/i.test(ink)) {
        inks += 1
        const colour = paint(ink, props)
        if (colour === undefined) weak.push(`${rule.selector}: cannot read ${ink}`)
        else if (ratio(colour, raise) < MIN_TEXT) {
          weak.push(`${rule.selector}: ${ink} at ${ratio(colour, raise).toFixed(2)}:1`)
        }
      }
      const ring = ringColour(rule)
      if (ring !== undefined) {
        rings += 1
        const colour = paint(ring, props)
        if (colour === undefined) weak.push(`${rule.selector}: cannot read ${ring}`)
        else if (ratio(colour, raise) < MIN_RING) {
          weak.push(`${rule.selector}: ring ${ring} at ${ratio(colour, raise).toFixed(2)}:1`)
        }
      }
    }
    expect(inks, 'no text found on the rail surfaces').toBeGreaterThan(0)
    expect(rings, 'no focus ring found on the rail surfaces').toBeGreaterThan(0)
    expect(weak).toEqual([])
  })
})
