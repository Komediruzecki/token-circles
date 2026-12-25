/**
 * Kind and "Needed every month" in the Categories dialog, run against the real local-first router
 * on fake-indexeddb.
 *
 * The dialog shows what is stored and what the app makes of it. Kind's first choice is "no kind
 * stored", labelled with the kind the app then goes by (the name's guess, or the parent's), and
 * "Needed every month" follows the kind shown, or that guess, until the person changes it. A save
 * stores what the person chose and nothing else, and reopening shows what was saved. An edit sends
 * a kind or a choice only when the person changed it.
 *
 * Runs the Categories page that ships, with its dialog (categoriesRedesign/CategoryDialog.tsx).
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { CATEGORY_COLORS } from '../../../../shared/categoryColors'
import { essentialOf } from '../../../../shared/guidance/kinds'
import { answer, asked, shownOf, type, valueOf } from '../../components/lineForm/testing'
import { setPage } from '../../core/appStore'
import { pageAdds } from '../../core/pageAddsRegistry'
import { getDB } from '../../core/storage/idb'
import { removeToast, toasts } from '../../core/toastStore'
import type { Component } from 'solid-js'

/** A colour to pick in the form. */
const [, , PICKED] = CATEGORY_COLORS

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  // Paid here: the page and the router are heavy imports for a loaded machine.
  await Promise.all([
    import('../categoriesRedesign/CategoriesRedesign'),
    import('../../core/storage/localApiRouter'),
  ])
}, 120_000)

const FOOD = {
  id: 1,
  profile_id: 1,
  name: 'Food',
  type: 'expense',
  color: '#59d2a2',
  icon: 'tag',
  parent_id: null,
  tax_deductible: false,
  created_at: '2026-01-01T00:00:00.000Z',
}

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('finance_storage_mode', 'serverless')
  localStorage.setItem('currentProfileId', '1')
  const db = await getDB()
  for (const store of Array.from(db.objectStoreNames)) await db.clear(store)
  await db.add('profiles', { id: 1, name: 'Me', created_at: '2026-01-01T00:00:00.000Z' })
  await db.add('categories', FOOD)
  await db.add('categories', { ...FOOD, id: 2, name: 'Bakery', parent_id: 1 })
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

async function mount(page: 'categories', module: string): Promise<void> {
  setPage(page)
  const { default: Page } = (await import(/* @vite-ignore */ module)) as { default: Component }
  dispose = render(() => <Page />, host)
}

async function clickWhenThere(find: () => HTMLElement | null | undefined): Promise<void> {
  let el: HTMLElement | null | undefined
  await vi.waitFor(() => {
    el = find()
    expect(el).toBeTruthy()
  })
  el!.click()
}

const addCategory = async () => {
  await vi.waitFor(() => {
    expect(pageAdds('categories').some((a) => a.testId === 'add-category-btn')).toBe(true)
  })
  pageAdds('categories')
    .find((a) => a.testId === 'add-category-btn')!
    .run()
}

/** Opens the edit dialog of the category called `name`. */
async function editCategory(name: string): Promise<void> {
  await clickWhenThere(() => {
    const card = Array.from(host.querySelectorAll<HTMLElement>('[data-test-id="category-name"]'))
      .find((el) => el.textContent?.trim() === name)
      ?.closest<HTMLElement>('[data-test-id="category-card"]')
    return card?.querySelector<HTMLElement>('[data-test-id="edit-category-btn"]')
  })
}

const nameField = () => asked(host, 'Name') as HTMLInputElement
const kindQuestion = () => host.querySelector<HTMLElement>('[data-test-id="category-kind"]')
/** The kind picked, or '' while the app goes by its guess. */
const kind = () => valueOf(kindQuestion()!)
/** What the question of the kind is answered with, in words. */
const kindShown = () => shownOf(kindQuestion()!)
const neededSwitch = () => host.querySelector<HTMLElement>('[data-test-id="category-essential"]')
const needed = () => valueOf(neededSwitch()!) === 'true'

function save(): void {
  nameField().closest('form')!.querySelector<HTMLButtonElement>('button[type="submit"]')!.click()
}

async function stored(name: string): Promise<Record<string, unknown> | undefined> {
  const rows = (await (await getDB()).getAll('categories')) as Record<string, unknown>[]
  return rows.find((row) => row.name === name)
}

/** The kind and choice stored for `name`: a row from before kinds holds neither key. */
async function choice(name: string): Promise<{ kind: unknown; essential: unknown }> {
  const row = await stored(name)
  expect(row, `no category called ${name}`).toBeDefined()
  return { kind: row?.kind ?? null, essential: row?.essential ?? null }
}

describe('the Categories dialog', () => {
  it('says the kind the name gives as it is typed, and ticks what that kind needs', async () => {
    await mount('categories', '../categoriesRedesign/CategoriesRedesign')
    await addCategory()

    type(nameField(), 'Restaurant')
    expect(kind()).toBe('')
    expect(kindShown()).toBe('Eating out, from its name')
    expect(needed()).toBe(false)

    type(nameField(), 'Rent')
    expect(kindShown()).toBe('Housing, from its name')
    expect(needed()).toBe(true)

    // A name that gives no kind counts as needed every month. The Kind field says only that there
    // is none yet: the words under the box say why it is ticked, once.
    type(nameField(), 'Market')
    expect(kindShown()).toBe('None yet')
    expect(needed()).toBe(true)
    const saying = [kindShown(), kindHelp(), guessLine()].filter((words) =>
      words?.toLowerCase().includes('needed every month')
    )
    expect(saying).toEqual([
      "On while it has no kind. Turn it off if this one isn't needed every month.",
    ])
  })

  it('stores a guess left alone as no choice, so the app keeps going by the name', async () => {
    await mount('categories', '../categoriesRedesign/CategoriesRedesign')
    await addCategory()
    type(nameField(), 'Rent')
    save()

    await vi.waitFor(async () => {
      expect(await choice('Rent')).toEqual({ kind: null, essential: null })
    })
  })

  it('stores the kind picked, and a box the person changed', async () => {
    await mount('categories', '../categoriesRedesign/CategoriesRedesign')
    await addCategory()
    type(nameField(), 'Market')
    expect(kind()).toBe('')
    expect(needed()).toBe(true)

    answer(host, 'Kind', 'eating_out')
    // The box follows the kind picked until it is changed itself.
    expect(needed()).toBe(false)
    answer(host, 'Kind', 'groceries')
    expect(needed()).toBe(true)
    neededSwitch()!.click()
    // Picked, the kind no longer follows the name.
    type(nameField(), 'Market stall')
    expect(kind()).toBe('groceries')
    save()

    await vi.waitFor(async () => {
      expect(await stored('Market stall')).toMatchObject({ kind: 'groceries', essential: 0 })
    })
  })

  it("opens a category with no kind at the one it goes by, its parent's if its name says none", async () => {
    await mount('categories', '../categoriesRedesign/CategoriesRedesign')
    await editCategory('Food')
    expect(kind()).toBe('')
    expect(kindShown()).toBe('Groceries, from its name')
    expect(needed()).toBe(true)
    // An edit that leaves both alone stores no choice.
    type(nameField(), 'Food and drink')
    save()
    await vi.waitFor(async () => {
      expect(await choice('Food and drink')).toEqual({ kind: null, essential: null })
    })
  })

  it("guesses a child's kind from its parent", async () => {
    await mount('categories', '../categoriesRedesign/CategoriesRedesign')
    await editCategory('Bakery')
    expect(kind()).toBe('')
    expect(kindShown()).toBe('Groceries, from its parent')
  })

  it('opens a stored kind and choice as they are, and keeps them on an edit', async () => {
    const db = await getDB()
    await db.put('categories', { ...FOOD, kind: 'eating_out', essential: 1 })
    await mount('categories', '../categoriesRedesign/CategoriesRedesign')
    await editCategory('Food')
    expect(kind()).toBe('eating_out')
    expect(needed()).toBe(true)
    // A stored kind does not follow the name.
    type(nameField(), 'Rent')
    expect(kind()).toBe('eating_out')
    save()
    await vi.waitFor(async () => {
      expect(await stored('Rent')).toMatchObject({ kind: 'eating_out', essential: 1 })
    })
  })

  it('shows neither for an income category, and clears both when one becomes income', async () => {
    const db = await getDB()
    await db.put('categories', { ...FOOD, kind: 'groceries', essential: 0 })
    await mount('categories', '../categoriesRedesign/CategoriesRedesign')
    await editCategory('Food')
    answer(host, 'Type', 'income')
    expect(kindQuestion()).toBeNull()
    expect(neededSwitch()).toBeNull()
    save()
    await vi.waitFor(async () => {
      expect(await stored('Food')).toMatchObject({ type: 'income', kind: null, essential: null })
    })
  })
})

/** What an "i" of the dialog says. */
const explained = (testId: string) =>
  host.querySelector(`[data-test-id="${testId}"]`)?.getAttribute('aria-label') ?? null
/** The Kind field's help, behind the "i" beside its label. */
const kindHelp = () => explained('category-kind-info')
/** What the "i" beside "Needed every month" says: what the box means, then why it is ticked. */
const neededDescription = () => explained('category-essential-info')
const MEANING = "Spending you'd have whatever happens, like rent or groceries."
/** The words that say why "Needed every month" is ticked or not, if there are any. */
const guessLine = () => {
  const said = neededDescription()!
  expect(said.startsWith(MEANING)).toBe(true)
  return said.slice(MEANING.length).trim() || null
}

describe('the Categories dialog says where its guesses come from', () => {
  it('says why "Needed every month" is ticked or not, following the kind', async () => {
    await mount('categories', '../categoriesRedesign/CategoriesRedesign')
    await addCategory()
    type(nameField(), 'Rent')
    expect(guessLine()).toBe(
      "On to match its kind, Housing. Turn it off if this one isn't needed every month."
    )
    expect(neededDescription()).toBe(
      "Spending you'd have whatever happens, like rent or groceries. On to match its kind, Housing. Turn it off if this one isn't needed every month."
    )
    type(nameField(), 'Restaurant')
    expect(guessLine()).toBe(
      'Off to match its kind, Eating out. Turn it on if this one is needed every month.'
    )
    type(nameField(), 'Market')
    expect(guessLine()).toBe(
      "On while it has no kind. Turn it off if this one isn't needed every month."
    )
    // The kind picked is the one named.
    answer(host, 'Kind', 'eating_out')
    expect(guessLine()).toBe(
      'Off to match its kind, Eating out. Turn it on if this one is needed every month.'
    )
  })

  it('drops the line once the box is changed, and for a stored choice', async () => {
    await mount('categories', '../categoriesRedesign/CategoriesRedesign')
    await addCategory()
    type(nameField(), 'Rent')
    expect(guessLine()).not.toBeNull()
    neededSwitch()!.click()
    expect(guessLine()).toBeNull()
    expect(neededDescription()).toBe(
      "Spending you'd have whatever happens, like rent or groceries."
    )
    // A kind picked after that leaves the box, and the line, as they are.
    answer(host, 'Kind', 'groceries')
    expect(needed()).toBe(false)
    expect(guessLine()).toBeNull()
    dispose?.()

    const db = await getDB()
    await db.put('categories', { ...FOOD, kind: null, essential: 0 })
    await mount('categories', '../categoriesRedesign/CategoriesRedesign')
    await editCategory('Food')
    expect(needed()).toBe(false)
    expect(guessLine()).toBeNull()
  })

  it('shows the line for a stored kind with no stored choice', async () => {
    const db = await getDB()
    await db.put('categories', { ...FOOD, kind: 'eating_out' })
    await mount('categories', '../categoriesRedesign/CategoriesRedesign')
    await editCategory('Food')
    expect(guessLine()).toBe(
      'Off to match its kind, Eating out. Turn it on if this one is needed every month.'
    )
  })

  it("says where the Kind field's empty choice comes from", async () => {
    await mount('categories', '../categoriesRedesign/CategoriesRedesign')
    await addCategory()
    type(nameField(), 'Rent')
    expect(kindHelp()).toBe(
      "What this category holds. Until you pick one, it's guessed from the name."
    )
    type(nameField(), 'Market')
    expect(kindShown()).toBe('None yet')
    expect(kindHelp()).toBe(
      "What this category holds. The name doesn't suggest one, so pick the closest."
    )
    answer(host, 'Kind', 'housing')
    expect(kindHelp()).toBe('What this category holds.')
    dispose?.()

    await mount('categories', '../categoriesRedesign/CategoriesRedesign')
    await editCategory('Bakery')
    expect(kindShown()).toBe('Groceries, from its parent')
    expect(kindHelp()).toBe(
      'What this category holds. Until you pick one, it follows the parent category.'
    )
  })
})

describe('what the Categories dialog shows is what it stores', () => {
  /** What the app makes of `name` as stored: the kind it goes by and the box (essentialOf). */
  async function readBack(name: string) {
    const row = await stored(name)
    expect(row, `no category called ${name}`).toBeDefined()
    return essentialOf({ ...row, type: 'expense' })
  }

  it('saves a name the guess goes by as no kind, and reopens it as it was shown', async () => {
    await mount('categories', '../categoriesRedesign/CategoriesRedesign')
    await addCategory()
    type(nameField(), 'Coffee beans')
    // Picking a kind and then the guess again: the box follows each.
    answer(host, 'Kind', 'housing')
    expect(needed()).toBe(true)
    answer(host, 'Kind', '')
    expect(kindShown()).toBe('Eating out, from its name')
    expect(needed()).toBe(false)
    save()
    await vi.waitFor(async () => {
      expect(await choice('Coffee beans')).toEqual({ kind: null, essential: null })
    })
    expect(await readBack('Coffee beans')).toMatchObject({ kind: 'eating_out', essential: false })

    await editCategory('Coffee beans')
    expect(kindShown()).toBe('Eating out, from its name')
    expect(needed()).toBe(false)
  })

  it('stores a box the person ticked with no kind, and reopens it ticked', async () => {
    await mount('categories', '../categoriesRedesign/CategoriesRedesign')
    await addCategory()
    type(nameField(), 'Coffee beans')
    neededSwitch()!.click()
    save()
    await vi.waitFor(async () => {
      expect(await choice('Coffee beans')).toEqual({ kind: null, essential: 1 })
    })
    expect(await readBack('Coffee beans')).toMatchObject({ essential: true, via: 'chosen' })
    await editCategory('Coffee beans')
    expect(kind()).toBe('')
    expect(needed()).toBe(true)
  })

  it('on an edit, stores a box changed back to how it opened when the new kind says otherwise', async () => {
    const db = await getDB()
    await db.put('categories', { ...FOOD, name: 'Coffee' })
    await mount('categories', '../categoriesRedesign/CategoriesRedesign')
    await editCategory('Coffee')
    expect(needed()).toBe(false)
    // Housing ticks the box; unticked, it is as it opened, but Housing alone would read ticked.
    answer(host, 'Kind', 'housing')
    expect(needed()).toBe(true)
    neededSwitch()!.click()
    save()
    await vi.waitFor(async () => {
      expect(await choice('Coffee')).toEqual({ kind: 'housing', essential: 0 })
    })
    await editCategory('Coffee')
    expect(kind()).toBe('housing')
    expect(needed()).toBe(false)
  })
})

describe('an edit', () => {
  it('keeps a kind only a later build knows, and the choice, when it changes the colour', async () => {
    const db = await getDB()
    await db.put('categories', { ...FOOD, kind: 'pets', essential: 1 })
    await mount('categories', '../categoriesRedesign/CategoriesRedesign')
    await editCategory('Food')
    // This build goes by the name's guess for a kind it does not know.
    expect(kind()).toBe('')
    expect(needed()).toBe(true)
    answer(host, 'Color', PICKED.color)
    save()
    await vi.waitFor(async () => {
      expect(await stored('Food')).toMatchObject({
        color: PICKED.color,
        kind: 'pets',
        essential: 1,
      })
    })
  })
})
