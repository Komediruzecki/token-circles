/** What a card says itself, whatever it holds: while it loads, when it did not, and with nothing in it. */
import { defineCopy } from '../../../../shared/i18n/copy'

const EN = {
  // The button beside the title that says how the figure is worked out.
  about: 'About {title}',
  loading: 'Loading {title}',
  notLoaded: "Couldn't load this.",
  stillLoading: 'Still loading. Check your connection, or try again.',
  retry: 'Retry',
  nothing: 'Nothing recorded for this period yet.',
} as const

export type DashboardCardMessages = typeof EN
export const DASHBOARD_CARD = /* @__PURE__ */ defineCopy('i18n:dashboardCard', EN)
