/**
 * The Orbit rail's icon set (brand redesign, phase one): one glyph per page, one per group, and
 * the few the rail's own controls draw. One drawing language: a 24 px grid, a 1.6 stroke, round
 * caps and joins, built from circles, arcs and straight lines, with a filled dot where a glyph
 * needs a point of weight. Taken from the sidebar mockup of 19 Nov 2026; Reports and Tools are
 * drawn for the rail's group names (the mockup's "Analytics" reused the page's chart, and its
 * "More" was three dots). Progress, Planning, Calculators and Reports were redrawn for 20 px: two
 * parallel strokes sit 4 grid units or more apart, so every gap stays 2 px or wider at that size.
 *
 * Every glyph is decorative: the label beside it, or the token's accessible name, carries the
 * meaning, so the svg is aria-hidden.
 */
import { RailIcon, RELOAD, strokeFor } from './RailIcon'
import type { PageName } from '../../types/models'
import type { Glyph } from './RailIcon'

export { RailIcon, strokeFor }
export type { Glyph }

/** Every page the rail links to: all of the router's pages except 404 and Transfers to check. */
export type RailPage = Exclude<PageName, 'notFound' | 'transferReviews'>

/** The rail's groups. Each is one token that opens a flyout (or opens inline when pinned). */
export type RailGroupId = 'planning' | 'calculators' | 'reports' | 'tools'

/** Glyphs for the rail's own controls and foot. */
export type RailControlGlyph =
  | 'tours'
  | 'chevDown'
  | 'chevRight'
  | 'chevLeft'
  | 'plus'
  | 'user'
  | 'logout'
  | 'login'
  | 'menu'
  | 'eye'
  | 'refresh'

/** A filled dot: no stroke, the current colour. */
function Dot(props: { cx: number; cy: number; r: number }) {
  return <circle cx={props.cx} cy={props.cy} r={props.r} fill="currentColor" stroke="none" />
}

export const PAGE_ICONS: Record<RailPage, Glyph> = {
  dashboard: () => (
    <>
      <path d="M4.64 18.25a8.5 8.5 0 1 1 14.72 0" />
      <path d="M12 14l3.8-4.2" />
      <Dot cx={12} cy={14} r={1.5} />
    </>
  ),
  transactions: () => (
    <>
      <path d="M5 8.5h14" />
      <path d="M15.5 5l3.5 3.5-3.5 3.5" />
      <path d="M19 15.5H5" />
      <path d="M8.5 12L5 15.5 8.5 19" />
    </>
  ),
  categories: () => (
    <>
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.6" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6" />
      <circle cx="16.75" cy="7.25" r="3.4" />
    </>
  ),
  accounts: () => (
    <>
      <rect x="3.5" y="5.5" width="17" height="13" rx="2.6" />
      <path d="M3.5 10h17" />
      <path d="M7 14.5h3.5" />
    </>
  ),
  bills: () => (
    <>
      <path d="M6.5 3.5h11v17l-2.75-1.7-2.75 1.7-2.75-1.7-2.75 1.7z" />
      <path d="M9.5 8h5" />
      <path d="M9.5 11.5h5" />
    </>
  ),
  /** A medal on two ribbon tails: the badges the page awards. */
  progress: () => (
    <>
      <circle cx="12" cy="9.25" r="5.75" />
      <path d="M8.75 14 7.5 20.5l4.5-2.25 4.5 2.25-1.25-6.5" />
      <Dot cx={12} cy={9.25} r={1.75} />
    </>
  ),
  budgets: () => (
    <>
      <path d="M4 7h9" />
      <path d="M4 12h13" />
      <path d="M4 17h6" />
      <path d="M18.5 4.5v15" />
    </>
  ),
  goals: () => (
    <>
      <path d="M6 20.5V4" />
      <path d="M6 4.75h11.5l-2.75 3.5 2.75 3.5H6" />
    </>
  ),
  loans: () => (
    <>
      <circle cx="7.5" cy="7.5" r="2.75" />
      <circle cx="16.5" cy="16.5" r="2.75" />
      <path d="M18.5 5.5l-13 13" />
    </>
  ),
  retirement: () => (
    <>
      <path d="M3.5 17.5h17" />
      <path d="M7 17.5a5 5 0 0 1 10 0" />
      <path d="M12 9V6.5" />
      <path d="M5.8 11.3L4.2 9.7" />
      <path d="M18.2 11.3l1.6-1.6" />
    </>
  ),
  /** A roll of coins on its side, and the slice that left it. */
  grossNet: () => (
    <>
      <rect x="3.5" y="5" width="12" height="6.5" rx="1.5" />
      <path d="M7.5 5v6.5M11.5 5v6.5" />
      <rect x="16.5" y="13" width="4" height="6.5" rx="1.5" />
    </>
  ),
  compound: () => (
    <>
      <circle cx="5.75" cy="17.75" r="1.75" />
      <circle cx="11" cy="13" r="2.75" />
      <circle cx="17" cy="7.5" r="3.75" />
    </>
  ),
  emergency: () => (
    <>
      <path d="M3.5 12.5a8.5 8.5 0 0 1 17 0z" />
      <path d="M12 12.5V18a2 2 0 0 0 4 0" />
    </>
  ),
  rentBuy: () => (
    <>
      <circle cx="7.5" cy="12" r="3.5" />
      <path d="M11 12h9.5" />
      <path d="M16.5 12v3" />
      <path d="M19.5 12v2.5" />
    </>
  ),
  carCosts: () => (
    <>
      <path d="M6 16.5H4.5a1 1 0 0 1-1-1v-3l2-4.4a1.8 1.8 0 0 1 1.6-1.1h6.6a2 2 0 0 1 1.5.7l2.9 3.3 1.6.5a1.5 1.5 0 0 1 1 1.4v2.6a1 1 0 0 1-1 1H18" />
      <path d="M10 16.5h4" />
      <circle cx="8" cy="16.5" r="2" />
      <circle cx="16" cy="16.5" r="2" />
    </>
  ),
  analytics: () => (
    <>
      <path d="M4.5 16l4.5-5 4 3.5 6.5-8" />
      <Dot cx={9} cy={11} r={1.5} />
      <Dot cx={13} cy={14.5} r={1.5} />
      <path d="M4 20h16" />
    </>
  ),
  portfolio: () => (
    <>
      <path d="M11 5a8 8 0 1 0 8 8h-8z" />
      <path d="M13 3.5a7.5 7.5 0 0 1 7.5 7.5H13z" />
    </>
  ),
  tags: () => (
    <>
      <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h5.4a2 2 0 0 1 1.4.6l7.6 7.6a2 2 0 0 1 0 2.8l-4.9 4.9a2 2 0 0 1-2.8 0l-7.6-7.6a2 2 0 0 1-.6-1.4z" />
      <circle cx="8" cy="8" r="1.3" />
    </>
  ),
  housing: () => (
    <>
      <path d="M4 11.5l8-7 8 7" />
      <path d="M6 10v9.5h12V10" />
      <path d="M10 19.5v-5h4v5" />
    </>
  ),
  counterparties: () => (
    <>
      <circle cx="9" cy="8.5" r="3" />
      <path d="M3.5 19.5a5.5 5.5 0 0 1 11 0" />
      <path d="M15.5 5.9a3 3 0 0 1 0 5.4" />
      <path d="M17 14.4a5.5 5.5 0 0 1 3.5 5.1" />
    </>
  ),
  /** Two people with a directional ledger arrow between them: Who owes whom. */
  people: () => (
    <>
      <circle cx="7" cy="7" r="2.5" />
      <path d="M3.5 15a3.5 3.5 0 0 1 7 0" />
      <circle cx="17" cy="7" r="2.5" />
      <path d="M13.5 15a3.5 3.5 0 0 1 7 0" />
      <path d="M7.5 19h9" />
      <path d="M14 16.5l2.5 2.5-2.5 2.5" />
    </>
  ),
  import: () => (
    <>
      <path d="M12 4v10.5" />
      <path d="M8 11l4 4 4-4" />
      <path d="M4.5 15.5V18a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-2.5" />
    </>
  ),
  settings: () => (
    <>
      <path d="M4 8h8" />
      <circle cx="14.75" cy="8" r="2.75" />
      <path d="M17.5 8H20" />
      <path d="M4 16h2.5" />
      <circle cx="9.25" cy="16" r="2.75" />
      <path d="M12 16h8" />
    </>
  ),
}

export const GROUP_ICONS: Record<RailGroupId, Glyph> = {
  /** A folded map in three panels: the way ahead, worked out before the trip. */
  planning: () => (
    <>
      <path d="M3.5 6.5 9 4.5l6 2 5.5-2v13l-5.5 2-6-2-5.5 2z" />
      <path d="M9 4.5v13" />
      <path d="M15 6.5v13" />
    </>
  ),
  /** Plus, minus, times and equals in a square: the sums the calculators do for you. */
  calculators: () => (
    <>
      <path d="M7.25 4.75v5.5M4.5 7.5h5.5" />
      <path d="M14 7.5h5.75" />
      <path d="M5.5 14.5l3.75 3.75M9.25 14.5l-3.75 3.75" />
      <path d="M14.25 14.5h5M14.25 18.5h5" />
    </>
  ),
  /** Three columns in a frame: the views that read your figures back. */
  reports: () => (
    <>
      <rect x="3.5" y="4" width="17" height="16" rx="2.6" />
      <path d="M8 16v-4" />
      <path d="M12 16V8" />
      <path d="M16 16v-5.5" />
    </>
  ),
  /** An open-ended spanner: one outline, the jaw turned up and right, the handle down and left. */
  tools: () => (
    <path d="M12.88 13.53A5 5 0 0 0 19.48 6.78L17.26 9 15 6.74 17.22 4.52A5 5 0 0 0 10.47 11.12L4.3 17.3a1.7 1.7 0 0 0 2.4 2.4z" />
  ),
}

export const CONTROL_ICONS: Record<RailControlGlyph, Glyph> = {
  /** A compass: the tour menu behind `whats-new-btn`. */
  tours: () => (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M15.2 8.8l-1.9 4.5-4.5 1.9 1.9-4.5z" />
    </>
  ),
  chevDown: () => <path d="M6.5 9.5l5.5 5.5 5.5-5.5" />,
  chevRight: () => <path d="M9.5 6.5l5.5 5.5-5.5 5.5" />,
  chevLeft: () => <path d="M14.5 6.5L9 12l5.5 5.5" />,
  plus: () => <path d="M12 5v14M5 12h14" />,
  user: () => (
    <>
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5 20a7 7 0 0 1 14 0" />
    </>
  ),
  logout: () => (
    <>
      <path d="M10 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H10" />
      <path d="M15 8l4 4-4 4" />
      <path d="M19 12H9.5" />
    </>
  ),
  login: () => (
    <>
      <path d="M14 4.5h3.5a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H14" />
      <path d="M10 8l4 4-4 4" />
      <path d="M14 12H4.5" />
    </>
  ),
  menu: () => <path d="M4 7h16M4 12h16M4 17h16" />,
  eye: () => (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="2.75" />
    </>
  ),
  /** Drawn in RailIcon.tsx, with the frame: the entry draws it when the rail's chunk fails. */
  refresh: RELOAD,
}
