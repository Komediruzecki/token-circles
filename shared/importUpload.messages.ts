/** Why a file to import is refused, at the form's `file` field, in both runtimes (importUpload.ts). */
import { defineCopy } from './i18n/copy';

const EN = {
  file: 'Choose a CSV or Excel file to upload.',
  tooLarge: 'That file is over 10 MB. Split it into smaller files and upload each one.',
  noSheets: 'That spreadsheet has no sheets. Choose another file.',
  unreadable: "That file couldn't be read. Upload a CSV or Excel file.",
  empty: 'That file has no rows to import. Choose a file with its column names in the first row.',
  emptySheet: 'That sheet has no rows to import. Choose another sheet.',
  tooSlow:
    'That file took too long to read. Upload it as a CSV file, or split it into smaller files.',
} as const;

export type ImportUploadMessages = typeof EN;
export const IMPORT_UPLOAD_MESSAGES = /* @__PURE__ */ defineCopy('i18n:import-upload', EN);
