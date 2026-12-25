/**
 * One set of movements for the whole app (DESIGN.md, section 8): every curve has a name, declared once
 * in styles/themes/shared.css and once more in core/motion.ts for what code animates. A curve written
 * by hand is how fifteen that nearly match came to be.
 */
/* eslint-disable security/detect-non-literal-fs-filename, security/detect-non-literal-regexp,
   security/detect-unsafe-regex -- every path is walked from src/, and every pattern reads our own
   stylesheets, in a test. */
import { readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EASE, MOVE, SPRINGS } from '../core/motion'
import { cssFiles, sourceFiles, SRC } from './themeCss'

const HOME = join(SRC, 'styles/themes/shared.css')
const read = (file: string) => readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const flat = (value: string) =>
  value.replace(/\s+/g, ' ').replace(/\( /g, '(').replace(/ \)/g, ')').trim()
/** The value of a token in shared.css. */
const token = (name: string) =>
  flat(new RegExp(`${name}:([^;]+);`).exec(read(HOME))?.[1] ?? `no ${name}`)
/** What a token falls back to where it is missing is never used: they all stand on :root. */
const withoutFallbacks = (css: string) =>
  css.replace(/var\((--[\w-]+),(?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g, 'var($1)')
const CURVE = /cubic-bezier\([^)]*\)|\blinear\(/g

describe('one set of movements', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('writes a curve in one stylesheet only', () => {
    const own = cssFiles()
      .filter((file) => file !== HOME)
      .flatMap((file) =>
        (withoutFallbacks(read(file)).match(CURVE) ?? []).map(
          (curve) => `${relative(SRC, file)}: ${curve}`
        )
      )
    expect(own).toEqual([])
  })

  it('writes a curve in one place in code only', () => {
    const own = sourceFiles(/\.tsx?$/)
      .filter((file) => !file.endsWith('core/motion.ts'))
      .flatMap((file) =>
        (withoutFallbacks(read(file).replace(/^\s*\/\/.*$/gm, '')).match(CURVE) ?? []).map(
          (curve) => `${relative(SRC, file)}: ${curve}`
        )
      )
    expect(own).toEqual([])
  })

  it('moves the same in code as in the stylesheets', () => {
    expect(EASE.standard).toBe(token('--ease-standard'))
    expect(EASE.exit).toBe(token('--ease-exit'))
    expect(EASE.travel).toBe(token('--ease-travel'))
    expect(`${MOVE.slide.duration}ms ${MOVE.slide.easing}`).toBe(token('--move-slide'))
    expect(`${MOVE.open.duration}ms ${SPRINGS.open}`).toBe(token('--move-open'))
    expect(`${MOVE.turn.duration}ms ${SPRINGS.turn}`).toBe(token('--move-turn'))
  })

  it('gives a browser without linear() the standard curve, on which it does not throw', () => {
    vi.stubGlobal('CSS', { supports: () => false })
    expect(MOVE.open.easing).toBe(EASE.standard)
    expect(MOVE.turn.easing).toBe(EASE.standard)
    vi.stubGlobal('CSS', { supports: () => true })
    expect(MOVE.open.easing).toBe(SPRINGS.open)
    expect(MOVE.turn.easing).toBe(SPRINGS.turn)
  })
})

/** What the app draws itself, in place of an icon from the set. */
const DRAWN = [
  'components/GuidedOrbit.module.css',
  'components/OrbitAdd/OrbitAdd.module.css',
  'components/SwitchFace.module.css',
  'features/accountsRedesign/AccountsRedesign.module.css',
  'features/billsRedesign/RecurringOrbit.module.css',
]

describe('one set of lines', () => {
  it('has a name for each of its three widths', () => {
    expect(['--line-orbit', '--line-circle', '--line-mark'].map(token)).toEqual([
      '1.25px',
      '1.5px',
      '1.75px',
    ])
  })

  // 1 px is a hairline between two parts and 2 px a focus ring. What is between them is a drawing.
  it.each(DRAWN)('%s takes them by name', (file) => {
    const written = read(join(SRC, file)).match(/(?:border[\w-]*|stroke-width):[^;]*\b1\.\d+[^;]*/g)
    expect(written ?? []).toEqual([])
  })
})

/** What is pressed and has an edge, and is no button with words on it: a field, a row, a tile. */
const FIELDS_ROWS_AND_TILES = [
  // Fields: a select, or what opens like one.
  'components/DangerZone.module.css .profile-select',
  'components/MultiSelectDropdown.module.css .trigger',
  'components/PeriodBar.module.css .label',
  'features/Import.module.css .mappingSelect',
  'features/Import.module.css .pageSize',
  'features/WaitingRows.module.css .figure',
  'features/counterpartiesRedesign/CounterpartiesRedesign.module.css .periodSelect',
  'features/counterpartiesRedesign/CounterpartiesRedesign.module.css .sortSelect',
  'features/redesignShell/RedesignShell.module.css .ctrlSelect',
  // Rows as wide as the list they stand in.
  'features/billsRedesign/BillsRedesign.module.css .payCharge',
  'features/calculatorsRedesign/CalculatorsRedesign.module.css .advDisclosureBtn',
  'features/categoryReview/CategoryReview.module.css .wordOption',
  'features/loans/LoanPayment.module.css .choice',
  'features/loans/LoanReview.module.css .pick',
  'features/whereItWent/WhereItWent.module.css .splitToggle',
  // Tiles and cells.
  'components/PeriodOrbit.module.css .calNavBtn',
  'components/charts/charts.module.css .heatCell',
  'components/deck/Deck.module.css .gridItem',
  'features/SettingsPage.module.css .rail-btn',
]

describe('one corner', () => {
  it('gives every button with an edge and words the same one', () => {
    const own = cssFiles()
      .filter((file) => file.endsWith('.module.css'))
      .flatMap((file) =>
        [...read(file).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
          .filter(
            ([, , rule]) =>
              /cursor:\s*pointer/.test(rule!) &&
              /\bborder:\s*[\d.]+px solid/.test(rule!) &&
              /font(-size|-weight)?:/.test(rule!)
          )
          .flatMap(([, selector, rule]) => {
            const corner = /border-radius:\s*([^;]+);/.exec(rule!)?.[1]
            return corner && /^[\d.]+px$/.test(corner) && corner !== '999px'
              ? [`${relative(SRC, file)} ${flat(selector!)}`]
              : []
          })
      )
    expect(own.filter((name) => !FIELDS_ROWS_AND_TILES.includes(name))).toEqual([])
    expect(FIELDS_ROWS_AND_TILES.filter((name) => !own.includes(name))).toEqual([])
  })
})

/** A thick edge on one side that means something: a tick, a colour on a chart's row, an arrow's side. */
const ONE_SIDED = [
  "styles/controls.css :root input[type='checkbox']:not([role='switch']):is(:checked, :indeterminate)::before",
  'features/retirementRedesign/RetirementRedesign.module.css .lifestyleRowSwatch',
]

// A box with a coloured stripe down its left side was a fourth kind of card, and in three colours.
describe('no stripe down the side of a box', () => {
  it('draws no coloured edge thicker than a hairline on one side only', () => {
    const own = cssFiles().flatMap((file) =>
      [...read(file).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
        .filter(
          ([, , rule]) =>
            /border-(?:left|inline-start):\s*[2-9]px solid (?!transparent)/.test(rule!) ||
            /box-shadow:[^;]*inset [2-9]px 0 0 (?:0 )?var\(/.test(rule!)
        )
        .map(([, selector]) => `${relative(SRC, file)} ${flat(selector!)}`)
    )
    expect(own.filter((name) => !ONE_SIDED.includes(name))).toEqual([])
    expect(ONE_SIDED.filter((name) => !own.includes(name))).toEqual([])
  })
})

/** Every stylesheet that draws a dialog, with its rules. */
const dialogs = cssFiles()
  .filter((file) => file.endsWith('.module.css') && read(file).includes('composes: tc-dialog'))
  .map((file) => ({
    file: relative(SRC, file),
    rules: [...read(file).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, rule]) => ({
      selector: flat(selector!),
      rule: rule!,
    })),
  }))

// Add category came up from the foot of a phone with 16 px corners and a cross in a filled disc, and
// Add transaction, one press beside it, with 22 px and a bare cross: two apps.
describe('one dialog', () => {
  it('has one corner, wherever it stands', () => {
    expect(dialogs.length).toBeGreaterThan(25)
    const own = dialogs.flatMap(({ file, rules }) => {
      const drawn = rules
        .filter(({ rule }) => rule.includes('composes: tc-dialog'))
        .map(({ selector }) => selector)
      return rules
        .filter(({ selector }) =>
          drawn.some((name) => new RegExp(`(?:^|[ ,])\\${name}(?:,|$)`).test(selector))
        )
        .flatMap(({ selector, rule }) => {
          const corner = /border-radius:\s*([^;]+);/.exec(rule)?.[1]
          // 0 where it fills the screen.
          return corner && !/^(?:(?:var\(--radius-dialog\)|0) ?)+$/.test(corner)
            ? [`${file} ${selector}: ${corner}`]
            : []
        })
    })
    expect(own).toEqual([])
  })

  // Six sizes from 15 to 20 px in three weights, and one in tracked capitals.
  // A title of its own: a card on a page, a section of Settings, and the welcome, which fills its dialog.
  const elsewhere = ['CategoryReview', 'HouseholdManager', 'Onboarding'].map(
    (name) => `${name}.module.css .title`
  )
  it('calls itself in one type', () => {
    const own = dialogs.flatMap(({ file, rules }) =>
      rules
        .filter(({ selector }) =>
          /^\.(?:housing-page \.)?(?:modal-?title|dialogTitle|panelTitle|picker-title|title|heading|(?:header|titleBlock|sheetHead) h2)$/i.test(
            selector
          )
        )
        .filter(({ rule }) => !rule.includes('font: var(--dialog-title);'))
        .map(({ selector }) => `${file} ${selector}`)
        .filter((title) => !elsewhere.some((one) => title.endsWith(`/${one}`)))
    )
    expect(own).toEqual([])
    const taken = dialogs.filter(({ rules }) =>
      rules.some(({ rule }) => rule.includes('font: var(--dialog-title);'))
    )
    expect(taken.length).toBeGreaterThan(18)
  })

  it('has one cross to shut it', () => {
    const own = dialogs.flatMap(({ file, rules }) =>
      rules
        .filter(
          ({ selector, rule }) =>
            /^\.[\w-]*(?:close|shut)[\w-]*$/i.test(selector) &&
            /cursor:\s*pointer/.test(rule) &&
            !rule.includes('composes: tc-close')
        )
        .map(({ selector }) => `${file} ${selector}`)
    )
    expect(own).toEqual([])
  })

  // Cancel stood beside Save in an outline, in a grey fill, and once filled like Save itself.
  it('has one filled button, and the other answer is a word', () => {
    const own = dialogs.flatMap(({ file, rules }) =>
      rules
        .filter(
          ({ selector, rule }) =>
            /^\.[\w-]*cancel[\w-]*$/i.test(selector) &&
            /padding/.test(rule) &&
            !rule.includes('composes: tc-word')
        )
        .map(({ selector }) => `${file} ${selector}`)
    )
    expect(own).toEqual([])
    const shell = dialogs.find(({ file }) => file.endsWith('RedesignShell.module.css'))!
    const word = shell.rules.find(
      ({ selector }) => selector === '.modalFooter .btnSecondary:has(~ .btnPrimary)'
    )
    expect(word?.rule).toMatch(/border-color:\s*transparent;\s*background:\s*none;/)
  })
})
