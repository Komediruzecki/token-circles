/**
 * No readable text under 12 px on the redesigned pages (compact-ui CUI-TYPE-01: metadata at 12 px
 * or more). The 360 px E2E checks measure what is drawn; this catches a small size in any
 * stylesheet those runs do not open, such as a calendar cell or an orbit label.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- every path is walked from src/ or
   named below, not supplied by anything outside this file. */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = resolve(__dirname, '../../..')
const ROOT_PX = 16
const FLOOR_PX = 12

function cssFiles(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      if (entry !== '__tests__') cssFiles(full, found)
    } else if (entry.endsWith('.css')) found.push(full)
  }
  return found
}

/** The redesigned pages' own stylesheets, plus the shared parts they draw with. */
function redesignStylesheets(): string[] {
  const features = resolve(SRC, 'features')
  const dirs = readdirSync(features)
    .filter((d) => /Redesign$/.test(d))
    .map((d) => join(features, d))
  return [
    ...dirs.flatMap((d) => cssFiles(d)),
    resolve(SRC, 'components/CommandBar.module.css'),
    resolve(SRC, 'components/TourSelectionModal.module.css'),
    ...cssFiles(resolve(SRC, 'components/tours')),
    resolve(SRC, 'components/PeriodOrbit.module.css'),
    resolve(SRC, 'components/charts/charts.module.css'),
    resolve(SRC, 'features/people/PeoplePage.module.css'),
  ]
}

function smallSizes(file: string): string[] {
  const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ')
  const found: string[] = []
  // A size stands alone or in the shorthand: `font: 600 12px/1 var(--font-inter)`.
  for (const m of css.matchAll(/\bfont(?:-size)?:[^;}]*?\b([0-9.]+)(px|rem)\b/g)) {
    const px = Number(m[1]) * (m[2] === 'rem' ? ROOT_PX : 1)
    if (px < FLOOR_PX) {
      const line = css.slice(0, m.index).split('\n').length
      found.push(`${relative(SRC, file)}:${line} ${m[0]}`)
    }
  }
  return found
}

describe('redesign text floor', () => {
  it('finds the stylesheets it guards', () => {
    const files = redesignStylesheets()
    expect(files.some((f) => f.endsWith('BillsRedesign.module.css'))).toBe(true)
    expect(files.some((f) => f.endsWith('SearchPanel.module.css'))).toBe(true)
  })

  it('declares no font size under 12 px', () => {
    expect(redesignStylesheets().flatMap(smallSizes)).toEqual([])
  })
})
