/**
 * An icon is drawn in the ink of what it stands on (`currentColor`, or a token of the theme), never in a
 * colour of its own. The Sync button of a saved sheet had its icon in the near white of the old blue
 * button: on a filled button of the four looks, which is near white itself, it was not there.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is walked from src/, in a test. */
import { readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { sourceFiles, SRC } from './themeCss'

/** Drawings with colours of their own: brands, a tour's pictures, and a mask, where white is "see through". */
const OWN_COLOURS = new Set([
  'components/GoogleMark.tsx',
  'components/Spotlight.tsx',
  'components/tours/TourArt.tsx',
  'features/subscriptionBrands.tsx',
])
const WRITTEN = /\b(?:stroke|fill)=(?:"|\{')(?:#[\da-f]{3,8}|white|black|rgba?\(|hsla?\()/gi

describe('the ink of an icon', () => {
  it('is never a colour written by hand', () => {
    const own = sourceFiles(/\.tsx$/)
      .map((file) => [relative(SRC, file), readFileSync(file, 'utf8')] as const)
      .filter(([name]) => !OWN_COLOURS.has(name))
      .flatMap(([name, code]) => (code.match(WRITTEN) ?? []).map((ink) => `${name}: ${ink}`))
    expect(own).toEqual([])
  })
})
