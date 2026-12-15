/**
 * The Orbit rail's icon set (components/OrbitRail/icons.tsx): every page the rail links to and
 * every group has a glyph, no two pages share one, no group borrows a page's, and every glyph is
 * drawn in the set's one frame (24 px grid, 1.6 stroke, round caps, hidden from assistive tech).
 */
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it } from 'vitest'
import { pages } from '../../../router'
import { CONTROL_ICONS, GROUP_ICONS, PAGE_ICONS, RailIcon } from '../icons'
import type { Glyph, RailGroupId } from '../icons'

const disposers: (() => void)[] = []

afterEach(() => {
  while (disposers.length) disposers.pop()?.()
  document.body.innerHTML = ''
})

function draw(glyph: Glyph): SVGSVGElement {
  const host = document.createElement('div')
  document.body.append(host)
  disposers.push(render(() => <RailIcon glyph={glyph} />, host))
  const svg = host.querySelector('svg')
  if (!svg) throw new Error('RailIcon drew no svg')
  return svg
}

/** What a glyph draws, as markup: two glyphs with the same markup look the same. */
const markup = (glyph: Glyph) => draw(glyph).innerHTML

const RAIL_PAGES = Object.keys(pages).filter(
  (name) => name !== 'notFound' && name !== 'transferReviews'
)
const GROUPS: RailGroupId[] = ['planning', 'calculators', 'reports', 'tools']

describe('the rail icon set', () => {
  it('has a glyph for every page the router knows, except the 404, and for nothing else', () => {
    expect(RAIL_PAGES).toHaveLength(21)
    expect(Object.keys(PAGE_ICONS).sort()).toEqual([...RAIL_PAGES].sort())
  })

  it('has a glyph for each of the four groups', () => {
    expect(Object.keys(GROUP_ICONS).sort()).toEqual([...GROUPS].sort())
  })

  it('gives no two pages the same glyph', () => {
    const seen = new Map<string, string>()
    for (const [page, glyph] of Object.entries(PAGE_ICONS)) {
      const drawn = markup(glyph)
      expect(seen.get(drawn), `${page} draws the same glyph as ${seen.get(drawn)}`).toBeUndefined()
      seen.set(drawn, page)
    }
  })

  it('gives each group a glyph of its own, not one of its pages', () => {
    const pageGlyphs = new Set(Object.values(PAGE_ICONS).map(markup))
    const groupGlyphs = new Set<string>()
    for (const group of GROUPS) {
      const drawn = markup(GROUP_ICONS[group])
      expect(pageGlyphs.has(drawn), `${group} borrows a page's glyph`).toBe(false)
      expect(groupGlyphs.has(drawn), `${group} repeats another group's glyph`).toBe(false)
      groupGlyphs.add(drawn)
    }
  })

  it('draws Tools as a shape, not a row of dots', () => {
    const svg = draw(GROUP_ICONS.tools)
    expect(svg.querySelectorAll('path').length).toBeGreaterThan(0)
    expect(svg.querySelectorAll('circle').length).toBe(0)
  })

  it('draws every glyph in the one frame, hidden from assistive tech', () => {
    const all: [string, Glyph][] = [
      ...Object.entries(PAGE_ICONS),
      ...Object.entries(GROUP_ICONS),
      ...Object.entries(CONTROL_ICONS),
    ]
    for (const [name, glyph] of all) {
      const svg = draw(glyph)
      expect(svg.getAttribute('viewBox'), name).toBe('0 0 24 24')
      expect(svg.getAttribute('stroke-width'), name).toBe('1.6')
      expect(svg.getAttribute('stroke-linecap'), name).toBe('round')
      expect(svg.getAttribute('stroke-linejoin'), name).toBe('round')
      expect(svg.getAttribute('fill'), name).toBe('none')
      expect(svg.getAttribute('aria-hidden'), name).toBe('true')
      expect(svg.children.length, `${name} draws nothing`).toBeGreaterThan(0)
      // Filled dots take the current colour and no stroke; nothing else sets its own paint.
      for (const shape of svg.querySelectorAll('[fill]')) {
        expect(shape.getAttribute('fill'), name).toBe('currentColor')
        expect(shape.getAttribute('stroke'), name).toBe('none')
      }
      expect(svg.querySelectorAll('[stroke-width], [style], [class]').length, name).toBe(0)
    }
  })

  it('renders its stroke between 1.3 and 1.5 px at every size the rail draws a glyph', () => {
    // 16 px: the pin and the chevrons; 18 px: the popover's actions; 20 px: a token on the rail
    // and on the open rail; 22 px: a token on the captioned rail (sized there by the stylesheet,
    // which keeps the 20 px glyph's stroke).
    for (const size of [16, 18, 20, 22]) {
      const host = document.createElement('div')
      document.body.append(host)
      disposers.push(render(() => <RailIcon glyph={CONTROL_ICONS.chevRight} size={size} />, host))
      const svg = host.querySelector('svg')!
      expect(Number(svg.getAttribute('width')), `${size} px`).toBe(size)
      const rendered = (Number(svg.getAttribute('stroke-width')) * size) / 24
      expect(rendered, `${size} px`).toBeGreaterThanOrEqual(1.3)
      expect(rendered, `${size} px`).toBeLessThanOrEqual(1.5)
    }
  })

  it('draws no filled dot under 2 px across at the rail size of 20 px', () => {
    // 2 px at 20 px is 2.4 grid units across, so a radius of 1.2 or more. Smaller dots blur at 1x.
    const all = [...Object.entries(PAGE_ICONS), ...Object.entries(GROUP_ICONS)]
    for (const [name, glyph] of all) {
      for (const dot of draw(glyph).querySelectorAll('circle[fill="currentColor"]')) {
        expect(Number(dot.getAttribute('r')), name).toBeGreaterThanOrEqual(1.2)
      }
    }
  })

  it('stays inside the 24 px grid', () => {
    const all = [
      ...Object.entries(PAGE_ICONS),
      ...Object.entries(GROUP_ICONS),
      ...Object.entries(CONTROL_ICONS),
    ]
    for (const [name, glyph] of all) {
      const svg = draw(glyph)
      for (const circle of svg.querySelectorAll('circle')) {
        const [cx, cy, r] = ['cx', 'cy', 'r'].map((a) => Number(circle.getAttribute(a)))
        expect(cx - r, name).toBeGreaterThanOrEqual(0)
        expect(cx + r, name).toBeLessThanOrEqual(24)
        expect(cy - r, name).toBeGreaterThanOrEqual(0)
        expect(cy + r, name).toBeLessThanOrEqual(24)
      }
      for (const rect of svg.querySelectorAll('rect')) {
        const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((a) => Number(rect.getAttribute(a)))
        expect(x, name).toBeGreaterThanOrEqual(0)
        expect(y, name).toBeGreaterThanOrEqual(0)
        expect(x + w, name).toBeLessThanOrEqual(24)
        expect(y + h, name).toBeLessThanOrEqual(24)
      }
    }
  })
})
