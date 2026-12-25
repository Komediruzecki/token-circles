/**
 * Words in a brand colour must read 4.5:1 in every theme.
 *
 * The 3 Nov design review (D1) measured the light theme's brand colours used as text: the azure
 * #3b6fe0 on the button tint at 3.8:1, the money green #14985a at 3.5:1 on the page and the red
 * #d64550 at 4.1:1, the warm accent at 2.6:1 on its own tag, the indigo of a subscription's letter
 * at 3.7:1, and the sidebar's group labels at 4.3:1 in both themes. A colour that has to hold 3:1
 * as a fill or a mark is not dark enough for 12px words.
 *
 * So each hue has a text token beside it, the way `--success-text` sits beside `--success`
 * (successTextContrast.test.ts): `--primary-text`, `--income-text`, `--expense-text`,
 * `--warning-text`, `--avatar-letter`, and the retuned `--text-positive` and `--text-negative`.
 * Fills, chart colours and icons keep the brand colour.
 *
 * Three kinds of check:
 * - each text token measured on the grounds and tints the review found it on, in every theme;
 * - the named rules read the token, not the brand colour;
 * - no stylesheet sets `color:` from a brand colour except the icon rules listed in ICONS, and a
 *   listed rule that no longer exists fails, so the list cannot go stale.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is a named stylesheet or
   walked from src/; nothing comes from outside this file. */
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
  ruleIn,
  SRC,
  THEME_DIR,
  THEMED,
} from './themeCss'
import type { Tokens } from './themeCss'

/** A colour at `alpha` over an opaque ground, as a tint or a translucent label paints. */
const tint = (tokens: Tokens, hue: string, alpha: number, ground: string) => {
  const [r, g, b, a] = colour(tokens, hue)
  return over([r, g, b, a * alpha], colour(tokens, ground))
}

const PAGE_GROUNDS = ['--card-bg', '--surface', '--bg', '--bg-secondary']

/**
 * Each text token and the tints it sits on, beyond the page grounds. A tint is the brand colour at
 * the alpha the stylesheet paints it, over --surface (the review measured it there).
 */
const TINTS: Record<string, [string, string, number][]> = {
  // A tinted primary button at rest (--primary-bg is the azure at 0.1-0.12) and the Import
  // "Account" pill (12%).
  '--primary-text': [['primary button', '--primary', 0.12]],
  // The Income chip and the import's Income pill: the green at 12%.
  '--income-text': [['Income pill', '#22c55e', 0.12]],
  '--text-positive': [['Income pill', '#22c55e', 0.12]],
  '--success-text': [['Income pill', '#22c55e', 0.12]],
  // The Expense chip and the import's Expense pill: the red at 12%.
  '--expense-text': [['Expense pill', '#ef4444', 0.12]],
  '--text-negative': [['Expense pill', '#ef4444', 0.12]],
  '--danger-text': [['Expense pill', '#ef4444', 0.12]],
  // "PDF reports moved to Exports": the warm accent at 14%.
  '--warning-text': [['moved tag', '--accent-warm', 0.14]],
  // A subscription with no brand: the indigo at 14%.
  '--avatar-letter': [['avatar', '#6366f1', 0.14]],
}

describe.each(THEMED)('brand text tokens in $id', ({ tokens }) => {
  it.each(Object.keys(TINTS))('%s reaches 4.5:1 on every page ground and its tints', (token) => {
    for (const ground of PAGE_GROUNDS)
      expect(contrast(tokens, token, ground), ground).toBeGreaterThanOrEqual(4.5)
    for (const [name, hue, alpha] of TINTS[token])
      expect(
        ratio(colour(tokens, token), tint(tokens, hue, alpha, '--surface')),
        name
      ).toBeGreaterThanOrEqual(4.5)
  })

  // The sidebar is dark in every theme; its group labels are --sidebar-text at an opacity.
  it("the sidebar's group labels reach 4.5:1", () => {
    const rule = ruleIn('components/Layout.module.css', '.sidebarGroupHeader')
    const opacity = Number(/opacity:\s*([\d.]+)/.exec(rule)?.[1] ?? 1)
    const label = tint(tokens, '--sidebar-text', opacity, '--sidebar-bg')
    expect(ratio(label, colour(tokens, '--sidebar-bg'))).toBeGreaterThanOrEqual(4.5)
  })
})

describe('the rules the review named read the text token', () => {
  const cases: [string, string, RegExp][] = [
    ['features/Import.module.css', '.tab.active', /(?<![-\w])color:\s*var\(--primary-text\)/],
    [
      'features/Import.module.css',
      '.pill.accountActive',
      /(?<![-\w])color:\s*var\(--primary-text\)/,
    ],
    [
      'features/Import.module.css',
      '.pill.incomeActive',
      /(?<![-\w])color:\s*var\(--success-text\)/,
    ],
    [
      'features/Import.module.css',
      '.pill.expenseActive',
      /(?<![-\w])color:\s*var\(--danger-text\)/,
    ],
    ['features/Import.module.css', '.mappingLabel .required', /color:\s*var\(--danger-text\)/],
    ['features/SettingsPage.module.css', '.move-tag', /(?<![-\w])color:\s*var\(--warning-text\)/],
    ['components/SubscriptionScan.module.css', '.badge > b', /color:\s*var\(--avatar-letter\)/],
    ['components/Profile.module.css', '.primaryTag', /color:\s*var\(--primary-text\)/],
  ]
  for (const [file, selector, want] of cases) {
    it(`${file} ${selector}`, () => {
      expect(ruleIn(file, selector)).toMatch(want)
    })
  }

  it("the sign-in footer's version is not faded", () => {
    const rule = ruleIn('components/LoginScreen.module.css', '.version')
    expect(rule).not.toMatch(/opacity/)
    expect(rule).toMatch(/color:\s*var\(--text-secondary\)/)
  })
})

/** The app's own stylesheets: the themes set the tokens, so they are left out. */
const appSheets = () => cssFiles().filter((file) => !file.startsWith(THEME_DIR))

/** `file:selector` for every rule whose `color:` is a brand colour rather than its text token. */
function brandColourText(): string[] {
  const found: string[] = []
  for (const file of appSheets()) {
    const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (
        /(?<![-\w])color:\s*var\(--(primary|income|expense|success|warning|danger|info)\s*[,)]/.test(
          m[2]
        )
      )
        found.push(`${relative(SRC, file)}:${m[1].trim().replace(/\s+/g, ' ')}`)
    }
  }
  return found
}

/** Rules that colour an icon, a glyph or a mark, which needs 3:1 and keeps the brand colour. */
const ICONS = [
  'components/AutoCategorizeModal.module.css:.spinnerIcon',
  'components/CommandBar.module.css:.caret',
  "components/InfoTip.module.css:.trigger:hover, .trigger:focus-visible, .trigger[aria-expanded='true']",
  'components/InstallAppButton.module.css:.icon',
  'components/InstallAppButton.module.css:.inline-icon',
  'components/UpdatingOverlay.module.css:.icon',
  'components/Layout.module.css:.sidebarNavActive svg',
  'components/VerifyEmailBanner.module.css:.icon',
  'components/onboarding/Onboarding.module.css:.pickGlyph',
  'features/SettingsPage.module.css:.halo',
  'features/import/ConnectedSources.module.css:.glyph',
  "components/guidance/CircleDetails.module.css:.check[data-state='met'] .mark",
  'features/import/ImportNotices.module.css:.afterIcon',
  'features/loans/Loans.module.css:.card:hover .card-handle',
  'features/people/PeoplePage.module.css:.row:hover .rowHandle',
]

describe('words take the text token', () => {
  const found = brandColourText()

  it('no stylesheet sets color from a brand colour except an icon rule', () => {
    expect(found.filter((f) => !ICONS.includes(f))).toEqual([])
  })

  it('every listed icon rule still exists', () => {
    expect(ICONS.filter((i) => !found.includes(i))).toEqual([])
  })
})

/** Every `.tsx` under src/, tests aside. */
function walkTsx(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      if (entry !== '__tests__') walkTsx(full, found)
    } else if (entry.endsWith('.tsx')) found.push(full)
  }
  return found
}

/**
 * `file: line` for every `color:` in a component's source that names a brand colour: an inline
 * style object (`color: 'var(--primary)'`) or a style string (`style="color: var(--primary)"`).
 * The stylesheet scan above cannot see these.
 */
function inlineBrandColourText(): string[] {
  const found: string[] = []
  const brand =
    /(?<![-\w])color['"]?\s*:\s*['"]?var\(--(primary|income|expense|success|warning|danger|info)\s*[,)]/
  for (const file of walkTsx(SRC)) {
    for (const line of readFileSync(file, 'utf8').split('\n'))
      if (brand.test(line)) found.push(`${relative(SRC, file)}: ${line.trim()}`)
  }
  return found
}

/** Brand colours in a component's source that are not words, each with why. */
const INLINE_EXCEPTIONS: [string, string][] = [
  [
    "components/BillingPlans.tsx: style={{ color: 'var(--primary, #4f46e5)', 'flex-shrink': 0 }}",
    "the plan list's check mark, an svg drawn in currentColor",
  ],
]

describe("a component's inline words take the text token", () => {
  const found = inlineBrandColourText()
  const allowed = INLINE_EXCEPTIONS.map(([line]) => line)

  it('no inline style sets color from a brand colour except a listed mark', () => {
    expect(found.filter((f) => !allowed.includes(f))).toEqual([])
  })

  it('every listed exception still exists', () => {
    expect(allowed.filter((a) => !found.includes(a))).toEqual([])
  })
})

/**
 * A solid fill that carries words: "On Track", "Fully Allocated", an account's "savings", the
 * import's "dup" and "err", the transaction form's Expense and Income. White on the light theme's
 * green was 3.7:1. Each hue has a fill token for words and `--on-fill` for the words on it.
 */
const FILLS = ['--success-fill', '--danger-fill', '--warning-fill', '--info-fill']

describe('fills that carry words', () => {
  it.each(THEMED)('--on-fill reaches 4.5:1 on each of them in $id', ({ tokens }) => {
    for (const fill of FILLS)
      expect(contrast(tokens, '--on-fill', fill), fill).toBeGreaterThanOrEqual(4.5)
  })

  /** `file:selector` for each rule with a solid fill and words on it, and what it sets. */
  function solidFillsWithWords(): { at: string; bg: string; color: string }[] {
    const out: { at: string; bg: string; color: string }[] = []
    for (const file of appSheets()) {
      const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
      for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const bg = /(?<![-\w])background(?:-color)?:\s*([^;]+)/.exec(m[2])?.[1].trim()
        const color = /(?<![-\w])color:\s*([^;]+)/.exec(m[2])?.[1].trim()
        if (!bg || !color) continue
        const solid =
          /^var\(--(success|income|expense|danger|warning|info)(-fill)?\s*[,)]/.test(bg) &&
          !bg.includes('color-mix')
        if (solid)
          out.push({ at: `${relative(SRC, file)}:${m[1].trim().replace(/\s+/g, ' ')}`, bg, color })
      }
    }
    return out
  }

  it('a solid semantic fill with words is a fill token under --on-fill', () => {
    const wrong = solidFillsWithWords()
      .filter(({ bg, color }) => !/^var\(--[a-z]+-fill\)$/.test(bg) || color !== 'var(--on-fill)')
      .map(({ at, bg, color }) => `${at} (${bg} / ${color})`)
    expect(wrong).toEqual([])
  })

  it('finds the badges the review measured', () => {
    const at = solidFillsWithWords().map((f) => f.at)
    for (const rule of [
      'components/Badge.module.css:.badge-ok',
      'components/Badge.module.css:.badgeSuccess',
      'features/Import.module.css:.dupBadge',
    ])
      expect(at).toContain(rule)
  })
})

/** Every rule that paints a background and sets the words on it, as `file:selector`. */
function fillsUnderWords(): { at: string; bg: string; color: string }[] {
  const out: { at: string; bg: string; color: string }[] = []
  for (const file of appSheets()) {
    const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const bg = /(?<![-\w])background(?:-color)?:\s*([^;]+)/.exec(m[2])?.[1]
      const color = /(?<![-\w])color:\s*([^;]+)/.exec(m[2])?.[1]
      if (bg && color)
        out.push({ at: `${relative(SRC, file)}:${m[1].trim().replace(/\s+/g, ' ')}`, bg, color })
    }
  }
  return out
}

describe('words on any fill a rule paints', () => {
  const painted = fillsUnderWords()

  // Whatever colour the fill names: a semantic token, a surface, a legacy hex. White on the
  // tag filter's indigo #6366f1 was 4.47:1.
  it('read 4.5:1 in every theme, where both colours resolve', () => {
    const low: string[] = []
    let measured = 0
    for (const { at, bg, color } of painted) {
      for (const { id, tokens } of THEMED) {
        // A tint, a gradient or an inherited ink is not one opaque colour here: not measured.
        const [ground, ink] = [paint(bg, tokens), paint(color, tokens)]
        if (ground?.[3] !== 1 || ink?.[3] !== 1) continue
        measured += 1
        const found = ratio(ink, ground)
        if (found < 4.5) low.push(`${at} in ${id}: ${color} on ${bg}, ${found.toFixed(2)}:1`)
      }
    }
    expect(low).toEqual([])
    // A resolver that resolved nothing would pass; it measures hundreds of pairs.
    expect(measured).toBeGreaterThan(200)
  })
})

describe.each(THEMED)('muted words at full strength in $id', ({ tokens }) => {
  it.each(PAGE_GROUNDS)('--text-secondary reaches 4.5:1 on %s', (ground) => {
    expect(contrast(tokens, '--text-secondary', ground)).toBeGreaterThanOrEqual(4.5)
  })
})

describe("a toast's title and action", () => {
  const TOAST = 'components/Toast.module.css'
  const kinds: [string, string][] = [
    ['.toast.info', '--primary-text'],
    ['.toast.success', '--text'],
    ['.toast.warning', '--warning-text'],
    ['.toast.error', '--danger-text'],
  ]

  for (const [kind, token] of kinds) {
    it(`${kind} sets its words in ${token}`, () => {
      expect(ruleIn(TOAST, kind)).toContain(`--toast-ink: var(${token});`)
    })
  }

  for (const selector of ['.title', '.actionBtn']) {
    it(`${selector} reads --toast-ink`, () => {
      expect(ruleIn(TOAST, selector)).toMatch(/(?<![-\w])color:\s*var\(--toast-ink\)/)
    })
  }
})
