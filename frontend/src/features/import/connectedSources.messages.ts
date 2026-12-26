/** The saved sheets on the Import page (ConnectedSources.tsx), and the form that adds one (sheetSourceForm.ts). */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  title: 'Connected sources',
  unread: "Your saved sheets didn't load.",
  none: 'No saved sheets yet. Add a Google Sheets link to sync it with one click.',

  // Adding one.
  add: 'Add a sheet',
  link: 'Google Sheets link',
  // Not "or Publish": neither runtime can fetch a published link (shared/importSourceSchema.ts).
  info: 'Share the sheet so anyone with the link can view it. We fetch it once to remember its columns.',
  name: 'Name',
  saved: 'Saved "{name}". Sync it from here whenever you like.',
  // The same, once another profile is open.
  savedElsewhere: 'Saved "{name}".',
  notSaved: "Couldn't save the sheet. Try again.",

  // A sheet's row. {name} is what the person called it.
  neverSynced: 'never synced',
  syncedNow: 'synced just now',
  syncedMinutes: plural({ other: 'synced {n}m ago' }),
  syncedHours: plural({ other: 'synced {n}h ago' }),
  syncedDays: plural({ other: 'synced {n}d ago' }),
  synced: 'synced',
  daily: 'Daily',
  dailyAbout: 'Auto-sync this sheet once a day on the server',
  actions: 'Actions for {name}',
  sync: 'Sync',
  syncNamed: 'Sync {name}',
  syncing: 'Syncing…',
  preview: 'Preview',
  previewNamed: 'Fetch and preview {name}',
  removeNamed: 'Remove {name}',
  notRead: "Couldn't read the sheet. Try again.",
  // Why Sync opens Map columns before it imports. On a sheet that syncs daily, `dailyWaits` follows.
  check: select({
    deleted:
      'Rows from this sheet were deleted. Sync opens Map columns first, so you can check its choices before the rows come back.',
    removed:
      'This sheet was removed from your saved sheets. Sync opens Map columns first, so you can check its choices.',
  }),
  dailyWaits: 'The daily sync skips it until you import it.',

  // What a sync brought in.
  imported: plural({ other: '{n} imported' }),
  importedSkipped: plural({ other: '{n} imported · {skipped} skipped' }),
  nothingNew: plural({ other: 'Nothing new: {n} already imported' }),
  nothing: 'Nothing new to import',

  // The daily sync, switched.
  dailyOn: 'This sheet will auto-sync daily',
  dailyOff: 'Daily auto-sync turned off',
  dailyNotSet: 'Could not change the schedule',

  // Removing one.
  removeAsk: 'Remove "{name}"? This deletes only the saved link. Your imported transactions stay.',
  remove: 'Remove',
  removed: 'Source removed',
  notRemoved: 'Could not remove the source',

  // The dialog of a sheet, by its step.
  checkChoices: 'Check the choices',
  previewImport: 'Preview import',
} as const

export type ConnectedSourcesMessages = typeof EN
export const SOURCES = /* @__PURE__ */ defineCopy('i18n:connected-sources', EN)
