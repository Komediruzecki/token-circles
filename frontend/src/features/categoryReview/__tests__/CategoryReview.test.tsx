/**
 * The category review on a phone's layout: the list, its sheet and Go through over one state. The
 * wide layout's panel and keys are in tests/category-review.spec.ts, which can measure a page.
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CategoryReview } from '../CategoryReview'
import { createCategoryReview } from '../review'
import type { CategoryOffer, RowFiling } from '../../../../../shared/filing/planFiling'
import type { CategoryReviewState } from '../review'

const CATEGORIES = [
  { id: 1, name: 'Eating out', type: 'expense' },
  { id: 2, name: 'Shopping', type: 'expense' },
  { id: 3, name: 'Company', type: 'income' },
]
const offer = (id: number): CategoryOffer => ({
  category: { id, name: CATEGORIES[id - 1]!.name },
  reason: { by: 'keyword', keyword: 'zorblatt', own: false, rows: 0, right: 0 },
})
const row = (index: number, payee: string, more: Partial<RowFiling> = {}): RowFiling => ({
  index,
  type: 'expense',
  date: '2026-11-05',
  description: `POS ${payee.toUpperCase()} 0042`,
  amount: 12.5,
  currency: 'EUR',
  account: 'Everyday',
  payeeKey: `expense|${payee.toLowerCase()}`,
  payee,
  given: null,
  filed: null,
  offers: [],
  ready: false,
  ...more,
})
const ROWS = [
  row(0, 'Zorblatt', { offers: [offer(1)], ready: true }),
  row(1, 'Plumbus', { offers: [offer(2)], ready: true }),
  row(2, 'Quimby', { offers: [offer(1), offer(2)] }),
  row(3, 'Gazorp', { given: 'Other' }),
  row(4, 'Known', { filed: offer(2), offers: [offer(2)] }),
]

const USUAL = { expense: [{ id: 2, name: 'Shopping' }], income: [] }

let host: HTMLElement
let dispose: () => void
let review: CategoryReviewState
const run = vi.fn()

/** Another answer about the rows, as the preview gets one with every tick. */
let answerAgain: (rows: RowFiling[]) => void

function show(rows: RowFiling[] = ROWS, first = false) {
  host = document.body.appendChild(document.createElement('div'))
  dispose = render(() => {
    const [given, setGiven] = createSignal(rows)
    answerAgain = setGiven
    review = createCategoryReview(given)
    return (
      <CategoryReview
        review={review}
        categories={CATEGORIES}
        usual={first ? { expense: [], income: [] } : USUAL}
        first={first}
        end={{ label: 'Import 5 new rows', disabled: false, run }}
      />
    )
  }, host)
}

beforeEach(() => {
  run.mockClear()
})
afterEach(() => {
  dispose()
  host.remove()
})

const all = (id: string) => [
  ...document.querySelectorAll<HTMLElement>(`[data-test-id="category-${id}"]`),
]
const one = (id: string) => {
  const found = all(id)
  expect(found, `one category-${id}`).toHaveLength(1)
  return found[0]!
}
const text = (id: string) => one(id).textContent?.replace(/\s+/g, ' ').trim()
const texts = (id: string, inside: ParentNode = document) =>
  [...inside.querySelectorAll(`[data-test-id="category-${id}"]`)].map((el) => el.textContent)
const payee = (name: string) =>
  [...all('review-payee'), ...all('review-likely')].find((li) => li.textContent?.includes(name))!
const inPayee = (name: string, id: string) =>
  payee(name).querySelector<HTMLElement>(`[data-test-id="category-${id}"]`)!
const picks = () => Object.fromEntries(review.byRow())
it('keeps every card, and the focus in it, when the preview is read again', () => {
  show()
  const cards = [...all('review-likely'), ...all('review-payee')]
  expect(cards.length).toBeGreaterThan(2)
  const button = cards[1]!.querySelector('button')!
  button.focus()
  answerAgain(structuredClone(ROWS))
  expect([...all('review-likely'), ...all('review-payee')]).toEqual(cards)
  cards.forEach((card) => {
    expect(card.isConnected).toBe(true)
  })
  expect(document.activeElement).toBe(button)
})

const find = (value: string) => {
  const field = one('find') as HTMLInputElement
  field.value = value
  field.dispatchEvent(new InputEvent('input', { bubbles: true }))
}

describe('where the page measures', () => {
  /** jsdom has none. A browser's throws for anything but an element, as this one does. */
  const measure = (width: number) => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly told: (entries: unknown[]) => void) {}
        observe(el: unknown) {
          if (!(el instanceof Element)) throw new TypeError('parameter 1 is not of type Element')
          this.told([{ contentRect: { width } }])
        }
        disconnect() {}
      }
    )
  }
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('draws nothing, and nothing breaks, when no row needs a category', () => {
    measure(1200)
    show([])
    expect(host.innerHTML).toBe('')
  })

  it('opens a payee beside the list where there is room, with keys for its offers', () => {
    measure(1200)
    show()
    const key = (name: string) =>
      one('review').dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }))
    expect(one('panel').tagName).toBe('ASIDE')
    expect(one('panel').textContent).toContain('Zorblatt')
    key('ArrowDown')
    key('ArrowDown')
    expect(one('panel').textContent).toContain('Quimby')
    key('2')
    expect(picks()).toEqual({ 2: { id: 2 } })
    // On to the next one open, the one just filed left as it is.
    expect(one('panel').textContent).toContain('Gazorp')
    key('ArrowUp')
    key('u')
    expect(picks()).toEqual({})
  })
})

describe('the list', () => {
  it('keeps the focus on the payee once its Undo button is gone', () => {
    show()
    inPayee('Quimby', 'review-offer').click()
    const undo = one('review-undo')
    undo.focus()
    undo.click()
    expect(document.activeElement).toBe(payee('Quimby').querySelector('button'))
  })

  it('counts what is open, files on one tap and gives it back', () => {
    show()
    expect([text('review-title'), text('review-count')]).toEqual([
      'Needs a category',
      '4 payees, 4 rows',
    ])
    inPayee('Quimby', 'review-offer').click()
    expect(picks()).toEqual({ 2: { id: 1 } })
    expect(text('review-count')).toBe('3 payees, 3 rows')
    expect(text('review-done')).toContain('QuimbyEating out')
    one('review-undo').click()
    expect(picks()).toEqual({})
  })

  it('shows each likely payee’s category above the button that files them, and one undo after', () => {
    show()
    const likely = all('review-likely')
    expect(likely.map((li) => li.textContent)).toEqual([
      expect.stringMatching(/^Zorblatt.*Eating out$/),
      expect.stringMatching(/^Plumbus.*Shopping$/),
    ])
    const button = one('review-file-group')
    expect(button.textContent).toBe('File 2 payees')
    for (const li of likely) {
      expect(li.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    button.click()
    expect(picks()).toEqual({ 0: { id: 1, accepted: true }, 1: { id: 2, accepted: true } })
    expect(all('review-file-group')).toHaveLength(0)
    one('review-undo-group').click()
    expect(picks()).toEqual({})
    expect(text('review-file-group')).toBe('File 2 payees')
  })

  it('changes a likely payee’s category before the button files the rest', () => {
    show()
    inPayee('Plumbus', 'review-change').click()
    expect(picks()).toEqual({})
    all('panel-option')
      .find((option) => option.textContent === 'Eating out')!
      .click()
    expect(picks()).toEqual({ 1: { id: 1 } })
    expect(text('review-file-group')).toBe('File 1 payee')
  })

  it('has the usual categories and the bank’s text for a payee nothing is known of', () => {
    show()
    expect(texts('review-offer', payee('Gazorp'))).toEqual(['Keep Other', 'Shopping'])
    expect(payee('Gazorp').textContent).toContain('POS GAZORP 0042')
    expect(inPayee('Gazorp', 'review-all').textContent).toBe('Another category')
    inPayee('Gazorp', 'review-offer').click()
    expect(picks()).toEqual({ 3: { name: 'Other' } })
  })

  it('leaves the usual categories out where there is an offer: they would read as a second guess', () => {
    show([row(0, 'Quimby', { offers: [offer(1)] })])
    expect(texts('review-offer')).toEqual(['Eating out'])
  })

  it('reads as rows to sort on a first import, with every payee one tap from the categories', () => {
    show([row(0, 'Zorblatt'), row(1, 'Plumbus'), row(2, 'Plumbus')], true)
    expect([text('review-title'), text('review-count')]).toEqual(['2 payees to sort', '3 rows'])
    expect(texts('review-all')).toEqual(['Choose a category', 'Choose a category'])
    expect(all('review-offer')).toHaveLength(0)
  })

  it('offers the import once every row has a category', () => {
    show()
    expect(all('review-import')).toHaveLength(0)
    for (const open of [...review.open()]) review.pick(open, { id: 1 })
    expect(text('review-title')).toBe('Nothing left to sort')
    expect(all('review-go-through')).toHaveLength(0)
    one('review-import').click()
    expect(run).toHaveBeenCalledTimes(1)
  })
})

describe('the sheet', () => {
  const options = () => texts('panel-option')

  it('leads with the offers and the row’s own type, and keeps the other type reachable', async () => {
    show()
    inPayee('Quimby', 'review-all').click()
    expect(one('panel').textContent).toContain('POS QUIMBY 0042')
    // The dialog has the focus, not its field: a phone's keyboard would cover the categories.
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(one('panel'))
    })
    expect(options()).toEqual(['Eating out', 'Shopping'])
    one('panel-other-type').click()
    expect(options()).toEqual(['Eating out', 'Shopping', 'Company'])
    all('panel-option')[2]!.click()
    expect(all('panel')).toHaveLength(0)
    expect(picks()).toEqual({ 2: { id: 3 } })
  })

  it('finds a category by name, and makes one that is not there', () => {
    show()
    inPayee('Gazorp', 'review-all').click()
    find('comp')
    expect(options()).toEqual(['Company'])
    find('Pets')
    expect(options()).toEqual([])
    expect(text('new')).toBe('Add “Pets”')
    one('new').click()
    expect(picks()).toEqual({ 3: { name: 'Pets' } })
  })

  it('has New category in view from the start, for a name typed next', () => {
    show()
    inPayee('Gazorp', 'review-all').click()
    one('new').click()
    expect(document.activeElement).toBe(one('find'))
    expect((one('find') as HTMLInputElement).placeholder).toBe('Name of the new category')
    // Enter names the new one here, though what is typed is found in a category there is.
    find('Shop')
    one('find').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(picks()).toEqual({ 3: { name: 'Shop' } })
  })

  it('changes what the app filed, to another category or to none', () => {
    show()
    one('review-filed-toggle').click()
    one('review-filed-payee').querySelector('button')!.click()
    const on = all('panel-option').filter((el) => el.getAttribute('aria-pressed') === 'true')
    expect(on.map((el) => el.textContent)).toEqual(['Shopping'])
    one('panel-none').click()
    expect(picks()).toEqual({ 4: { none: true } })
    expect(text('review-filed-payee')).toContain('No category')
  })
})

describe('Go through', () => {
  const start = () => {
    one('review-go-through').click()
  }
  const press = (key: string, on = one('deck')) =>
    on.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))

  it('asks about the open payees one at a time, over the list’s own picks', () => {
    show()
    expect(text('review-go-through')).toBe('Go through 4')
    start()
    expect([text('deck-step'), text('deck-payee')]).toEqual(['1 of 4', 'Zorblatt'])
    all('deck-offer')[0]!.click()
    expect([text('deck-step'), text('deck-payee')]).toEqual(['2 of 4', 'Plumbus'])
    expect(picks()).toEqual({ 0: { id: 1 } })
    // Closed half way, the list has what was picked and starts again with the rest.
    one('deck-close').click()
    expect(all('deck')).toHaveLength(0)
    expect(text('review-go-through')).toBe('Go through 3')
  })

  it('Back undoes the last step, and Skip leaves the payee open', () => {
    show()
    start()
    expect((one('deck-back') as HTMLButtonElement).disabled).toBe(true)
    all('deck-offer')[0]!.click()
    one('deck-back').click()
    expect([text('deck-payee'), picks()]).toEqual(['Zorblatt', {}])
    one('deck-skip').click()
    expect([text('deck-payee'), picks()]).toEqual(['Plumbus', {}])
  })

  it('takes the number keys and the arrows, and leaves them to a field in use', () => {
    show()
    start()
    press('1')
    press('ArrowRight')
    press('2')
    expect(text('deck-payee')).toBe('Gazorp')
    expect(picks()).toEqual({ 0: { id: 1 }, 2: { id: 2 } })
    press('ArrowLeft')
    expect([text('deck-payee'), picks()]).toEqual(['Quimby', { 0: { id: 1 } }])
    press('9')
    press('1', one('find'))
    press('ArrowRight', one('find'))
    expect(text('deck-payee')).toBe('Quimby')
  })

  it('Escape shuts it, or a payee’s sheet, and goes no further', () => {
    // Setup's wizard listens on the page, and asked to leave setup.
    const page = vi.fn()
    document.addEventListener('keydown', page)
    show()
    start()
    press('Escape')
    expect(all('deck')).toHaveLength(0)
    inPayee('Quimby', 'review-all').click()
    press('Escape', one('panel'))
    expect(all('panel')).toHaveLength(0)
    expect(page).not.toHaveBeenCalled()
    document.removeEventListener('keydown', page)
  })

  it('Back over a skipped payee leaves it to the button: nothing was taken back', () => {
    show([
      row(0, 'Zorblatt', { offers: [offer(1)], ready: true }),
      row(1, 'Quimby', { offers: [offer(1)], ready: true }),
    ])
    start()
    one('deck-skip').click()
    one('deck-back').click()
    press('Escape')
    expect(text('review-file-group')).toBe('File 2 payees')
  })

  it('names a new category and goes on', () => {
    show()
    start()
    find('Pets')
    one('new').click()
    expect([text('deck-payee'), picks()]).toEqual(['Plumbus', { 0: { name: 'Pets' } }])
  })

  it('ends with what was skipped, or with every row filed, and the import', () => {
    show()
    start()
    for (let i = 0; i < 4; i++) one('deck-skip').click()
    expect(one('deck-end').querySelector('h2')!.textContent).toBe('4 payees skipped')
    one('deck-back').click()
    expect(text('deck-payee')).toBe('Gazorp')
    one('deck-close').click()
    start()
    for (let i = 0; i < 4; i++) (all('deck-offer')[0] ?? all('deck-option')[0])!.click()
    expect(one('deck-end').querySelector('h2')!.textContent).toBe('Nothing left to sort')
    expect(text('deck-import')).toBe('Import 5 new rows')
    one('deck-import').click()
    expect(run).toHaveBeenCalledTimes(1)
    expect(all('deck')).toHaveLength(0)
  })
})
