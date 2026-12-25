/** Why a sheet to import from is refused, or could not be read, in both runtimes (importSourceSchema.ts). */
import { defineCopy } from './i18n/copy';

const EN = {
  url: 'Paste the link to a Google Sheet. It starts with https://docs.google.com/spreadsheets/d/.',
  // A link from Publish to web (/d/e/2PACX-...): neither runtime can fetch one.
  published:
    'A "Publish to web" link can\'t be read. In Google Sheets, choose Share, set General access to "Anyone with the link", and paste that link instead.',
  // The answer for a sheet neither runtime could read: how to share it, or to bring it in as a file.
  sheetUnreadable:
    'Couldn\'t read that sheet. In Google Sheets, choose Share, set General access to "Anyone with the link", and paste that link instead. Or download the sheet as CSV and use the File Upload tab.',
  // A sheet that was read, with nothing to map.
  sheetEmpty:
    'That sheet has no header row to read. Check the link points at the tab with your transactions.',
  label: 'Give the source a name as text, or leave it blank.',
  labelLength: 'Keep the name to 200 characters or fewer.',
  kind: 'Choose google_sheet, google_drive_folder or bank_aggregator.',
  schedule: 'Choose manual, on_open or daily.',
  config:
    'Send the settings as an object, like {"url": "https://docs.google.com/spreadsheets/d/..."}.',
  account: 'Choose an account from the list, or leave it blank.',
  notFound: 'Source not found',
} as const;

export type ImportSourceMessages = typeof EN;
export const IMPORT_SOURCE_MESSAGES = /* @__PURE__ */ defineCopy('i18n:import-source', EN);
