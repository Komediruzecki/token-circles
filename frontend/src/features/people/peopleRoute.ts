/**
 * People's addresses. A person has no page of their own: a link to one opens People with that
 * person's row open and brought into view, `#people?person=12`. The page reads `person` once and
 * takes it off the address (takeHashParam), the way `#budgets?focusCategory=12` is read, so a
 * reload or a later visit does not open the row again.
 *
 * The loan rows without a person are a row of the list too, "Not named yet", and a link opens it
 * the same way: `#people?person=unnamed` (unnamedHref).
 *
 * Two addresses of pages that are gone still work, so a link saved before keeps opening its row:
 * `#people/12`, the person page, and `#people/unnamed`, the page those loan rows had.
 */
import { hashRouteName, takeHashParam } from '../../core/hashRoute'

/** The query parameter that names the row that opens: a person's id, or `unnamed`. */
export const PERSON_PARAM = 'person'

/** The row of loan rows that name no person, "Not named yet". */
export const UNNAMED_ROW = 'unnamed'

/** A row of the list: a person, by id, or the loan rows that name nobody. */
export type PeopleRow = number | typeof UNNAMED_ROW

/** The link to a person: People, with their row open. */
export function personHref(personId: number): string {
  return `#people?${PERSON_PARAM}=${personId}`
}

/** The link to the loan rows without a person: People, with "Not named yet" open. */
export function unnamedHref(): string {
  return `#people?${PERSON_PARAM}=${UNNAMED_ROW}`
}

/** A person id from text, or null when the text names none. */
export function personIdOf(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === '') return null
  const id = Number(raw)
  return Number.isInteger(id) && id > 0 ? id : null
}

/** The row a text names: `unnamed`, or a person's id. Null when it names neither. */
export function peopleRowOf(raw: string | null | undefined): PeopleRow | null {
  return raw === UNNAMED_ROW ? UNNAMED_ROW : personIdOf(raw)
}

/**
 * The row an old address names, `#people/<id>` or `#people/unnamed`, or null. Any other address,
 * People's own included, names none.
 */
export function legacyPeopleRow(rawHash: string): PeopleRow | null {
  const name = hashRouteName(rawHash)
  if (!name.startsWith('people/')) return null
  return peopleRowOf(name.slice('people/'.length).split('/')[0])
}

/**
 * The row the address asks to open, taken off the address: `?person=<id|unnamed>` on `#people`,
 * or an old `#people/<id>` or `#people/unnamed`, which becomes `#people`. The rest of the query
 * stays. Written with history.replaceState, which fires no hashchange. Null when the address names
 * no row.
 */
export function takePersonFromAddress(): PeopleRow | null {
  const raw = window.location.hash.replace(/^#/, '')
  const q = raw.indexOf('?')
  const route = q < 0 ? raw : raw.slice(0, q)
  const legacy = legacyPeopleRow(route)
  if (legacy !== null) {
    history.replaceState(history.state, '', `#people${q < 0 ? '' : raw.slice(q)}`)
  }
  const fromQuery = peopleRowOf(takeHashParam('people', PERSON_PARAM))
  return legacy ?? fromQuery
}
