import { IMPORT_PREVIEW } from './importPreview.messages'

/** What is said of one row, by its number in the file or the sheet and its own date and words. */
export const rowLine = (n: number, label: string | undefined, reason: string): string =>
  label ? IMPORT_PREVIEW.rowNamedSays({ n, label, reason }) : IMPORT_PREVIEW.rowSays({ n, reason })
