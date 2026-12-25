/** What importing or skipping the rows that wait at a balance check did (checkedPeriod.ts). */
import { defineCopy, plural } from '../../../shared/i18n/copy'

const EN = {
  nowIs: '{account} is {amount} now.',
  accountIs: 'The account is {amount} now.',

  // {done} is one of the three after it, or several with commas between them.
  did: '{done}.',
  imported: plural({ one: '{n} row imported', other: '{n} rows imported' }),
  linked: plural({
    one: '{n} row linked with its transfer',
    other: '{n} rows linked with their transfers',
  }),
  alreadyIn: plural({ one: '{n} row already in', other: '{n} rows already in' }),
  nothingImported: 'Nothing imported.',

  skipped: plural({
    one: '{n} row skipped. Later imports skip it too.',
    other: '{n} rows skipped. Later imports skip them too.',
  }),
  nothingSkipped: 'Nothing skipped.',

  // {why} is a sentence: why the first of them was not taken.
  stillWait: plural({ one: '{n} row still waits: {why}', other: '{n} rows still wait: {why}' }),

  kept: 'Not imported. Your balance check stays as it was.',
} as const

export type WaitingOutcomeMessages = typeof EN
export const WAITING_OUTCOMES = /* @__PURE__ */ defineCopy('i18n:waiting-outcomes', EN)
