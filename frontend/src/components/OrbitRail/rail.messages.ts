/** The sidebar: its groups and controls. A page's name is in core/pages.messages.ts. */
import { defineCopy, select } from '../../../../shared/i18n/copy'

const EN = {
  /** The sidebar as a whole, to a screen reader. */
  main: 'Main',
  /** A group never has the name of one of its pages, or it reads as that page. */
  group: select({
    planning: 'Planning',
    calculators: 'Calculators',
    reports: 'Reports',
    tools: 'Tools',
  }),
  tours: 'Tours',
  // The pin says what a press does next.
  collapse: 'Collapse the sidebar',
  keepOpen: 'Keep the sidebar open',
} as const

export type RailMessages = typeof EN
export const RAIL = /* @__PURE__ */ defineCopy('i18n:rail', EN)
