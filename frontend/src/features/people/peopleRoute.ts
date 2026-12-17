/**
 * People's addresses. A person has no page of their own: a link to one opens People with that
 * person's row open and brought into view, `#people?person=12`. The page reads `person` once and
 * takes it off the address (takeHashParam), the way `#budgets?focusCategory=12` is read, so a
 * reload or a later visit does not open the row again.
 *
 * `#people/12` was the address of the person page that is gone. It still opens the row, so a link
 * saved before this change keeps working. `#people/unnamed` is the loan rows without a person.
 */
import { hashRouteName, takeHashParam } from '../../core/hashRoute'

/** The query parameter that names the person whose row opens. */
export const PERSON_PARAM = 'person'

/** The link to a person: People, with their row open. */
export function personHref(personId: number): string {
  return `#people?${PERSON_PARAM}=${personId}`
}

export type PeopleView = 'list' | 'unnamed'

export interface PeopleAddress {
  view: PeopleView
  /** The person an old `#people/<id>` address names, or null. */
  legacyPersonId: number | null
}

/** A person id from text, or null when the text names none. */
export function personIdOf(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === '') return null
  const id = Number(raw)
  return Number.isInteger(id) && id > 0 ? id : null
}

/** Which part of People an address shows. Any other page's address reads as the list. */
export function parsePeopleHash(rawHash: string): PeopleAddress {
  const name = hashRouteName(rawHash)
  if (!name.startsWith('people/')) return { view: 'list', legacyPersonId: null }
  const rest = name.slice('people/'.length).split('/')[0]
  if (rest === 'unnamed') return { view: 'unnamed', legacyPersonId: null }
  return { view: 'list', legacyPersonId: personIdOf(rest) }
}

/**
 * The person the address asks to open, taken off the address: `?person=<id>` on `#people`, or an
 * old `#people/<id>`, which becomes `#people`. The rest of the query stays. Written with
 * history.replaceState, which fires no hashchange. Null when the address names nobody.
 */
export function takePersonFromAddress(): number | null {
  const raw = window.location.hash.replace(/^#/, '')
  const q = raw.indexOf('?')
  const route = q < 0 ? raw : raw.slice(0, q)
  const legacy = parsePeopleHash(route).legacyPersonId
  if (legacy !== null) {
    history.replaceState(history.state, '', `#people${q < 0 ? '' : raw.slice(q)}`)
  }
  const fromQuery = personIdOf(takeHashParam('people', PERSON_PARAM))
  return legacy ?? fromQuery
}
