/**
 * Every dialog is one material, solid, with an edge that can be seen.
 *
 * Each modal here has a stylesheet of its own. More than half of them were once written without a
 * border and left their edge to a black shadow, which on a dimmed dark page is black on near-black
 * (19 Nov 2026: Create Profile stood 1.01:1 on its page). Six were glass, and their page's words read
 * through the form. So a dialog's box takes `tc-dialog` (styles/materials.css) and paints nothing of
 * its own, and the material is measured here once for every theme.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is walked from src/, not
   supplied by anything outside this file. */
import { readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  colour,
  cssFiles,
  over,
  ratio,
  rules,
  sheet,
  sourceFiles,
  SRC,
  stops,
  THEMED,
} from './themeCss'
import type { Rgba, Tokens } from './themeCss'

/** The class names this app gives a dialog's box: the surface itself, never its backdrop. */
const SURFACE_CLASSES = new Set(['modal', 'dialog', 'sheet'])

/** Dialogs whose box has a class of its own instead of one of SURFACE_CLASSES. */
const OTHER_SURFACES: Record<string, string> = {
  'components/CommandBar.module.css': 'bar',
  'components/IconPicker.module.css': 'picker',
  'components/PeriodOrbit.module.css': 'panel',
  'components/UpdatingOverlay.module.css': 'card',
  'components/onboarding/Onboarding.module.css': 'panel',
}

/** What a dialog's box leaves to the material. */
const PAINT = ['background', 'background-color', 'border', 'border-color', 'box-shadow']

/** A dialog's rules that paint for themselves, each with why. */
const OWN_PAINT: Record<string, string> = {
  'components/onboarding/Onboarding.module.css .panel':
    "on a phone the setup fills the screen, over the theme's own ground",
}

/** Every rule of a dialog's box. */
const boxes = cssFiles()
  .filter((file) => file.endsWith('.module.css'))
  .flatMap(rules)
  .filter(({ file, selector }) => {
    const last = selector.split(/[\s>+~]+/).pop() ?? ''
    const name = /^\.([\w-]+)$/.exec(last)?.[1]
    return name !== undefined && (SURFACE_CLASSES.has(name) || OTHER_SURFACES[file] === name)
  })

describe("a dialog's box", () => {
  const files = [...new Set(boxes.map(({ file }) => file))]

  it('finds the dialogs, those that name their box differently too', () => {
    expect(files.length).toBeGreaterThan(25)
    for (const [file, name] of Object.entries(OTHER_SURFACES))
      expect(sheet(file), file).toContain(`.${name} {`)
  })

  it('takes the material', () => {
    const without = files.filter(
      (file) =>
        !boxes.some(
          (box) => box.file === file && box.decls.get('composes')?.includes('tc-dialog from global')
        )
    )
    // A new dialog lands here: give its box `composes: tc-dialog from global;`, and its backdrop
    // `composes: tc-scrim from global;`.
    expect(without).toEqual([])
  })

  it('paints nothing of its own', () => {
    const own = boxes.flatMap(({ file, selector, decls }) =>
      `${file} ${selector}` in OWN_PAINT
        ? []
        : [...PAINT, 'backdrop-filter']
            .filter((name) => decls.has(name))
            .map((name) => `${file} ${selector}: ${name}`)
    )
    // A background or an edge here outweighs the material (styles/materials.css).
    expect(own).toEqual([])
  })
})

/** The grounds a dialog can open over. */
const GROUNDS = ['--bg', '--bg-secondary', '--surface', '--card-bg']

/** Those grounds under the scrim, at the light beside the dialog and at the dark far from it. */
const dimmed = (tokens: Tokens): Rgba[] =>
  GROUNDS.flatMap((ground) =>
    ['--scrim-near', '--scrim-far'].map((scrim) =>
      over(colour(tokens, scrim), colour(tokens, ground))
    )
  )

const least = (ink: Rgba[], grounds: Rgba[]) =>
  Math.min(...ink.flatMap((one) => grounds.map((ground) => ratio(one, ground))))

describe.each(THEMED)("the dialog's material in $id", ({ scheme, tokens }) => {
  const face = stops(tokens, 'var(--dialog-face)')
  const edge = [colour(tokens, '--dialog-edge-lit'), colour(tokens, '--dialog-edge')]

  it('is solid', () => {
    expect(face.length).toBeGreaterThan(1)
    expect(face.map((stop) => stop[3])).toEqual(face.map(() => 1))
    expect(edge.map((stop) => stop[3])).toEqual([1, 1])
  })

  // On a dark page the edge does it, on the side away from the light too. A light dialog's own face
  // is the brightest thing on the page, so there it is the face that has to stand off the page.
  if (scheme === 'dark')
    it('draws an edge at 3:1 on the dimmed page and 2:1 on its own face, all the way round', () => {
      expect(least(edge, dimmed(tokens))).toBeGreaterThanOrEqual(3)
      expect(least(edge, face)).toBeGreaterThanOrEqual(2)
    })
  else
    it('stands at 2:1 on the dimmed page, with a line on the side away from the light', () => {
      expect(least(face, dimmed(tokens))).toBeGreaterThanOrEqual(2)
      expect(least([colour(tokens, '--dialog-edge')], face)).toBeGreaterThanOrEqual(1.2)
    })

  it('reads its words at 4.5:1 on every shade of its face and in its well', () => {
    const grounds = [...face, colour(tokens, '--dialog-well')]
    for (const ink of ['--text', '--text-secondary', '--primary-text', '--danger-text'])
      expect(least([colour(tokens, ink)], grounds), ink).toBeGreaterThanOrEqual(4.5)
  })
})

describe('a dialog styled in its component', () => {
  it('takes the same material', () => {
    // The crash screen keeps a card of its own: it has to read without a stylesheet.
    const own = sourceFiles(/\.tsx$/)
      .filter((file) =>
        /background: 'rgba\(0, ?0, ?0|solid var\(--border-dialog/.test(readFileSync(file, 'utf8'))
      )
      .map((file) => relative(SRC, file))
    expect(own).toEqual(['components/ErrorBoundary.tsx'])
  })
})

describe('every backdrop a dialog opens over', () => {
  it('takes the scrim, which dims the page in its own hue', () => {
    const painted = cssFiles()
      .filter((file) => boxes.some((box) => box.file === relative(SRC, file)))
      .flatMap(rules)
      .filter(({ selector }) => /^\.[\w-]*(?:overlay|backdrop|scrim|veil)$/i.test(selector))
    expect(painted.length).toBeGreaterThan(15)
    const own = painted
      .filter(({ decls }) => decls.has('background') || decls.has('background-color'))
      .map(({ file, selector }) => `${file} ${selector}`)
    expect(own).toEqual([])
  })
})
