/**
 * What the Orbit rail lists (components/OrbitRail/railModel.ts): every page the router knows but
 * the 404, each exactly once; four groups, the fourth named Tools; and no group named after one of
 * its own pages, which reads as that page (a finding of the design review).
 */
import { describe, expect, it } from 'vitest'
import { pages } from '../../../router'
import { GROUP_ICONS, PAGE_ICONS } from '../icons'
import { RAIL } from '../rail.messages'
import { EVERYDAY_PAGES, FOOT_PAGES, groupOf, RAIL_GROUPS, RAIL_PAGES } from '../railModel'

describe('the rail model', () => {
  it('lists every rail page of the router, each exactly once', () => {
    const routed = Object.keys(pages)
      .filter((p) => p !== 'notFound' && p !== 'transferReviews')
      .sort()
    expect([...RAIL_PAGES].sort()).toEqual(routed)
    expect(new Set(RAIL_PAGES).size).toBe(RAIL_PAGES.length)
  })

  it('keeps the six everyday pages as tokens and Settings in the foot', () => {
    expect(EVERYDAY_PAGES).toEqual([
      'dashboard',
      'transactions',
      'categories',
      'accounts',
      'bills',
      'progress',
    ])
    expect(FOOT_PAGES).toEqual(['settings'])
  })

  it('groups the rest in four, the fourth named Tools with a glyph of its own', () => {
    expect(RAIL_GROUPS.map((g) => RAIL.group(g.id))).toEqual([
      'Planning',
      'Calculators',
      'Reports',
      'Tools',
    ])
    const tools = RAIL_GROUPS[3]
    expect(tools.id).toBe('tools')
    const drawn = (glyph: () => unknown) => String(glyph)
    for (const page of Object.values(PAGE_ICONS)) {
      expect(drawn(GROUP_ICONS.tools)).not.toBe(drawn(page))
    }
  })

  it('names no group after one of its pages', () => {
    for (const group of RAIL_GROUPS) {
      for (const page of group.pages) {
        const name = RAIL.group(group.id)
        expect(name.toLowerCase(), `${name} holds ${page}`).not.toBe(page.toLowerCase())
      }
    }
  })

  it('finds the group a page belongs to, and none for an everyday page', () => {
    expect(groupOf('goals')?.id).toBe('planning')
    expect(groupOf('import')?.id).toBe('tools')
    expect(groupOf('analytics')?.id).toBe('reports')
    expect(groupOf('dashboard')).toBeUndefined()
    expect(groupOf('settings')).toBeUndefined()
  })
})
