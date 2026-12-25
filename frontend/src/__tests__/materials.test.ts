/**
 * The materials (styles/materials.css, controls.css, lines.css) are written once, and a module takes
 * one with `composes: tc-card from global;`. The material and the module weigh the same and the
 * module loads later, so a background, an edge colour or a shadow left in the module would win, and
 * that card alone would keep its old look in every theme.
 */
/* eslint-disable security/detect-non-literal-regexp, security/detect-non-literal-fs-filename -- every
   pattern is made of class names from the stylesheets, and every path is under src/. */
import { readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cssFiles, rules, sheet, sourceFiles, SRC } from './themeCss'

const MATERIAL_SHEETS = ['styles/materials.css', 'styles/controls.css', 'styles/lines.css']

/** The materials of one class, which a module's own paint would outweigh, and what each paints. */
const LIGHT: Record<string, RegExp> = Object.fromEntries(
  ['tc-card', 'tc-dialog', 'tc-scrim', 'tc-seal'].map((name) => [
    name,
    /^(?:background(?:-color|-image)?|border(?:-(?:top|right|bottom|left))?(?:-color)?|box-shadow)$/,
  ])
)

/** Where a class that takes a material paints for itself, each with why. */
const OWN_PAINT: Record<string, string> = {
  'components/LoginScreen.module.css .card': "on a phone the form stands on the theme's own ground",
  'components/onboarding/Onboarding.module.css .panel':
    "on a phone the setup fills the screen, over the theme's own ground",
}

/** A sheet that meets the edge of the screen has no line there, and a clear one shows the material. */
const LEAVES_THE_EDGE = /^(?:0|none|1px solid transparent)$/

const modules = cssFiles().filter((file) => file.endsWith('.module.css'))

/** Every class of a module with the global classes it takes. */
const taken = modules.flatMap((file) =>
  rules(file).flatMap(({ selector, decls }) => {
    const found = /^([\w\s-]+?)\s+from\s+global$/.exec(decls.get('composes') ?? '')
    return found ? [{ file: relative(SRC, file), selector, names: found[1]!.split(/\s+/) }] : []
  })
)

describe('a material', () => {
  it('is taken by cards, dialogs and buttons all over the app', () => {
    const count = (name: string) => taken.filter(({ names }) => names.includes(name)).length
    expect(count('tc-card')).toBeGreaterThan(40)
    expect(count('tc-dialog')).toBeGreaterThan(25)
    expect(count('tc-primary')).toBeGreaterThan(30)
  })

  it('is one that exists', () => {
    const written = MATERIAL_SHEETS.map(sheet).join('\n')
    const unknown = taken.flatMap(({ file, selector, names }) =>
      names
        .filter((name) => !new RegExp(`\\.${name}(?![\\w-])`).test(written))
        .map((name) => `${file} ${selector}: ${name}`)
    )
    expect(unknown).toEqual([])
  })

  it('is not painted over by the module that takes it', () => {
    const own = taken.flatMap(({ file, selector, names }) => {
      const paints = names.flatMap((name) => LIGHT[name] ?? [])
      const same = new RegExp(`^${selector.replace('.', '\\.')}(?::[\\w-]+(?:\\([^)]*\\))?)*$`)
      return rules(file)
        .filter((rule) => same.test(rule.selector) && !(`${file} ${rule.selector}` in OWN_PAINT))
        .flatMap((rule) =>
          [...rule.decls]
            .filter(
              ([name, value]) =>
                paints.some((paint) => paint.test(name)) && !LEAVES_THE_EDGE.test(value)
            )
            .map(([name, value]) => `${file} ${rule.selector}: ${name}: ${value}`)
        )
    })
    // Take the paint out of the module, or, if this one place has a reason, name it in OWN_PAINT.
    expect(own).toEqual([])
  })

  it("paints a card in the theme's shades, and gives its parts a well", () => {
    const card = rules('styles/materials.css').find(({ selector }) => selector === '.tc-card')!
    expect(card.decls.get('background')).toContain('var(--card-shades)')
    expect(card.decls.get('--bg')).toBe('var(--bg-secondary)')
  })

  it('names only exceptions that are still there', () => {
    for (const place of Object.keys(OWN_PAINT)) {
      const [file, selector] = place.split(' ')
      expect(
        rules(file!).some((rule) => rule.selector === selector && rule.decls.has('background')),
        place
      ).toBe(true)
    }
  })
})

/** A dialog lies in its backdrop: where that faded in, the dialog was see-through with it. */
describe('the backdrop of a dialog', () => {
  it('is there at once', () => {
    const withDialog = new Set(
      taken.filter(({ names }) => names.includes('tc-dialog')).map(({ file }) => file)
    )
    const backdrops = taken.filter(
      ({ file, names }) => names.includes('tc-scrim') && withDialog.has(file)
    )
    expect(backdrops.length).toBeGreaterThan(15)
    const fading = backdrops.filter(({ file, selector }) => {
      const own = rules(file).filter((rule) => rule.selector === selector)
      const open = rules(file).filter((rule) => rule.selector.startsWith(`${selector}.`))
      const hidden = own.some(({ decls }) => decls.get('opacity') === '0')
      return (
        own.some(({ decls }) => (decls.get('animation') ?? 'none') !== 'none') ||
        (hidden && !open.some(({ decls }) => decls.get('transition') === 'none'))
      )
    })
    expect(fading.map(({ file, selector }) => `${file} ${selector}`)).toEqual([])
  })
})

/** Looked at on a tablet, a button with a copper rim round a green fill was two buttons in one. */
describe('a control', () => {
  const NAMES = ['tc-primary', 'tc-chosen', 'tc-choice', 'tc-danger', 'tc-danger-solid']
  const painted = rules('styles/materials.css').filter(({ selector }) =>
    NAMES.some((name) => new RegExp(`\\.${name}(?![\\w-])`).test(selector))
  )

  it('is one flat fill: no gradient, no shine and no glow', () => {
    expect(painted.length).toBeGreaterThan(8)
    for (const { selector, decls } of painted) {
      expect(decls.get('background') ?? '', selector).not.toMatch(/gradient|url\(/)
      expect(decls.has('text-shadow') || decls.has('filter'), selector).toBe(false)
      expect(decls.get('box-shadow') ?? 'inset', selector).toMatch(/^inset/)
    }
  })

  it('is one shape, whichever page or dialog it is on', () => {
    const shape = 'var(--radius-button)'
    const all = ':is(.tc-primary, .tc-danger, .tc-danger-solid, #tc-none)'
    const drawn = painted.find(({ selector }) => selector === all)
    expect(drawn?.decls.get('border-radius')).toBe(shape)
    const own = taken
      .filter(({ names }) =>
        names.some((name) => /^tc-(?:primary|danger|danger-solid)$/.test(name))
      )
      .flatMap(({ file, selector }) =>
        rules(file)
          .filter((rule) => rule.selector === selector)
          .map(({ decls }) => decls.get('border-radius'))
          .filter((radius) => radius !== undefined && radius !== shape)
          .map((radius) => `${file} ${selector}: ${radius}`)
      )
    expect(own).toEqual([])
  })

  it('has no rim in a second colour', () => {
    const rims = painted.flatMap(({ selector, decls }) =>
      [decls.get('border'), decls.get('border-color')]
        .filter((rim) => rim !== undefined && !/transparent$|^Highlight$/.test(rim))
        .map((rim) => `${selector}: ${rim}`)
    )
    // An outline is the whole of a quiet delete button, in the colour of its words.
    expect(rims).toEqual([
      ':is(.tc-danger, #tc-none): 1px solid color-mix(in oklab, var(--danger-outline) 55%, var(--border))',
    ])
  })
})

/** A badge someone has earned looked locked as a flat grey disc. Its face stays flat, and its edge is lit. */
describe("a badge's seal", () => {
  it("is one flat face, with the theme's light on its edge and nowhere else", () => {
    const seal = rules('styles/materials.css').find(
      ({ selector }) => selector === '.tc-seal'
    )!.decls
    const [face, edge] = seal.get('background')!.split('padding-box')
    const stops = [...face!.matchAll(/color-mix\([^)]*\([^)]*\)[^)]*\([^)]*\)\)/g)].map(
      ([mix]) => mix
    )
    expect(stops).toHaveLength(2)
    expect(stops[0]).toBe(stops[1])
    expect(edge).toMatch(/var\(--light-angle\)[\s\S]*var\(--primary-text\)[\s\S]*border-box$/)
    expect(seal.has('box-shadow')).toBe(false)
  })
})

describe('a switch', () => {
  it('is drawn once, for the whole app', () => {
    const drawn = sourceFiles(/\.tsx$/).filter((file) =>
      /role="switch"/.test(readFileSync(file, 'utf8'))
    )
    expect(drawn.map((file) => relative(SRC, file))).toEqual(['components/Toggle.tsx'])
  })
})

/** The small round controls in rows: on a touch screen 32 px are drawn in a finger's 44. */
const CHIPS = [
  'features/billsRedesign/BillsRedesign.module.css .filterChip',
  'features/categoriesRedesign/CategoriesRedesign.module.css .budgetActionBtn',
  'features/transactionsRedesign/TransactionsRedesign.module.css .pickerChip',
  'components/CommandBar.module.css .chip',
  'components/AutoCategorizeModal.module.css .use',
]

describe('a chip', () => {
  it('is a finger tall on a touch screen and paints only its middle', () => {
    const touch = /@media \(max-width: 768px\), \(pointer: coarse\) \{([\s\S]*?)\n\}/.exec(
      sheet('styles/materials.css').slice(
        sheet('styles/materials.css').indexOf('--chip-rows') - 200
      )
    )![1]!
    for (const line of ['min-height: 44px', 'border-width: 6px 0', 'background-clip: padding-box'])
      expect(touch).toContain(line)
  })

  it('is that one material wherever it stands', () => {
    const wearing = taken
      .filter(({ names }) => names.includes('tc-pill'))
      .map(({ file, selector }) => `${file} ${selector}`)
    expect(wearing.sort()).toEqual([...CHIPS].sort())
  })
})

/** What a module paints a chosen chip, segment or pill with, when it is not the shared raised tone. */
const OWN_CHOICE: Record<string, string> = {
  'features/transactionsRedesign/TransactionsRedesign.module.css .filterBtnActive':
    'opens a list of filters and says that some are set: not a choice itself',
  'components/SubscriptionCatalogModal.module.css .tok.on':
    "a service, in the service's own colour",
  'components/SubscriptionCatalogModal.module.css .pillOn': "its plan, in the service's own colour",
  'components/guidance/NextStepCard.module.css .cells i.on': 'a cell of a gauge',
  'components/Profile.module.css .profileDropdownItem.active': 'a row of a menu',
  'components/Layout.module.css .sidebar-nav a.active': 'a link of the side bar',
}

describe('a chosen chip, segment or pill', () => {
  it('is the shared raised tone, never a tint of its own', () => {
    const chosen = (selector: string) => {
      const name = /\.([\w-]+)$/.exec(selector)?.[1] ?? ''
      if (['on', 'active', 'tOn', 'catOn'].includes(name)) return true
      return (
        /(?:active|on|selected)$/i.test(name) &&
        /chip|pill|segment|tab|toggle|preset|filter|level|radio/i.test(name)
      )
    }
    const tinted = modules.flatMap((file) =>
      rules(file)
        .filter(
          ({ selector, decls }) =>
            chosen(selector) && (decls.has('background') || decls.has('background-color'))
        )
        .map(({ selector }) => `${relative(SRC, file)} ${selector}`)
    )
    expect(tinted.filter((place) => !(place in OWN_CHOICE))).toEqual([])
    expect(Object.keys(OWN_CHOICE).filter((place) => !tinted.includes(place))).toEqual([])
  })

  // The count on a chosen word asked for the page's grey, and read at 1.1:1 on a green one.
  it('gives a second line on it the full text colour', () => {
    const chosen = rules('styles/materials.css').find(
      ({ selector }) => selector === ':is(.tc-chosen, #tc-none)'
    )!
    for (const token of ['--text-secondary', '--text-muted', '--primary-text'])
      expect(chosen.decls.get(token), token).toBe('var(--text)')
  })
})

/**
 * A dialog paints its fields as wells (materials.css). A field that stands in a box of its own, a pill
 * or a search row, is clear and says so with `tc-bare`: without it the quick entry bar showed a square
 * well inside each round pill.
 */
describe('a field without a box of its own', () => {
  const camel = (name: string) => name.replace(/-+(\w)/g, (_, c: string) => c.toUpperCase())
  const fields = sourceFiles(/\.tsx$/).flatMap((file) => {
    const code = readFileSync(file, 'utf8')
    const sheets = new Map(
      [...code.matchAll(/import (\w+) from '([^']+\.module\.css)'/g)].map(([, name, path]) => [
        name!,
        resolve(dirname(file), path!),
      ])
    )
    return [...code.matchAll(/<(?:input|select|textarea)\b(?:[^<>]|=>)*?\bclass=\{(\w+)\.(\w+)\}/g)]
      .filter(([tag, name]) => sheets.has(name!) && !tag.includes('type="range"'))
      .map(([, name, key]) => ({ file: sheets.get(name!)!, key: key! }))
  })

  it('leaves the filling to that box', () => {
    expect(fields.length).toBeGreaterThan(60)
    const missing = new Set<string>()
    let bare = 0
    for (const { file, key } of fields) {
      const own = rules(file).filter(({ selector }) => camel(selector) === `.${key}`)
      const clear = own.some(({ decls }) =>
        /^(?:transparent|none)$/.test(
          decls.get('background') ?? decls.get('background-color') ?? ''
        )
      )
      if (!clear) continue
      if (own.some(({ decls }) => /\btc-bare\b/.test(decls.get('composes') ?? ''))) bare++
      else missing.add(`${relative(SRC, file)} .${key}`)
    }
    expect([...missing]).toEqual([])
    expect(bare).toBeGreaterThan(8)
  })
})
