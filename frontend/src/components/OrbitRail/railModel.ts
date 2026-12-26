/**
 * What the Orbit rail lists, and in what order (brand redesign, phase one). The rail takes each
 * page's label from App's navItems and groups the pages by name here: six everyday pages as
 * tokens, four groups that each open a flyout (or unfold in place when the rail is pinned open),
 * and Settings in the foot. A unit test holds it to the router: every page but the 404, once.
 */
import type { RailGroupId, RailPage } from './icons'

export interface RailGroup {
  /**
   * What the group is known by; its name is in rail.messages.ts. Never one of its pages' names: the
   * old sidebar's "Analytics" group held the Analytics page and read as that page, so the rail calls
   * it Reports.
   */
  readonly id: RailGroupId
  readonly pages: readonly RailPage[]
}

export const EVERYDAY_PAGES: readonly RailPage[] = [
  'dashboard',
  'transactions',
  'categories',
  'accounts',
  'bills',
  'progress',
]

export const RAIL_GROUPS: readonly RailGroup[] = [
  { id: 'planning', pages: ['budgets', 'goals', 'loans', 'retirement'] },
  {
    id: 'calculators',
    pages: ['grossNet', 'compound', 'emergency', 'rentBuy', 'carCosts'],
  },
  { id: 'reports', pages: ['analytics', 'portfolio', 'tags'] },
  { id: 'tools', pages: ['housing', 'counterparties', 'people', 'import'] },
]

export const FOOT_PAGES: readonly RailPage[] = ['settings']

/** Every page on the rail, in the rail's order. */
export const RAIL_PAGES: readonly RailPage[] = [
  ...EVERYDAY_PAGES,
  ...RAIL_GROUPS.flatMap((group) => group.pages),
  ...FOOT_PAGES,
]

/** The group a page sits in, or undefined for an everyday or foot page. */
export function groupOf(page: string): RailGroup | undefined {
  return RAIL_GROUPS.find((group) => (group.pages as readonly string[]).includes(page))
}

/**
 * Which groups the pinned-open rail shows unfolded, by the group's id. The rail's own key: the old
 * sidebar keeps its groups under `sidebarGroupsOpen`, with other names and another default.
 */
export const GROUPS_OPEN_KEY = 'railGroupsOpen'

/** Unfolded (true), folded (false), or never touched (absent, which reads as folded). */
export type GroupsOpen = Record<string, boolean | undefined>

export function readGroupsOpen(): GroupsOpen {
  try {
    const raw = localStorage.getItem(GROUPS_OPEN_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : {}
    if (parsed === null || typeof parsed !== 'object') return {}
    // Kept under the groups' English names once ("Planning"), which are their ids but for the capital.
    return Object.fromEntries(
      Object.entries(parsed as GroupsOpen).map(([group, open]) => [group.toLowerCase(), open])
    )
  } catch {
    return {}
  }
}

export function writeGroupsOpen(next: GroupsOpen): void {
  try {
    localStorage.setItem(GROUPS_OPEN_KEY, JSON.stringify(next))
  } catch {
    /* storage off or full: the choice lasts until the page reloads */
  }
}
