/**
 * A home's or a car's worth, and the values it had before (PropertyValue.tsx). {day} is a day with its
 * year: 30 Nov 2026.
 */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  title: 'Update value',
  loading: 'Loading the values…',
  didNotLoad: "Couldn't load its values.",
  now: 'Worth now',
  values: 'Values',

  worth: 'Worth',
  on: 'Valued on',
  enterWorth: "Enter what it's worth, like 230000.",
  enterDay: 'Enter the day of this value.',
  dayAhead: 'Choose today or an earlier day.',
  saved: 'Saved its worth on {day}.',
  notSaved: "Couldn't save the value.",

  // The three dots of one value.
  moreFor: 'More actions for {day}',
  delete: 'Delete',
  deleteQuestion: 'Delete its worth on {day}?',
  deleted: 'Deleted its worth on {day}.',
  notDeleted: "Couldn't delete the value.",
} as const

export type PropertyValueMessages = typeof EN
export const PROPERTY_VALUE = /* @__PURE__ */ defineCopy('i18n:property-value', EN)
