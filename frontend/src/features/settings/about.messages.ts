/** Settings, About: the version, tours and diagnostics. */
import { defineCopy } from '../../../../shared/i18n/copy'

const EN = {
  title: 'About Token Circles',
  progressAndBadges: 'Progress and badges',
  changelog: 'View changelog',
  shortcuts: 'Keyboard shortcuts',
  setupWizard: 'Run setup wizard',
  toursHint: 'Brings back the tour button on every page, and starts every tour over',
  toursBack: 'Every page has its tour button again.',
  showTours: 'Show page tours again',
  diagnostics: 'Diagnostics',
  hideLogs: 'Hide logs',
  viewLogs: 'View logs',
  logs: 'Application logs',
  newVersion: 'v{version} is available and loads on your next navigation.',
} as const

export type AboutMessages = typeof EN
export const ABOUT = /* @__PURE__ */ defineCopy('i18n:settings-about', EN)
