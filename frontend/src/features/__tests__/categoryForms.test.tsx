/**
 * The Categories page's dialog (categoriesRedesign/CategoryDialog.tsx), run against the real
 * local-first router on fake-indexeddb. A category made from the bill form is in billDialog.test.tsx.
 *
 * A refused save was answered by a toast saying the save failed, with the dialog still open and
 * nothing in it marked. On local-first a blank icon was refused outright,
 * so "Failed to save category" was all anyone saw (fixed on #599). An empty name was worse in a
 * different way: the browser's own bubble, in the browser's words.
 *
 * Now the dialog checks the values with the rules both runtimes run, marks the field in its own
 * words, and puts a server's reason (a name already taken) under the same field. No failure toast.
 *
 * The dialog that edits (Categories) checks only what an edit changes, as both runtimes do, so a
 * category saved under older rules can still be edited.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { CATEGORY_COLORS } from '../../../../shared/categoryColors'
import { iconFromUserValue } from '../../components/CategoryIcon'
import {
  answer,
  asked,
  choicesOf,
  give,
  saidOf,
  shownOf,
  type,
  valueOf,
} from '../../components/lineForm/testing'
import * as api from '../../core/api'
import { setPage } from '../../core/appStore'
import { pageAdds } from '../../core/pageAddsRegistry'
import { getDB } from '../../core/storage/idb'
import { removeToast, toasts } from '../../core/toastStore'
import type { Component } from 'solid-js'

/** A colour to pick in the form. */
const [, , PICKED] = CATEGORY_COLORS

interface Surface {
  page: Parameters<typeof setPage>[0]
  module: string
  /** Opens the category dialog from wherever this page offers it. */
  open: () => Promise<void>
  /** Opens it again after it was cancelled, from where the page leaves the person. */
  reopen: () => Promise<void>
  /** Opens the dialog to edit the one category on the page, where this page offers that. */
  edit?: () => Promise<void>
}

let host: HTMLDivElement
let dispose: (() => void) | undefined

async function clickWhenThere(find: () => HTMLElement | null | undefined): Promise<void> {
  let el: HTMLElement | null | undefined
  await vi.waitFor(() => {
    el = find()
    expect(el).toBeTruthy()
  })
  el!.click()
}

const runPageAdd = async (page: 'categories', testId: string) => {
  await vi.waitFor(() => {
    expect(pageAdds(page).some((a) => a.testId === testId)).toBe(true)
  })
  pageAdds(page)
    .find((a) => a.testId === testId)!
    .run()
}

const openCategories = () => runPageAdd('categories', 'add-category-btn')

const SURFACES: Surface[] = [
  {
    page: 'categories',
    module: '../categoriesRedesign/CategoriesRedesign',
    open: openCategories,
    reopen: openCategories,
    edit: () =>
      clickWhenThere(() => host.querySelector<HTMLElement>('[data-test-id="edit-category-btn"]')),
  },
]

beforeAll(async () => {
  // Paid here, not inside the first test's waitFor: the pages and the router `apiFetch` loads on
  // the first request are heavy imports, and a loaded machine made them outlast a timeout.
  await Promise.all([
    ...SURFACES.map((s) => import(/* @vite-ignore */ s.module)),
    import('../../core/storage/localApiRouter'),
  ])
}, 120_000)

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Me', created_at: '2026-01-01T00:00:00.000Z' })
  await db.add('categories', {
    id: 1,
    profile_id: 1,
    name: 'Groceries',
    type: 'expense',
    color: '#59d2a2',
    icon: 'cart',
    parent_id: null,
    tax_deductible: false,
    created_at: '2026-01-01T00:00:00.000Z',
  })
  for (const toast of toasts()) removeToast(toast.id)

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

async function mount(surface: Surface, open = surface.open): Promise<void> {
  setPage(surface.page)
  const { default: Page } = (await import(/* @vite-ignore */ surface.module)) as {
    default: Component
  }
  dispose = render(() => <Page />, host)
  await open()
}

/** The category dialog's name field, found by what it asks, as a person would. */
const nameField = () => asked(host, 'Name') as HTMLInputElement

const dialogForm = () => nameField().closest('form')!
const dialogOpen = () => host.querySelector('[data-test-id="category-modal"]') !== null

function submitDialog(): void {
  dialogForm().querySelector<HTMLButtonElement>('button[type="submit"]')!.click()
}

const storedNames = async (): Promise<string[]> =>
  ((await (await getDB()).getAll('categories')) as { name: string }[]).map((c) => c.name).sort()

const errorToasts = () => toasts().filter((t) => t.type === 'error')
const successToasts = () =>
  toasts()
    .filter((t) => t.type === 'success')
    .map((t) => t.message)

const settle = () => new Promise((resolve) => setTimeout(resolve, 50))

describe.each(SURFACES)('the category dialog on $page', (surface) => {
  it('marks an empty name in its own words, focuses it, and sends nothing', async () => {
    await mount(surface)

    submitDialog()
    await settle()

    const name = nameField()
    expect(name.getAttribute('aria-invalid')).toBe('true')
    expect(saidOf(name)).toContain('Give the category a name.')
    expect(document.activeElement).toBe(name)
    expect(await storedNames()).toEqual(['Groceries'])
    expect(errorToasts()).toEqual([])
  })

  it('lets the message go as soon as the name is typed', async () => {
    await mount(surface)
    submitDialog()
    await settle()

    type(nameField(), 'C')

    expect(nameField().getAttribute('aria-invalid')).toBeNull()
    expect(saidOf(nameField())).not.toContain('Give the category a name.')
  })

  it('puts a taken name under the name field, in the words the router answered with', async () => {
    await mount(surface)

    type(nameField(), ' groceries ')
    submitDialog()

    await vi.waitFor(() => {
      expect(nameField().getAttribute('aria-invalid')).toBe('true')
    })
    expect(saidOf(nameField())).toContain(
      'You already have a category called "Groceries". Choose another name.'
    )
    expect(await storedNames()).toEqual(['Groceries'])
    expect(errorToasts()).toEqual([])
  })

  it('saves a category with no icon picked, stored with the default icon', async () => {
    await mount(surface)

    type(nameField(), 'Coffee')
    submitDialog()

    await vi.waitFor(async () => {
      expect(await storedNames()).toEqual(['Coffee', 'Groceries'])
    })
    const rows = (await (await getDB()).getAll('categories')) as { name: string; icon: string }[]
    expect(rows.find((r) => r.name === 'Coffee')?.icon).toBe('tag')
    await vi.waitFor(() => {
      expect(dialogOpen()).toBe(false)
    })
    expect(errorToasts()).toEqual([])
    expect(successToasts()).toEqual(['Added "Coffee" to your categories.'])
  })
})

// Save, then Cancel while the save is out, then open the dialog again for another category. The
// first save landing used to close the second dialog, and what was typed in it went with it.
describe.each(SURFACES)(
  'a save that lands after the dialog was opened again, on $page',
  (surface) => {
    it('leaves the dialog open now alone, with what is being typed in it', async () => {
      let land!: () => void
      const held = new Promise<void>((resolve) => {
        land = resolve
      })
      const post = api.apiPost
      vi.spyOn(api, 'apiPost').mockImplementation(async (url, body, options) => {
        await held
        return post(url, body, options)
      })
      await mount(surface)
      type(nameField(), 'Coffee')
      submitDialog()
      await settle()
      Array.from(dialogForm().querySelectorAll('button'))
        .find((b) => b.textContent?.trim() === 'Cancel')!
        .click()
      await vi.waitFor(() => {
        expect(dialogOpen()).toBe(false)
      })
      await surface.reopen()
      type(nameField(), 'Tea')

      land()
      await vi.waitFor(async () => {
        expect(await storedNames()).toContain('Coffee')
      })
      await settle()

      expect(dialogOpen()).toBe(true)
      expect(nameField().value).toBe('Tea')
      expect(dialogForm().getAttribute('aria-busy')).toBeNull()
      // Cancelling did not stop the save, so the toast says it happened: otherwise Coffee turns up
      // in the list with nothing to say why.
      expect(successToasts()).toEqual(['Added "Coffee" to your categories.'])
    })
  }
)

// A name over 100 characters and a 3-digit color: both refused on a new category, both stored by
// older versions. The edit dialog sends every field it shows back on each save.
const LONG_NAME = 'Allotment '.repeat(12).trim()

describe.each(SURFACES.filter((s) => s.edit))('editing on $page', (surface) => {
  beforeEach(async () => {
    const db = await getDB()
    await db.clear('categories')
    await db.add('categories', {
      id: 2,
      profile_id: 1,
      name: LONG_NAME,
      type: 'expense',
      color: '#fff',
      icon: 'tag',
      parent_id: null,
      tax_deductible: false,
      created_at: '2026-01-01T00:00:00.000Z',
    })
  })

  it('saves a category kept under older rules, checking only what changed', async () => {
    await mount(surface, surface.edit)
    await vi.waitFor(() => {
      expect(nameField().value).toBe(LONG_NAME)
    })

    answer(host, 'Icon', 'tool')
    submitDialog()

    await vi.waitFor(async () => {
      expect(await (await getDB()).get('categories', 2)).toMatchObject({
        name: LONG_NAME,
        color: '#fff',
        icon: 'tool',
      })
    })
    await vi.waitFor(() => {
      expect(dialogOpen()).toBe(false)
    })
    expect(errorToasts()).toEqual([])
    expect(successToasts()).toEqual([`Saved your changes to "${LONG_NAME}".`])
  })

  it('still marks a name the edit blanks', async () => {
    await mount(surface, surface.edit)
    await vi.waitFor(() => {
      expect(nameField().value).toBe(LONG_NAME)
    })

    type(nameField(), ' ')
    submitDialog()
    await settle()

    expect(nameField().getAttribute('aria-invalid')).toBe('true')
    expect(saidOf(nameField())).toContain('Give the category a name.')
    expect(((await (await getDB()).get('categories', 2)) as { name: string }).name).toBe(LONG_NAME)
  })

  // Older versions stored a name as typed. The dialog sent it back trimmed, which made it a
  // change to check: a color-only edit had a long name with a trailing space refused for its
  // length, and a name of spaces refused as blank.
  it.each([
    ['a name over 100 characters with a trailing space', `${LONG_NAME} `, LONG_NAME],
    ['a name of nothing but spaces', '   ', ''],
  ])('saves a color-only edit of %s, sending the name back as it came', async (_, name, shown) => {
    const db = await getDB()
    await db.put('categories', { ...(await db.get('categories', 2)), name })
    const put = vi.spyOn(api, 'apiPut')
    await mount(surface, surface.edit)
    await vi.waitFor(() => {
      expect(nameField().value).toBe(name)
    })

    answer(host, 'Color', PICKED.color)
    submitDialog()

    await vi.waitFor(async () => {
      expect(await (await getDB()).get('categories', 2)).toMatchObject({
        name,
        color: PICKED.color,
      })
    })
    expect(put).toHaveBeenCalledWith('/api/categories/2', expect.objectContaining({ name }), {
      profileId: 1,
    })
    await vi.waitFor(() => {
      expect(dialogOpen()).toBe(false)
    })
    expect(errorToasts()).toEqual([])
    expect(successToasts()).toEqual([
      shown ? `Saved your changes to "${shown}".` : 'Saved your changes.',
    ])
  })
})

describe('what follows the name, and what is picked', () => {
  const saved = async (name: string) =>
    ((await (await getDB()).getAll('categories')) as Record<string, unknown>[]).find(
      (row) => row.name === name
    )
  /** What is drawn in the circle of a question. */
  const mark = (question: string) =>
    asked(host, question)
      .closest('[data-line]')!
      .querySelector('[data-mark] path')!
      .getAttribute('d')

  it('draws the icon the name says, until one is picked', async () => {
    await mount(SURFACES[0]!)
    type(nameField(), 'Gym')
    expect(mark('Icon')).toBe(iconFromUserValue('dumbbell')!.path)
    expect(shownOf(asked(host, 'Icon'))).toBe('From its name')
    type(nameField(), 'Travel')
    expect(mark('Icon')).toBe(iconFromUserValue('plane')!.path)

    answer(host, 'Icon', 'moon')
    type(nameField(), 'Hotels')
    expect(mark('Icon')).toBe(iconFromUserValue('moon')!.path)
    expect(shownOf(asked(host, 'Icon'))).toBe('Moon')
    submitDialog()
    await vi.waitFor(async () => {
      expect(await saved('Hotels')).toMatchObject({ icon: 'moon' })
    })
  })

  it('says the color picked, and offers an older one it has already', async () => {
    const db = await getDB()
    await db.put('categories', { ...(await db.get('categories', 1)), color: '#AB3377' })
    await mount(SURFACES[0]!, SURFACES[0]!.edit)
    await vi.waitFor(() => {
      expect(dialogOpen()).toBe(true)
    })
    const color = asked(host, 'Color')
    expect(shownOf(color)).toBe('The one it has')
    expect(choicesOf(color).map(({ label }) => label)).toEqual([
      ...['No color', 'The one it has', 'Rose', 'Amber', 'Sage', 'Blue', 'Violet'],
    ])
    give(color, PICKED.color)
    expect(shownOf(color)).toBe(PICKED.name)
  })

  it('leaves a color the app gave it as it is, and says it has none', async () => {
    await mount(SURFACES[0]!, SURFACES[0]!.edit)
    await vi.waitFor(() => {
      expect(dialogOpen()).toBe(true)
    })
    // '#22c55e' is one the app once gave to a starter category.
    expect(shownOf(asked(host, 'Color'))).toBe('The one it has')
    const db = await getDB()
    await db.put('categories', { ...(await db.get('categories', 1)), color: '#22c55e' })
    host
      .querySelector<HTMLElement>('[data-test-id="category-modal"] [aria-label^="Close"]')!
      .click()
    dispose?.()
    await mount(SURFACES[0]!, SURFACES[0]!.edit)
    await vi.waitFor(() => {
      expect(shownOf(asked(host, 'Color'))).toBe('No color')
    })
    answer(host, 'Icon', 'gift')
    submitDialog()
    await vi.waitFor(async () => {
      expect(await saved('Groceries')).toMatchObject({ icon: 'gift', color: '#22c55e' })
    })
  })

  it('asks nothing about totals of one that holds money lent or borrowed', async () => {
    await mount(SURFACES[0]!)
    const byId = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
    byId('line-add-holds_loans')!.click()
    expect(valueOf(byId('category-holds-loans')!)).toBe('true')
    expect(byId('line-add-exclude_from_totals')).toBeNull()
    expect(byId('category-exclude-from-totals')).toBeNull()
    // Turned off again, what it did to the totals is there to see.
    byId('category-holds-loans')!.click()
    expect(valueOf(byId('category-exclude-from-totals')!)).toBe('true')
  })
})

describe('the category card on Categories', () => {
  it('names its edit button for the category it edits', async () => {
    await mount(SURFACES[0], async () => {})
    let edit: HTMLElement | null = null
    await vi.waitFor(() => {
      edit = host.querySelector<HTMLElement>('[data-test-id="edit-category-btn"]')
      expect(edit).toBeTruthy()
    })
    // An icon-only button: without a name a screen reader announces just "button".
    expect(edit!.getAttribute('aria-label')).toBe('Edit Groceries')
  })
})
