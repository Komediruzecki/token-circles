/** Settings, Data: backup, export, PDF reports, chart export and storage. */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  backup: 'Backup',
  exportBackup: 'Export full backup (JSON)',
  restoring: 'Restoring...',
  restoreBackup: 'Restore backup',
  export: 'Export',
  exportInfo: 'Each export holds the profiles shown together (Household).',
  format: 'Format',
  prettyJson: 'Format JSON',
  recurring: 'Recurring',
  exporting: 'Exporting...',
  pdfReports: 'PDF reports',
  chartExport: 'Chart export',
  chartExportInfo:
    'The background of charts exported as PNG. Transparent works best on light backgrounds; White or Dark look the same wherever the image goes.',
  background: 'Background',
  transparent: 'Transparent',
  white: 'White',
  dark: 'Dark',
  matchTheme: 'Match theme',
  storage: 'Storage',
  onServer: 'Server (cloud database)',
  inBrowser: 'Local (browser storage)',
  toLocal: 'Switch to local mode',
  toLocalInfo:
    "Your data will stay in this browser. Your other devices won't see it unless you export it here and import it there.",
  takeToBrowser: 'Migrate all profiles from cloud storage to this browser',
  takeToBrowserLabel: 'Migrate existing data to browser storage',
  migrating: 'Migrating...',
  migrateAndSwitch: 'Migrate & switch',
  toServer: 'Switch to server mode',
  toServerInfo: 'Your data will be kept in your account, the same on every device you sign in on.',
  takeToAccount: 'Migrate all browser profiles to your cloud account',
  takeToAccountLabel: 'Migrate existing browser data to cloud storage',
  localNow: 'Local mode: your data stays in this browser and works offline.',
  serverNow: 'Your data is kept in your account, the same on every device you sign in on.',
  keepDeclined: "The browser declined. A backup is a copy it can't clear.",
  kept: 'Protected',
  mayBeCleared: 'The browser may clear it',
  keptHere: 'Kept in this browser',
  asking: 'Asking...',
  protect: 'Protect',
  lastBackup: 'Last backup',
  opening: 'Opening your data...',
  replaceAccountInfo:
    "Every profile of yours there and everything in it is deleted, and this browser's data takes its place.",
  replaceBrowserInfo:
    "Every profile kept here and everything in it is deleted, and your account's data takes its place.",
  replaceAccount: 'Replace everything in your account?',
  replaceBrowser: 'Replace everything in this browser?',
  replaceAndSwitch: 'Replace and switch',
  switchFailed: 'Failed to switch storage mode.',
  exportFailed: 'Failed to export data',
  notJson: 'That file is not valid JSON.',
  restoreInfo:
    'Every profile and everything in it is deleted, and what the file holds takes its place.',
  restoreThis: 'Restore this backup?',
  restoringBackup: 'Restoring your backup...',
  nothingReplaced: 'Nothing was replaced. {why}',
  restored: 'Data restored',
  restoreFailed:
    "Couldn't restore that backup. Check it's a backup file Token Circles saved. Your data is as it was.",
  keptInfo:
    "Browsers may clear a site's data when space runs low, and Safari after seven days of use without a visit, unless the app is on the Home Screen. Protected means this browser has agreed to keep it until you clear it yourself.",
  backupInfo:
    'A backup holds every profile. Restoring one replaces every profile in the current storage location.',
  backupWithout: plural({
    one: 'Backup saved, without {n} receipt file whose stored image could not be read. Everything else is included.',
    other:
      'Backup saved, without {n} receipt files whose stored image could not be read. Everything else is included.',
  }),
  switched: select({
    serverless: 'Database switched to browser storage successfully.',
    'self-hosted': 'Database switched to cloud storage successfully.',
  }),
  notExported: select({
    transactions: 'Failed to export transactions',
    categories: 'Failed to export categories',
    budgets: 'Failed to export budgets',
    accounts: 'Failed to export accounts',
    loans: 'Failed to export loans',
    recurring: 'Failed to export recurring',
  }),
  mayBeRestored: 'An earlier try may have gone through. Close this to see.',
} as const

export type DataMessages = typeof EN
export const DATA = /* @__PURE__ */ defineCopy('i18n:settings-data', EN)
