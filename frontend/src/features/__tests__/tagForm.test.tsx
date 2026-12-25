/**
 * The Tags page's name and colour form, run against the real local-first router on
 * fake-indexeddb.
 *
 * An empty name used to return without a word, and a refused save (a name another tag has)
 * toasted whatever the runtime said, with nothing in the form marked. Now the form checks the
 * values with the rules both runtimes run (shared/tagSchema.ts) and marks the field in their
 * words, and a name the runtime refuses is marked the same way. An edit checks only what it
 * changes, so a tag saved under older rules can still be edited.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { CATEGORY_COLORS } from '../../../../shared/categoryColors'
import { TAG_MESSAGES as M } from '../../../../shared/tagSchema'
import { asked, choicesOf, give, saidOf, shownOf, type } from '../../components/lineForm/testing'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest } from '../../core/dataVersions'
import { pageAdds } from '../../core/pageAddsRegistry'
import { getDB } from '../../core/storage/idb'
import { removeToast, toasts } from '../../core/toastStore'

const TRIP = 1
const OLD = 2 // a name over 50 characters and the colour "red", stored before the rules
const LONG_NAME = 'Weekend trips to the coast with the family '.repeat(2).trim()

type Row = Record<string, unknown>

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await Promise.all([import('../Tags'), import('../../core/storage/localApiRouter')])
}, 120_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  localStorage.setItem('localCurrency', 'EUR')
  __resetDataVersionsForTest()
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Me', created_at: '2026-01-01T00:00:00.000Z' })
  await db.put('settings', { key: 'currency', value: 'EUR' })
  await db.add('tags', { id: TRIP, profile_id: 1, name: 'Trip', color: '#22aa66' } as never)
  await db.add('tags', { id: OLD, profile_id: 1, name: LONG_NAME, color: 'red' } as never)
  for (const toast of toasts()) removeToast(toast.id)

  setProfiles([{ id: 1, name: 'Me' }] as never)
  setCurrentProfile({ id: 1, name: 'Me' } as never)
  Element.prototype.scrollIntoView = () => {}
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }))
  setPage('tags')
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function mountPage(): Promise<void> {
  const { default: Tags } = await import('../Tags')
  dispose = render(() => <Tags />, host)
  await vi.waitFor(() => {
    expect(host.querySelector(`[data-test-id="tag-card-${TRIP}"]`)).not.toBeNull()
  })
}

const form = () => host.querySelector<HTMLElement>('[data-test-id="tag-modal"]')

function button(text: string, within: HTMLElement = host): HTMLButtonElement {
  const found = Array.from(within.querySelectorAll('button')).find(
    (b) => b.textContent?.trim() === text
  )
  if (!found) throw new Error(`no ${text} button`)
  return found
}

async function openNew(): Promise<void> {
  pageAdds('tags')
    .find((a) => a.testId === 'add-tag-btn')!
    .run()
  await vi.waitFor(() => {
    expect(form()).not.toBeNull()
  })
}

async function openEdit(id: number): Promise<void> {
  const card = host.querySelector<HTMLElement>(`[data-test-id="tag-card-${id}"]`)!
  button('Edit', card).click()
  await vi.waitFor(() => {
    expect(form()).not.toBeNull()
  })
}

const name = () => asked(form()!, 'Name') as HTMLInputElement
const color = () => asked(form()!, 'Color')

function submit(): void {
  form()!.querySelector<HTMLButtonElement>('button[type="submit"]')!.click()
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 50))

async function tags(): Promise<Row[]> {
  return (await (await getDB()).getAll('tags')) as Row[]
}

const failureToasts = () =>
  toasts()
    .filter((t) => t.type === 'error' || t.type === 'warning')
    .map((t) => t.message)
const successToasts = () =>
  toasts()
    .filter((t) => t.type === 'success')
    .map((t) => t.message)

describe('creating a tag', () => {
  it('marks an empty name in its words, focuses it, and sends nothing', async () => {
    await mountPage()
    await openNew()

    submit()
    await settle()

    expect(name().getAttribute('aria-invalid')).toBe('true')
    expect(saidOf(name())).toContain(M.name)
    expect(document.activeElement).toBe(name())
    expect(await tags()).toHaveLength(2)
    expect(failureToasts()).toEqual([])
  })

  it('takes the mark away once the name is given', async () => {
    await mountPage()
    await openNew()
    submit()
    await settle()

    type(name(), 'Groceries')

    expect(name().getAttribute('aria-invalid')).toBeNull()
    expect(saidOf(name())).not.toContain(M.name)
  })

  it('marks a name another tag has in another case, as the runtime refuses it, and keeps the form open', async () => {
    await mountPage()
    await openNew()
    type(name(), 'trip')

    submit()

    const taken = 'You already have a tag called "Trip". Choose another name.'
    await vi.waitFor(() => {
      expect(saidOf(name())).toContain(taken)
    })
    expect(name().getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(name())
    expect(form()).not.toBeNull()
    expect(await tags()).toHaveLength(2)
    expect(failureToasts()).toEqual([])
  })

  it('adds a tag in the colour the form starts on, says so, closes and selects it', async () => {
    await mountPage()
    await openNew()
    type(name(), ' Groceries ')

    submit()

    await vi.waitFor(async () => {
      // Two tags already: the third of the five, the colour a tag sent without one gets.
      expect((await tags()).find((t) => t.name === 'Groceries')).toMatchObject({
        color: CATEGORY_COLORS[2].color,
      })
    })
    await vi.waitFor(() => {
      expect(form()).toBeNull()
    })
    expect(successToasts()).toEqual(['Added "Groceries" to your tags.'])
    expect(failureToasts()).toEqual([])
    await vi.waitFor(() => {
      expect(host.textContent).toContain('Rules for Groceries')
    })
  })
})

describe('the colour of a tag', () => {
  it('starts a new one on the next of the five, and says each by name', async () => {
    await mountPage()
    await openNew()
    expect(shownOf(color())).toBe('Sage')
    expect(choicesOf(color()).map(({ label }) => label)).toEqual([
      ...['Rose', 'Amber', 'Sage', 'Blue', 'Violet'],
    ])
  })

  it('offers an older one it has, and keeps it when only the name changes', async () => {
    await mountPage()
    await openEdit(TRIP)
    expect(shownOf(color())).toBe('The one it has')
    expect(choicesOf(color())).toHaveLength(6)
    type(name(), 'Holiday')
    submit()
    await vi.waitFor(async () => {
      expect(await (await getDB()).get('tags', TRIP)).toMatchObject({
        name: 'Holiday',
        color: '#22aa66',
      })
    })
  })
})

describe('editing a tag', () => {
  it('saves a new name and colour, and names it in the toast', async () => {
    await mountPage()
    await openEdit(TRIP)
    expect(name().value).toBe('Trip')
    type(name(), 'Holiday')
    give(color(), CATEGORY_COLORS[3].color)

    submit()

    await vi.waitFor(async () => {
      expect(await (await getDB()).get('tags', TRIP)).toMatchObject({
        name: 'Holiday',
        color: CATEGORY_COLORS[3].color,
      })
    })
    await vi.waitFor(() => {
      expect(form()).toBeNull()
    })
    expect(successToasts()).toEqual(['Saved your changes to "Holiday".'])
  })

  it('marks a name the edit empties, and saves nothing', async () => {
    await mountPage()
    await openEdit(TRIP)
    type(name(), '  ')

    submit()
    await settle()

    expect(saidOf(name())).toContain(M.name)
    expect(document.activeElement).toBe(name())
    expect(await (await getDB()).get('tags', TRIP)).toMatchObject({ name: 'Trip' })
    expect(failureToasts()).toEqual([])
  })

  it('recolours a tag kept under older rules, checking only what changed', async () => {
    await mountPage()
    await openEdit(OLD)
    expect(name().value).toBe(LONG_NAME)
    give(color(), CATEGORY_COLORS[1].color)

    submit()

    await vi.waitFor(async () => {
      expect(await (await getDB()).get('tags', OLD)).toMatchObject({
        name: LONG_NAME,
        color: CATEGORY_COLORS[1].color,
      })
    })
    expect(failureToasts()).toEqual([])
  })
})
