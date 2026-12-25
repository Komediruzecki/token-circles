import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BILL_MESSAGES } from '../../../../shared/billSchema'
import { ApiError } from '../../core/apiError'
import { showCurrency } from '../../core/shownCurrency'
import { SubscriptionCatalogModal } from '../SubscriptionCatalogModal'

const apiMocks = vi.hoisted(() => ({
  apiPost: vi.fn(),
  showToast: vi.fn(),
}))

// The base currency is read for real: the currency tests set it through localStorage.
vi.mock('../../core/api', async (importOriginal) => ({
  ...apiMocks,
  formatCurrency: (await importOriginal<Record<string, unknown>>()).formatCurrency,
  getLocalCurrency: (await importOriginal<Record<string, unknown>>()).getLocalCurrency,
}))

let host: HTMLDivElement
let dispose: () => void
const onClose = vi.fn()

const searchField = () =>
  host.querySelector<HTMLInputElement>('input[aria-label="Search the catalog"]')!
const rowOf = (name: string) =>
  host.querySelector<HTMLElement>(`[data-test-id="catalog-row"][data-name="${name}"]`)!
const tickOf = (name: string) =>
  rowOf(name).querySelector<HTMLInputElement>('[data-test-id="catalog-tick"]')!
const priceOf = (name: string) =>
  host.querySelector<HTMLInputElement>(`input[aria-label="${name} price"]`)
/** The plans of a row, the one chosen in brackets, or null where it shows none. */
const plansOf = (name: string) => {
  const track = rowOf(name).querySelector('[data-test-id="catalog-plans"]')
  if (!track) return null
  return [...track.querySelectorAll('button')].map((plan) =>
    plan.getAttribute('aria-pressed') === 'true' ? `[${plan.textContent}]` : plan.textContent
  )
}
/** The amount at the foot and how many are ticked, or what it says with none. */
const total = () =>
  [...host.querySelector('[data-test-id="catalog-total"]')!.childNodes]
    .map((part) => part.textContent?.replaceAll('\u00a0', ' ').trim())
    .filter(Boolean)
    .join(', ')

/** Tick a service, or take its tick off: search for it and press its row. */
function choose(name: string) {
  input(searchField(), name)
  click(rowOf(name).querySelector('label')!)
}

/** Leave a field, as a press anywhere else does. */
const leave = (field: HTMLElement) => {
  field.blur()
}

const press = (field: HTMLElement, key: string) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  field.dispatchEvent(event)
  return event
}

function openCatalog() {
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(
    () => <SubscriptionCatalogModal isOpen={() => true} onClose={onClose} categories={() => []} />,
    host
  )
}

function mountCatalog() {
  openCatalog()
  choose('Netflix')

  return {
    price: priceOf('Netflix')!,
    add: () => host.querySelector<HTMLButtonElement>('[data-test-id="catalog-add"]')!,
  }
}

function input(element: HTMLInputElement, value: string) {
  element.focus()
  element.value = value
  element.setSelectionRange(value.length, value.length)
  element.dispatchEvent(new InputEvent('input', { bubbles: true, data: value }))
}

function click(element: Element) {
  element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
}

beforeEach(() => {
  apiMocks.apiPost.mockReset()
  apiMocks.apiPost.mockResolvedValue({ id: 1 })
  apiMocks.showToast.mockReset()
  onClose.mockReset()
})

/** The words under a price field, through its aria-describedby. */
const describedBy = (element: HTMLElement): string =>
  (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' | ')

const notice = () => host.querySelector('[data-test-id="catalog-notice"]')?.textContent ?? ''

afterEach(() => {
  dispose?.()
  host?.remove()
})

// Every service was a card with its plans on it, and the plan that was chosen a tint of its own.
describe('SubscriptionCatalogModal rows', () => {
  it('has a service on one row: its name, what its price is for, and the price', () => {
    openCatalog()

    expect(rowOf('Netflix').textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Netflix Standard €13.99'
    )
    expect(rowOf('Cloudflare').textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Cloudflare Workers Paid €5.00'
    )
    expect(rowOf('Netflix').querySelector('button')).toBeNull()
    expect(host.querySelectorAll('[data-test-id="catalog-plans"]')).toHaveLength(0)
    expect(total()).toBe('Nothing selected')
  })

  it('shows the plans once it is ticked, on one track, and takes them away with the tick', () => {
    mountCatalog()

    expect(plansOf('Netflix')).toEqual(['With ads', '[Standard]', 'Premium'])
    const track = rowOf('Netflix').querySelector('[data-test-id="catalog-plans"]')!
    expect(track.getAttribute('role')).toBe('group')
    expect(track.getAttribute('aria-label')).toBe('Netflix plan')
    expect([...track.children].map((plan) => plan.getAttribute('aria-label'))).toEqual([
      'With ads, €5.99',
      'Standard, €13.99',
      'Premium, €19.99',
    ])
    // The track says it now.
    expect(rowOf('Netflix').querySelector('label')!.textContent?.trim()).toBe('Netflix')

    choose('Netflix')
    expect(plansOf('Netflix')).toBeNull()
    expect(rowOf('Netflix').textContent).toContain('Standard')
  })

  it('shows no track for a service without plans', () => {
    openCatalog()
    choose('Adobe Creative Cloud')

    expect(priceOf('Adobe Creative Cloud')!.value).toBe('59.99')
    expect(plansOf('Adobe Creative Cloud')).toBeNull()
  })

  it("takes a plan's price, and lights the plan a typed price is the price of, or none", () => {
    const { price } = mountCatalog()

    click(rowOf('Netflix').querySelectorAll('[data-test-id="catalog-plans"] button')[2]!)
    expect(price.value).toBe('19.99')
    expect(plansOf('Netflix')).toEqual(['With ads', 'Standard', '[Premium]'])
    expect(total()).toBe('€19.99 a month, 1 selected')

    input(price, '5,99')
    expect(plansOf('Netflix')).toEqual(['[With ads]', 'Standard', 'Premium'])
    input(price, '17,49')
    expect(plansOf('Netflix')).toEqual(['With ads', 'Standard', 'Premium'])
  })

  it('ticks with Enter as with Space, and does not add the batch', () => {
    openCatalog()
    tickOf('Hulu').focus()

    // A browser submits a form on Enter in a checkbox unless the keydown is cancelled.
    expect(press(tickOf('Hulu'), 'Enter').defaultPrevented).toBe(true)
    expect(tickOf('Hulu').checked).toBe(true)
    expect(document.activeElement).toBe(tickOf('Hulu'))
    press(tickOf('Hulu'), 'Enter')
    expect(tickOf('Hulu').checked).toBe(false)
    expect(apiMocks.apiPost).not.toHaveBeenCalled()
  })

  it('has the price that was typed when a row is ticked again', () => {
    const { price } = mountCatalog()
    input(price, '17,49')
    leave(price)

    choose('Netflix')
    expect(priceOf('Netflix')).toBeNull()
    choose('Netflix')
    expect(priceOf('Netflix')!.value).toBe('17.49')
  })

  it('keeps what is ticked while the search shows something else', () => {
    mountCatalog()
    choose('Spotify')

    expect(rowOf('Netflix')).toBeNull()
    expect(total()).toBe('€25.98 a month, 2 selected')

    click(host.querySelector('button[aria-label="Clear search"]')!)
    expect(searchField().value).toBe('')
    expect(document.activeElement).toBe(searchField())
    expect(tickOf('Netflix').checked).toBe(true)
  })
})

describe('SubscriptionCatalogModal custom prices', () => {
  it('keeps comma-decimal input untouched and preserves the caret while typing', () => {
    const catalog = mountCatalog()
    input(catalog.price, '12,')

    expect(catalog.price.value).toBe('12,')
    expect(catalog.price.selectionStart).toBe(3)
  })

  // The total stood at the catalog's price until a tick beside the field was pressed.
  it('counts a price as it is typed, writes it as money when the field is left, and sends it', async () => {
    const catalog = mountCatalog()
    input(catalog.price, '17,49')
    expect(total()).toBe('€17.49 a month, 1 selected')
    expect(catalog.price.value).toBe('17,49')

    leave(catalog.price)
    expect(catalog.price.value).toBe('17.49')

    click(catalog.add())
    await vi.waitFor(() => {
      expect(apiMocks.apiPost).toHaveBeenCalledWith(
        '/api/bills',
        expect.objectContaining({ name: 'Netflix', amount: 17.49, frequency: 'monthly' })
      )
    })
  })

  it("puts the catalog's price back in a field left empty", () => {
    const catalog = mountCatalog()
    input(catalog.price, '')
    expect(total()).toBe('€13.99 a month, 1 selected')

    leave(catalog.price)
    expect(catalog.price.value).toBe('13.99')
  })

  it('leaves a price that is wrong as it was typed, and says nothing until it is asked for', () => {
    const catalog = mountCatalog()
    input(catalog.price, '12,3,4')
    leave(catalog.price)

    expect(catalog.price.value).toBe('12,3,4')
    expect(catalog.price.getAttribute('aria-invalid')).toBeNull()
    expect(total()).toBe('€0.00 a month, 1 selected')
  })

  it("says what is wrong with it under the row, in the bill rules' words, on Enter", () => {
    const catalog = mountCatalog()
    input(catalog.price, '12,3,4')
    press(catalog.price, 'Enter')

    expect(catalog.price.value).toBe('12,3,4')
    expect(catalog.price.getAttribute('aria-invalid')).toBe('true')
    expect(describedBy(catalog.price)).toBe(BILL_MESSAGES.amountNumber)
    expect(document.activeElement).toBe(catalog.price)
  })

  it('marks a price of zero when Add is pressed, focuses it, and sends nothing', async () => {
    const catalog = mountCatalog()
    input(catalog.price, '0')
    catalog.add().focus()

    click(catalog.add())
    await vi.waitFor(() => {
      expect(describedBy(catalog.price)).toBe(BILL_MESSAGES.amountPositive)
    })
    expect(document.activeElement).toBe(catalog.price)
    expect(apiMocks.apiPost).not.toHaveBeenCalled()
    expect(apiMocks.showToast).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  // The search had left the row out: "Enter an amount more than zero.", of nothing on the screen.
  it('brings back the row of a wrong price that the search left out', () => {
    const catalog = mountCatalog()
    input(catalog.price, '0')
    choose('Spotify')
    expect(rowOf('Netflix')).toBeNull()

    click(catalog.add())

    expect(searchField().value).toBe('')
    expect(document.activeElement).toBe(priceOf('Netflix'))
    expect(describedBy(priceOf('Netflix')!)).toBe(BILL_MESSAGES.amountPositive)
    expect(notice()).toBe('')
    expect(apiMocks.apiPost).not.toHaveBeenCalled()
  })

  it('takes a mark away with the tick, and leaves none in the notice', async () => {
    const catalog = mountCatalog()
    input(catalog.price, '0')
    click(catalog.add())
    await vi.waitFor(() => {
      expect(catalog.price.getAttribute('aria-invalid')).toBe('true')
    })

    choose('Netflix')

    expect(priceOf('Netflix')).toBeNull()
    expect(notice()).toBe('')
  })

  it('keeps Enter in the search and in a price from adding the batch', () => {
    const catalog = mountCatalog()

    // A browser submits a form on Enter in a text field unless the keydown is cancelled.
    expect(press(searchField(), 'Enter').defaultPrevented).toBe(true)
    expect(press(catalog.price, 'Enter').defaultPrevented).toBe(true)
  })

  it('takes the mark away once the price is fixed', async () => {
    const catalog = mountCatalog()
    input(catalog.price, '0')
    click(catalog.add())
    await vi.waitFor(() => {
      expect(catalog.price.getAttribute('aria-invalid')).toBe('true')
    })

    input(catalog.price, '9,99')

    expect(catalog.price.getAttribute('aria-invalid')).toBeNull()
  })
})

// A subscription the runtime refuses stays chosen, with the reason it was refused for: under its
// price when the price is the reason, in the notice, naming it, when it is not. The catalog said
// "Some subscriptions could not be added", whatever the reason, named none, and closed.
describe('SubscriptionCatalogModal refusals', () => {
  it("marks a price the runtime refuses under its row, in the runtime's words", async () => {
    apiMocks.apiPost.mockRejectedValue(
      new ApiError(400, BILL_MESSAGES.amountCents, { amount: BILL_MESSAGES.amountCents })
    )
    const catalog = mountCatalog()

    click(catalog.add())

    await vi.waitFor(() => {
      expect(describedBy(catalog.price)).toBe(BILL_MESSAGES.amountCents)
    })
    expect(catalog.price.getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(catalog.price)
    expect(apiMocks.showToast).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('names a subscription refused for what no price can fix, and adds the rest', async () => {
    apiMocks.apiPost.mockImplementation((_url: string, body: { name: string }) =>
      body.name === 'Spotify'
        ? Promise.reject(
            new ApiError(400, BILL_MESSAGES.category, { category_id: BILL_MESSAGES.category })
          )
        : Promise.resolve({ id: 1 })
    )
    const catalog = mountCatalog()
    choose('Spotify')

    click(catalog.add())

    await vi.waitFor(() => {
      expect(notice()).toBe(`Couldn't add "Spotify". ${BILL_MESSAGES.category}`)
    })
    expect(apiMocks.showToast).toHaveBeenCalledWith('1 subscription added', 'success')
    expect(apiMocks.showToast).toHaveBeenCalledTimes(1)
    // Netflix was added and is no longer chosen; Spotify is, to try again.
    expect(priceOf('Netflix')).toBeNull()
    expect(priceOf('Spotify')).not.toBeNull()
    expect(total()).toBe('€11.99 a month, 1 selected')
    expect(catalog.add().textContent?.trim()).toBe('Add 1')
    expect(onClose).not.toHaveBeenCalled()
  })

  it('takes no tick and no plan while it adds, and keeps focus where it was', async () => {
    let answer = (_row: { id: number }) => {}
    apiMocks.apiPost.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const catalog = mountCatalog()
    tickOf('Netflix').focus()
    click(catalog.add())
    await vi.waitFor(() => {
      expect(catalog.add().textContent).toBe('Adding…')
    })

    expect(tickOf('Netflix').getAttribute('aria-disabled')).toBe('true')
    expect(tickOf('Netflix').disabled).toBe(false)
    click(tickOf('Netflix'))
    click(rowOf('Netflix').querySelectorAll('[data-test-id="catalog-plans"] button')[2]!)
    expect(tickOf('Netflix').checked).toBe(true)
    expect(catalog.price.value).toBe('13.99')
    expect(document.activeElement).toBe(tickOf('Netflix'))

    answer({ id: 1 })
    await vi.waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1)
    })
  })

  it('closes once everything chosen was added', async () => {
    const catalog = mountCatalog()

    click(catalog.add())

    await vi.waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1)
    })
    expect(apiMocks.showToast).toHaveBeenCalledWith('1 subscription added', 'success')
    expect(notice()).toBe('')
  })
})

describe('SubscriptionCatalogModal currency', () => {
  afterEach(() => {
    localStorage.removeItem('localCurrency')
  })

  it('shows prices in the base currency, which is the currency the bill is saved in', () => {
    localStorage.setItem('localCurrency', 'GBP')
    const catalog = mountCatalog()

    // The code after the price, as in the sheet that finds them in the charges, and the total.
    expect(catalog.price.nextElementSibling?.textContent).toBe('GBP')
    expect(total()).toBe('£13.99 a month, 1 selected')
  })

  it('reads the new base currency in what was picked before it changed', () => {
    localStorage.setItem('localCurrency', 'GBP')
    const catalog = mountCatalog()

    showCurrency('CHF')
    expect(catalog.price.isConnected).toBe(true)
    expect(catalog.price.nextElementSibling?.textContent).toBe('CHF')
    expect(total()).toBe('CHF 13.99 a month, 1 selected')
  })
})

describe('SubscriptionCatalogModal focus', () => {
  // It stays on the page while shut, faded out: it must not take focus until it opens.
  it('takes focus only when it opens, and gives it back to the opener when it shuts', async () => {
    const settle = () => new Promise((r) => setTimeout(r, 0))
    const [open, setOpen] = createSignal(false)
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(
      () => (
        <>
          <button data-test-id="browse">Browse catalog</button>
          <SubscriptionCatalogModal isOpen={open} onClose={onClose} categories={() => []} />
        </>
      ),
      host
    )
    const opener = host.querySelector<HTMLButtonElement>('[data-test-id="browse"]')!
    const dialog = host.querySelector('[role="dialog"]')!
    opener.focus()
    await settle()
    expect(document.activeElement).toBe(opener)

    setOpen(true)
    await settle()
    expect(dialog.contains(document.activeElement)).toBe(true)

    setOpen(false)
    await settle()
    expect(document.activeElement).toBe(opener)
  })

  // Faded out to nothing while shut, but still on the page: without inert, Tab walked through its
  // 126 controls on the Bills page.
  it('is inert while shut, so Tab cannot reach it, and not while it is open', () => {
    const [open, setOpen] = createSignal(false)
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(
      () => <SubscriptionCatalogModal isOpen={open} onClose={onClose} categories={() => []} />,
      host
    )
    // Solid sets inert as a property, which jsdom does not reflect to the attribute.
    const overlay = host.querySelector('[role="dialog"]')!.parentElement!
    const inert = () => overlay.inert || overlay.hasAttribute('inert')
    expect(inert()).toBe(true)
    setOpen(true)
    expect(inert()).toBe(false)
    setOpen(false)
    expect(inert()).toBe(true)
  })
})
