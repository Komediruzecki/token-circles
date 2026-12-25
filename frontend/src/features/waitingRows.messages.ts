/**
 * The rows waiting at a balance check, and what is done with them (WaitingRows.tsx). The question over them
 * is in shared/checkedPeriod.messages.ts, what an import or a skip did in core/checkedPeriod.messages.ts.
 */
import { defineCopy, plural } from '../../../shared/i18n/copy'

const EN = {
  // Money moved between two accounts.
  route: '{from} to {to}',
  noDescription: 'No description',

  // {row} is what the row is called, {day} its day: said of one row's button.
  importAnyway: 'Import anyway',
  importAnywayOf: 'Import anyway: {row}, {day}',
  skip: 'Skip',
  skipOf: 'Skip: {row}, {day}',
  working: 'Working…',
  importAll: 'Import all anyway',
  skipAll: 'Skip all',
  importCounted: plural({ one: 'Import {n} row', other: 'Import {n} rows' }),

  // A row that looks like one the app has.
  alreadyIn: 'Already in: {row}, {day}',
  same: 'Same payment',
  sameOf: 'Same payment: {row}, {day}',
  another: 'Another payment',
  anotherOf: 'Another payment: {row}, {day}',

  // The answers beside the two figures.
  anotherAmount: 'Another amount',
  cashNow: 'Cash now',
  bankNow: "Your bank's balance now",

  imported: 'Imported the rows.',
  notImported: "Couldn't import the rows. Nothing changed.",
  skipped: 'Skipped the rows.',
  notSkipped: "Couldn't skip the rows. Nothing changed.",
  todayMatches: "Today's balance saved. It matches the app's count.",
  todayDiffers: "Today's balance saved. Difference {amount}.",
  // {why} is why it wasn't, in the words of what refused it, or the ones after this.
  todayNotSaved: "The rows are in. Today's balance isn't saved: {why}",
  notSent: "it couldn't be sent.",
} as const

export type WaitingRowsMessages = typeof EN
export const WAITING_ROWS = /* @__PURE__ */ defineCopy('i18n:waiting-rows', EN)
