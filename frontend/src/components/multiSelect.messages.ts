/** A filter that takes several choices (MultiSelectDropdown.tsx). Its own names come from its page. */
import { defineCopy, plural } from '../../../shared/i18n/copy'

const EN = {
  selected: plural({ one: '{n} selected', other: '{n} selected' }),
  /** {what} is what the filter is called, in small letters: "filter by account". */
  search: 'Search {what}',
  /** What the search field shows while it is empty. */
  filter: 'Filter...',
  clearSearch: 'Clear search',
  clear: 'Clear',
  noMatches: 'No matches',
  noOptions: 'No options available',
  loading: 'Loading...',
} as const

export type MultiSelectMessages = typeof EN
export const MULTI_SELECT = /* @__PURE__ */ defineCopy('i18n:multiSelect', EN)
