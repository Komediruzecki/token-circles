/** The log in Settings, About: what the app wrote down on this device. */
import { defineCopy, plural, select } from '../../../shared/i18n/copy'

const EN = {
  copied: 'Logs copied to clipboard',
  downloadedInstead: 'The clipboard is blocked, so the logs were downloaded as a file.',
  title: 'Log Viewer',
  refresh: 'Refresh',
  export: 'Export',
  copy: 'Copy',
  clearSure: 'Clear all debug logs?',
  clear: 'Clear',
  clearLogs: 'Clear logs',
  debugOn: 'Debug: ON',
  debugOff: 'Debug: OFF',
  total: 'Total',
  errors: 'Errors',
  warnings: 'Warnings',
  lastDay: 'Last 24h',
  lastWeek: 'Last 7d',
  search: 'Search logs...',
  allComponents: 'All Components',
  time: 'Time',
  levelHead: 'Level',
  level: select({ error: 'Error', warn: 'Warning', info: 'Info', debug: 'Debug' }),
  component: 'Component',
  message: 'Message',
  hide: 'Hide',
  details: 'Details',
  none: 'No logs found',
  showing: plural({ other: 'Showing {shown} of {n} logs' }),
  showMore: 'Show more',
} as const

export type LogsMessages = typeof EN
export const LOGS = /* @__PURE__ */ defineCopy('i18n:log-viewer', EN)
