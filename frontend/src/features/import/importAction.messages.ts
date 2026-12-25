/** What the button that imports says, on every screen that has one (importAction.ts). */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  selected: 'Import selected rows',
  counting: 'Counting new rows',
  rows: plural({ one: 'Import {n} new row', other: 'Import {n} new rows' }),
  // {changed} is how many transactions change with them.
  rowsAndUpdate: plural({
    one: 'Import {n} new row, update {changed}',
    other: 'Import {n} new rows, update {changed}',
  }),
  update: plural({ one: 'Update {n} transaction', other: 'Update {n} transactions' }),
  noNewRows: 'Import (no new rows)',
  nothing: 'Nothing new to import',
} as const

export type ImportActionMessages = typeof EN
export const IMPORT_ACTION = /* @__PURE__ */ defineCopy('i18n:import-action', EN)
