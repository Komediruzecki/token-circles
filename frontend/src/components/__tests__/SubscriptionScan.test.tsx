/**
 * The subscription scan's Add. A price the bill rules refuse is marked under its row, in their
 * words, before anything is sent. With the runtime refusing an entry, the scan keeps it selected so
 * that it can be fixed and added again: a refused price is marked under its row, and any other
 * reason is said in the notice, naming it. It said "Some subscriptions could not be added",
 * whatever the reason, and named none; then the reason in a toast, with nothing marked.
 */
/* eslint-disable security/detect-non-literal-fs-filename -- the one stylesheet named below */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { BILL_PAYMENT_MESSAGES, CHARGE_TAKEN } from '../../../../shared/billPayments'
import { BILL_MESSAGES, BILL_NAME_MAX } from '../../../../shared/billSchema'
import { ApiError } from '../../core/apiError'
import { orientationFacts } from '../../core/orientation'
import { dayText } from '../../utils/dayText'
import { localToday } from '../../utils/period'
import { SubscriptionScanModal, SubscriptionScanPanel } from '../SubscriptionScan'

const apiMocks = vi.hoisted(() => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  apiPut: vi.fn(),
  apiDelete: vi.fn(),
  showToast: vi.fn(),
}))

vi.mock('../../core/api', async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>()
  return { ...apiMocks, listRows: real.listRows, getLocalCurrency: real.getLocalCurrency }
})

type Exposed = Parameters<NonNullable<Parameters<typeof SubscriptionScanPanel>[0]['expose']>>[0]

let host: HTMLDivElement
let dispose: (() => void) | undefined

/** A charge `days` ago, as the transactions list answers one. */
const isoDaysAgo = (days: number) =>
  new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)

function charge(description: string, amount: number, days: number) {
  return { description, amount, date: isoDaysAgo(days), type: 'expense', currency: 'EUR' }
}

beforeEach(() => {
  apiMocks.apiGet.mockReset()
  apiMocks.apiPost.mockReset()
  apiMocks.apiPut.mockReset()
  apiMocks.showToast.mockReset()
  apiMocks.apiGet.mockImplementation(async (url: string) => {
    if (url === '/api/transactions') {
      return [
        ...[95, 65, 35, 5].map((days) => charge('NETFLIX.COM AMSTERDAM', 13.99, days)),
        ...[95, 65, 35, 5].map((days) => charge('Spotify P0FF8B1C34', 10.99, days)),
      ]
    }
    return []
  })
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
})

async function mountScan(
  finds = 2,
  props: Partial<Parameters<typeof SubscriptionScanPanel>[0]> = {}
): Promise<Exposed> {
  let exposed: Exposed | undefined
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(
    () => (
      <SubscriptionScanPanel
        active={() => true}
        expose={(api) => {
          exposed = api
        }}
        {...props}
      />
    ),
    host
  )
  await vi.waitFor(() => {
    expect(exposed?.chosenCount()).toBe(finds)
  })
  return exposed!
}

/** The price field of the row for `name`. */
const price = (name: string) =>
  host.querySelector<HTMLInputElement>(`[data-name="${name}"] [data-test-id="sub-scan-price"]`)!

const describedBy = (element: HTMLElement): string =>
  (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' | ')

const notice = () => host.querySelector('[data-test-id="sub-scan-notice"]')?.textContent ?? ''

function type(element: HTMLInputElement, value: string) {
  element.focus()
  element.value = value
  element.dispatchEvent(new Event('input', { bubbles: true }))
}

/** An item of the menu in the corner of the row for `name`, opened for it; null when it is not there. */
function menuItem(name: string, testId: string): HTMLElement | null {
  const corner = host.querySelector<HTMLElement>(
    `[data-name="${name}"] [data-test-id="sub-scan-more"]`
  )
  if (!corner) return null
  if (corner.getAttribute('aria-expanded') !== 'true') corner.click()
  return document.querySelector<HTMLElement>(`[role="menu"] [data-test-id="${testId}"]`)
}

const rescanButton = () => host.querySelector<HTMLButtonElement>('[data-test-id="sub-scan-rescan"]')

const errorToasts = () => apiMocks.showToast.mock.calls.filter(([, kind]) => kind === 'error')

/** What the scan says when the runtime refuses the category it chose, for one or several. */
const NO_CATEGORY = (it: 'it' | 'them') =>
  `The scan chose a category this profile doesn't have. Add ${it} from Bills and pick one there.`

describe('adding what the scan found', () => {
  it("marks a price the runtime refuses under its row, in the runtime's words, and keeps it selected", async () => {
    apiMocks.apiPost.mockImplementation(async (_url: string, body: { name: string }) => {
      if (body.name === 'Netflix') {
        throw new ApiError(400, BILL_MESSAGES.amountCents, { amount: BILL_MESSAGES.amountCents })
      }
      return { id: 1 }
    })
    const scan = await mountScan()

    expect(await scan.addSelected()).toBe(1)

    expect(describedBy(price('Netflix'))).toBe(BILL_MESSAGES.amountCents)
    expect(price('Netflix').getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(price('Netflix'))
    expect(errorToasts()).toEqual([])
    expect(apiMocks.showToast).toHaveBeenCalledWith('1 subscription added', 'success')
    expect(scan.chosenCount()).toBe(1)
  })

  it('names a subscription refused for what no price can fix, in the notice', async () => {
    apiMocks.apiPost.mockImplementation(async (_url: string, body: { name: string }) => {
      if (body.name === 'Spotify') {
        throw new ApiError(400, BILL_MESSAGES.category, { category_id: BILL_MESSAGES.category })
      }
      return { id: 1 }
    })
    const scan = await mountScan()

    expect(await scan.addSelected()).toBe(1)

    expect(notice()).toBe(`Couldn't add "Spotify". ${NO_CATEGORY('it')}`)
    expect(price('Spotify').getAttribute('aria-invalid')).toBeNull()
    expect(errorToasts()).toEqual([])
    expect(scan.chosenCount()).toBe(1)
  })

  // Round 4 of the review: a refusal of a detail the scan has no control for said the runtime's
  // words, "Choose a category from the list, or leave it blank.", in a modal with no category.
  it.each([
    ['category_id', BILL_MESSAGES.category, NO_CATEGORY('it')],
    [
      'name',
      BILL_MESSAGES.nameLength,
      `A name longer than ${BILL_NAME_MAX} characters can't be kept. Add it from Bills with a shorter one.`,
    ],
    [
      'due_date',
      BILL_MESSAGES.dueDate,
      "The scan couldn't tell when the next payment is due. Add it from Bills and pick the date.",
    ],
    [
      'type',
      BILL_MESSAGES.type,
      "A detail the scan doesn't show was refused. Add it from Bills, where every detail can be changed.",
    ],
  ])(
    'says what failed and what to do when its %s is refused, which the scan has no control for',
    async (field, words, said) => {
      apiMocks.apiPost.mockImplementation(async (_url: string, body: { name: string }) => {
        if (body.name === 'Spotify') throw new ApiError(400, words, { [field]: words })
        return { id: 1 }
      })
      const scan = await mountScan()

      expect(await scan.addSelected()).toBe(1)

      expect(notice()).toBe(`Couldn't add "Spotify". ${said}`)
      expect(notice()).not.toContain(words)
    }
  )

  it('says that a name is too long whatever language the runtime refused it in', async () => {
    const words = 'Naziv može imati najviše 100 znakova.'
    apiMocks.apiPost.mockRejectedValue(new ApiError(400, words, { name: words }))
    const scan = await mountScan()

    expect(await scan.addSelected()).toBe(0)

    expect(notice()).toBe(
      `Couldn't add "Netflix" or "Spotify". A name longer than ${BILL_NAME_MAX} characters can't be kept. Add them from Bills with a shorter one.`
    )
  })

  it('says a refused billing period in the words of the runtime: the scan has a control for it', async () => {
    apiMocks.apiPost.mockImplementation(async (_url: string, body: { name: string }) => {
      if (body.name === 'Spotify') {
        throw new ApiError(400, BILL_MESSAGES.frequency, { frequency: BILL_MESSAGES.frequency })
      }
      return { id: 1 }
    })
    const scan = await mountScan()

    expect(await scan.addSelected()).toBe(1)

    expect(notice()).toBe(`Couldn't add "Spotify". ${BILL_MESSAGES.frequency}`)
  })

  it('says it once for every subscription refused for the same detail', async () => {
    apiMocks.apiPost.mockImplementation(async () => {
      throw new ApiError(400, BILL_MESSAGES.category, { category_id: BILL_MESSAGES.category })
    })
    const scan = await mountScan()

    expect(await scan.addSelected()).toBe(0)

    expect(notice()).toBe(`Couldn't add "Netflix" or "Spotify". ${NO_CATEGORY('them')}`)
  })

  it('marks a price of zero and one with letters before sending anything, and focuses the first', async () => {
    const scan = await mountScan()
    type(price('Netflix'), '0')
    type(price('Spotify'), 'ten')

    expect(await scan.addSelected()).toBe(0)

    expect(describedBy(price('Netflix'))).toBe(BILL_MESSAGES.amountPositive)
    expect(describedBy(price('Spotify'))).toBe(BILL_MESSAGES.amountNumber)
    expect(document.activeElement).toBe(price('Netflix'))
    expect(apiMocks.apiPost).not.toHaveBeenCalled()
    expect(apiMocks.showToast).not.toHaveBeenCalled()
    expect(scan.chosenCount()).toBe(2)
  })

  it('reads a comma for the cents, and adds every chosen row', async () => {
    const scan = await mountScan()
    type(price('Netflix'), '15,49')

    expect(await scan.addSelected()).toBe(2)

    expect(apiMocks.apiPost).toHaveBeenCalledWith(
      '/api/bills',
      expect.objectContaining({ name: 'Netflix', amount: 15.49, type: 'subscription' }),
      { profileId: 1 }
    )
    expect(apiMocks.showToast).toHaveBeenCalledWith('2 subscriptions added', 'success')
    expect(scan.chosenCount()).toBe(0)
  })

  it('keeps its controls enabled while it adds, with focus where Enter left it', async () => {
    let release = (): void => undefined
    apiMocks.apiPost.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => {
            resolve({ id: 1 })
          }
        })
    )
    apiMocks.apiPost.mockResolvedValue({ id: 2 })
    const scan = await mountScan()
    const form = host.querySelector('form')!
    const box = host.querySelector<HTMLInputElement>(
      '[data-name="Netflix"] [data-test-id="sub-scan-row-checkbox"]'
    )!
    const period = host.querySelector<HTMLSelectElement>(
      '[data-name="Netflix"] [data-test-id="sub-scan-frequency"]'
    )!
    const rescan = rescanButton()!

    // Enter in a price submits the form; jsdom has no implicit submission, so this stands for it.
    price('Netflix').focus()
    form.requestSubmit()
    await vi.waitFor(() => {
      expect(apiMocks.apiPost).toHaveBeenCalledTimes(1)
    })

    // A disabled control drops the focus to the page: nothing is disabled while it adds.
    expect(form.getAttribute('aria-busy')).toBe('true')
    expect(price('Netflix').disabled).toBe(false)
    expect(document.activeElement).toBe(price('Netflix'))
    expect(period.disabled).toBe(false)
    expect(box.disabled).toBe(false)
    expect(rescan.disabled).toBe(false)
    // The add took the rows it was pressed on: a tick, or a rescan that would reset the rows under
    // it, does nothing until it is done.
    expect(box.getAttribute('aria-disabled')).toBe('true')
    expect(rescan.getAttribute('aria-disabled')).toBe('true')
    const scans = apiMocks.apiGet.mock.calls.length
    box.click()
    rescan.click()
    expect(box.checked).toBe(true)
    expect(scan.chosenCount()).toBe(2)
    expect(apiMocks.apiGet).toHaveBeenCalledTimes(scans)

    release()
    await vi.waitFor(() => {
      expect(scan.chosenCount()).toBe(0)
    })
    expect(apiMocks.apiPost).toHaveBeenCalledTimes(2)
    expect(apiMocks.showToast).toHaveBeenCalledWith('2 subscriptions added', 'success')
    expect(form.getAttribute('aria-busy')).toBeNull()
    expect(rescan.getAttribute('aria-disabled')).toBeNull()
  })

  it('takes the mark away when its row is left out', async () => {
    const scan = await mountScan()
    type(price('Netflix'), '0')
    await scan.addSelected()
    expect(price('Netflix').getAttribute('aria-invalid')).toBe('true')

    host
      .querySelector<HTMLInputElement>(
        '[data-name="Netflix"] [data-test-id="sub-scan-row-checkbox"]'
      )!
      .click()

    expect(price('Netflix').getAttribute('aria-invalid')).toBeNull()
    expect(notice()).toBe('')
    expect(await scan.addSelected()).toBe(1)
  })
})

describe('what the scan ticks', () => {
  it('is what Getting started counts: not a bill yet, more than a guess, inside 750 days', async () => {
    const rows = [
      ...[95, 65, 35, 5].map((days) => charge('NETFLIX.COM AMSTERDAM', 13.99, days)),
      // One charge at no known price: a guess.
      charge('SPOTIFY', 4.21, 10),
      // Three months running, but more than 750 days ago.
      ...[860, 830, 800].map((days) => charge('DISNEY PLUS', 8.99, days)),
    ]
    apiMocks.apiGet.mockImplementation(async (url: string) =>
      url === '/api/transactions' ? rows : []
    )
    let exposed: Exposed | undefined
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(
      () => (
        <SubscriptionScanPanel
          active={() => true}
          expose={(api) => {
            exposed = api
          }}
        />
      ),
      host
    )
    await vi.waitFor(() => {
      expect(host.querySelector('[data-name="Spotify"]')).not.toBeNull()
    })
    const ticked = (name: string) =>
      host.querySelector<HTMLInputElement>(
        `[data-name="${name}"] [data-test-id="sub-scan-row-checkbox"]`
      )?.checked
    expect(
      [...host.querySelectorAll('[data-name]')].map((row) => row.getAttribute('data-name'))
    ).toEqual(['Netflix', 'Spotify'])
    expect(ticked('Netflix')).toBe(true)
    expect(ticked('Spotify')).toBe(false)

    const facts = orientationFacts({
      today: localToday(),
      evaluation: { trackedMonths: [] },
      transactions: rows.map((r) => ({
        ...r,
        type: 'expense' as const,
        category_id: null,
        reconciled: false,
      })),
      budgets: [],
      bills: [],
      categories: [],
      loans: [],
    })
    expect(facts.subscriptionsSpotted).toBe(1)
    expect(exposed?.chosenCount()).toBe(facts.subscriptionsSpotted)
  })
})

describe('regular payments it has no name for', () => {
  const GYM = 'Kraftraum Beispielstadt'
  const LANDLORD = 'Hausverwaltung Muster GmbH'
  const categories = [
    { id: 1, name: 'Housing', type: 'expense', kind: 'housing', parent_id: null },
    { id: 4, name: 'Sport', type: 'expense', kind: null, parent_id: null },
    { id: 8, name: 'Transfers', type: 'expense', kind: null, parent_id: null },
  ]
  const rows = [
    ...[95, 65, 35, 5].map((days) => ({
      ...charge('MITGLIEDSBEITRAG', 29.9, days),
      beneficiary: GYM,
      category_id: 4,
    })),
    ...[95, 65, 35, 5].map((days) => ({
      ...charge('MIETE', 850, days),
      beneficiary: LANDLORD,
      category_id: 1,
    })),
    // Filed under Transfers, where the import puts a transfer it could not match: not a payment.
    ...[95, 65, 35, 5].map((days) => ({
      ...charge('DAUERAUFTRAG', 200, days),
      beneficiary: 'Tagesgeld Beispielbank',
      category_id: 8,
    })),
  ]

  it('proposes them by payee, and adds each in its category, a home as a bill', async () => {
    apiMocks.apiGet.mockImplementation(async (url: string) =>
      url === '/api/transactions' ? rows : url === '/api/categories' ? categories : []
    )
    apiMocks.apiPost.mockResolvedValue({ id: 1 })
    const scan = await mountScan()

    const label = (name: string) =>
      host.querySelector(`[data-name="${name}"] [data-test-id="sub-scan-row-checkbox"]`)
        ?.parentElement?.textContent ?? ''
    expect(label(GYM)).toContain(`${GYM}Regular`)
    expect(label(LANDLORD)).toContain(`${LANDLORD}Regular`)
    expect(
      [...host.querySelectorAll('[data-name]')].map((row) => row.getAttribute('data-name'))
    ).toEqual([LANDLORD, GYM])

    expect(await scan.addSelected()).toBe(2)

    expect(apiMocks.apiPost).toHaveBeenCalledWith(
      '/api/bills',
      expect.objectContaining({ name: GYM, amount: 29.9, type: 'subscription', category_id: 4 }),
      { profileId: 1 }
    )
    expect(apiMocks.apiPost).toHaveBeenCalledWith(
      '/api/bills',
      expect.objectContaining({ name: LANDLORD, amount: 850, type: 'bill', category_id: 1 }),
      { profileId: 1 }
    )
  })

  it('is what Getting started counts', async () => {
    apiMocks.apiGet.mockImplementation(async (url: string) =>
      url === '/api/transactions' ? rows : url === '/api/categories' ? categories : []
    )
    const scan = await mountScan()
    const facts = orientationFacts({
      today: localToday(),
      evaluation: { trackedMonths: [] },
      transactions: rows.map((r) => ({ ...r, type: 'expense' as const, reconciled: false })),
      budgets: [],
      bills: [],
      categories,
      loans: [],
    })
    expect(facts.subscriptionsSpotted).toBe(2)
    expect(scan.chosenCount()).toBe(facts.subscriptionsSpotted)
  })
})

// Review of 19 Nov, round 5. With the data kept in this browser, a household's scan reads every
// chosen profile's categories and charges, and both runtimes refuse a bill on another profile's
// category. The scan filed a row under the first category of the name it looked for, another
// profile's as often as its own, and the add was refused.
describe('in a household', () => {
  const OURS = 1
  const THEIRS = 2

  /** The bill the scan sent for `name`. */
  const sent = (name: string) =>
    apiMocks.apiPost.mock.calls
      .map(([, body]) => body as { name: string; category_id?: number; type?: string })
      .find((body) => body.name === name)

  beforeEach(() => {
    localStorage.setItem('currentProfileId', String(OURS))
    localStorage.setItem('selectedProfileIds', JSON.stringify([OURS, THEIRS]))
    apiMocks.apiPost.mockResolvedValue({ id: 1 })
  })

  afterEach(() => {
    localStorage.removeItem('currentProfileId')
    localStorage.removeItem('selectedProfileIds')
  })

  it("files a find under this profile's category, never another profile's", async () => {
    // Netflix looks for Entertainment, Subscriptions, then Streaming; Spotify for Entertainment,
    // Subscriptions, then Music. Only the other profile has Entertainment and Music.
    const categories = [
      { id: 21, name: 'Entertainment', type: 'expense', profile_id: THEIRS },
      { id: 23, name: 'Music', type: 'expense', profile_id: THEIRS },
      { id: 11, name: 'Streaming', type: 'expense', profile_id: OURS },
    ]
    apiMocks.apiGet.mockImplementation(async (url: string) =>
      url === '/api/transactions'
        ? [
            ...[95, 65, 35, 5].map((days) => charge('NETFLIX.COM AMSTERDAM', 13.99, days)),
            ...[95, 65, 35, 5].map((days) => charge('Spotify P0FF8B1C34', 10.99, days)),
          ]
        : url === '/api/categories'
          ? categories
          : []
    )
    const scan = await mountScan()

    expect(await scan.addSelected()).toBe(2)

    expect(sent('Netflix')?.category_id).toBe(11)
    expect(sent('Spotify')?.category_id).toBeUndefined()
  })

  it("files a regular payment under this profile's category of the same name, or under none", async () => {
    const LANDLORD = 'Hausverwaltung Muster GmbH'
    const GYM = 'Kraftraum Beispielstadt'
    const categories = [
      { id: 22, name: 'Housing', type: 'expense', kind: 'housing', profile_id: THEIRS },
      { id: 24, name: 'Sport', type: 'expense', profile_id: THEIRS },
      { id: 12, name: 'Housing', type: 'expense', kind: 'housing', profile_id: OURS },
    ]
    const rows = [
      ...[95, 65, 35, 5].map((days) => ({
        ...charge('MIETE', 850, days),
        beneficiary: LANDLORD,
        category_id: 22,
      })),
      ...[95, 65, 35, 5].map((days) => ({
        ...charge('MITGLIEDSBEITRAG', 29.9, days),
        beneficiary: GYM,
        category_id: 24,
      })),
    ]
    apiMocks.apiGet.mockImplementation(async (url: string) =>
      url === '/api/transactions' ? rows : url === '/api/categories' ? categories : []
    )
    const scan = await mountScan()

    expect(await scan.addSelected()).toBe(2)

    // Still a bill, for a home: the kind is read from the category the charges are filed under.
    expect(sent(LANDLORD)).toMatchObject({ category_id: 12, type: 'bill' })
    expect(sent(GYM)?.category_id).toBeUndefined()
  })
})

describe('in the setup wizard', () => {
  it('adds without a toast, and still tells the wizard how many went in', async () => {
    apiMocks.apiPost.mockResolvedValue({ id: 1 })
    const onAdded = vi.fn()
    const scan = await mountScan(2, { quiet: true, hideRescan: true, onAdded })

    expect(await scan.addSelected()).toBe(2)

    expect(apiMocks.showToast).not.toHaveBeenCalled()
    expect(onAdded).toHaveBeenCalledWith(2)
    expect(rescanButton()).toBeNull()
  })

  it('keeps the toast and Rescan everywhere else', async () => {
    apiMocks.apiPost.mockResolvedValue({ id: 1 })
    const scan = await mountScan()

    await scan.addSelected()

    expect(apiMocks.showToast).toHaveBeenCalledWith('2 subscriptions added', 'success')
    expect(rescanButton()).not.toBeNull()
  })
})

/** `css` without its media queries: what is left applies to every pointer and screen. */
function withoutMediaQueries(css: string): string {
  let out = ''
  let at = 0
  for (let start = css.indexOf('@media'); start >= 0; start = css.indexOf('@media', at)) {
    out += css.slice(at, start)
    let depth = 0
    let i = css.indexOf('{', start)
    for (; i < css.length; i++) {
      if (css[i] === '{') depth++
      else if (css[i] === '}' && --depth === 0) break
    }
    at = i + 1
  }
  return out + css.slice(at)
}

describe('what a row says', () => {
  // 3 Nov test run: "4.5" and "48.1" in the price fields, "last 2026-10-18", and at 1280 the
  // confidence cut to "High con...".
  beforeEach(() => {
    apiMocks.apiGet.mockImplementation(async (url: string) => {
      if (url === '/api/transactions') {
        return [
          ...[95, 65, 35, 5].map((days) => charge('NETFLIX.COM AMSTERDAM', 4.5, days)),
          ...[95, 65, 35, 5].map((days) => charge('Spotify P0FF8B1C34', 48.1, days)),
        ]
      }
      return []
    })
  })

  it('writes each price as money is written, with its cents', async () => {
    await mountScan()
    expect(price('Netflix').value).toBe('4.50')
    expect(price('Spotify').value).toBe('48.10')
  })

  // Review M13 and D4: a day is written as setup's import step writes one, "15 Oct", never as ISO.
  // The number of charges stands on the button that shows them, and how sure the scan is only where
  // it is not: every row said "High confidence" (maff, 25 Dec).
  it('says the last charge, how many there were, and how sure it is only when it is not', async () => {
    apiMocks.apiGet.mockImplementation(async (url: string) =>
      url === '/api/transactions'
        ? [
            ...[95, 65, 35, 5].map((days) => charge('NETFLIX.COM AMSTERDAM', 4.5, days)),
            ...[35, 5].map((days) => charge('Spotify P0FF8B1C34', 10.99, days)),
          ]
        : []
    )
    await mountScan()
    const last = dayText(isoDaysAgo(5))
    const row = (name: string) => host.querySelector(`[data-name="${name}"]`)!
    const metaOf = (name: string) => row(name).querySelector('[data-test-id="sub-scan-meta"]')!
    expect(metaOf('Netflix').textContent).toBe(`Last charge ${last}`)
    expect(metaOf('Netflix').textContent).not.toMatch(/\d{4}-\d{2}-\d{2}/)
    expect(
      row('Netflix').querySelector('[data-test-id="sub-scan-evidence-toggle"]')!.textContent
    ).toBe('4 charges')
    expect(row('Spotify').querySelector('[data-test-id="sub-scan-standing"]')!.textContent).toBe(
      'Likely'
    )
  })

  // Review D4: at 1280 the ticks were 16 x 16 and the price fields 64 x 20; a phone's rows were
  // already 44 px. With a mouse too, a row's tick and name, its price and its period are 44 px tall.
  it('makes a row 44 px tall to tick, price and time with a mouse too', () => {
    const css = withoutMediaQueries(
      readFileSync(resolve(__dirname, '../SubscriptionScan.module.css'), 'utf8').replace(
        /\/\*[\s\S]*?\*\//g,
        ''
      )
    )
    /** The declarations of the first rule for `selector` alone. */
    const rule = (selector: string) => {
      const at = css.indexOf(`\n${selector} {`)
      return at < 0 ? '' : css.slice(at, css.indexOf('}', at))
    }
    expect(rule('.row > .row-main')).toMatch(/min-height:\s*44px/)
    expect(rule('.price-wrap')).toMatch(/min-height:\s*44px/)
    expect(rule('.price')).toMatch(/min-height:\s*42px/)
    expect(rule('.freq')).toMatch(/min-height:\s*44px/)
  })

  // maff, 25 Dec: a name takes one line. Whatever is cut off is there to read once the charges are open,
  // and the day and how sure the scan is are never what gives way (at 1280 it read "High con...").
  it('keeps a name on one line, whole once its charges are open', async () => {
    const css = readFileSync(resolve(__dirname, '../SubscriptionScan.module.css'), 'utf8').replace(
      /\/\*[\s\S]*?\*\//g,
      ''
    )
    const rule = (selector: string) => {
      const at = css.indexOf(`\n${selector} {`)
      return at < 0 ? '' : css.slice(at, css.indexOf('}', at))
    }
    expect(rule('.name')).toMatch(/white-space:\s*nowrap/)
    expect(rule('.name')).toMatch(/text-overflow:\s*ellipsis/)
    expect(rule('.row-open .name')).toMatch(/white-space:\s*normal/)
    expect(rule('.meta-part')).toMatch(/flex:\s*0 0 auto/)
    expect(rule('.meta-kind')).toMatch(/text-overflow:\s*ellipsis/)

    await mountScan()
    const row = host.querySelector('[data-name="Netflix"]')!
    const closed = row.className
    row.querySelector<HTMLElement>('[data-test-id="sub-scan-evidence-toggle"]')!.click()
    expect(row.className).not.toBe(closed)
    expect(row.className).toContain('row-open')
  })
})

// Review M13: a catalogue name stood alone ("Gym membership" for a statement's "Example Gym"), and
// a Revolut transfer read "Regular payment to To Example Landlord".
describe("a row's name", () => {
  beforeEach(() => {
    apiMocks.apiGet.mockImplementation(async (url: string) => {
      if (url === '/api/transactions') {
        return [
          ...[95, 65, 35, 5].map((days) => charge('Example Gym', 29, days)),
          ...[95, 65, 35, 5].map((days) => charge('NETFLIX.COM AMSTERDAM', 13.99, days)),
          ...[94, 64, 34, 4].map((days) => charge('To Example Landlord', 650, days)),
        ]
      }
      return []
    })
  })

  async function mountRows(): Promise<void> {
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(() => <SubscriptionScanPanel active={() => true} />, host)
    await vi.waitFor(() => {
      expect(host.querySelectorAll('[data-test-id="sub-scan-row"]').length).toBe(3)
    })
  }

  const nameOf = (name: string) =>
    host
      .querySelector(`[data-name="${name}"] [data-test-id="sub-scan-name"]`)
      ?.textContent?.replace(/\s+/g, ' ')
      .trim()

  const kindOf = (name: string) =>
    host.querySelector(`[data-name="${name}"] [data-test-id="sub-scan-kind"]`)?.textContent

  it("says the statement's name under a catalogue name, only where it says more", async () => {
    await mountRows()
    expect(nameOf('Gym membership')).toBe('Gym membership')
    expect(kindOf('Gym membership')).toBe('Example Gym')
    // "NETFLIX.COM AMSTERDAM" says nothing "Netflix" does not: its plan stands there, if anything.
    expect(nameOf('Netflix')).toBe('Netflix')
    expect(kindOf('Netflix') ?? '').not.toContain('AMSTERDAM')
  })

  it('names a Revolut transfer by its payee, without the "To "', async () => {
    await mountRows()
    expect(nameOf('Example Landlord')).toBe('Example Landlord')
    expect(kindOf('Example Landlord')).toBe('Regular')
  })
})

// maff, 19 Nov: on a full-screen desktop the modal ran from the top of the screen to the bottom,
// with the add at the end of a long list. Its height is capped; the header and the actions stay in
// view while the list scrolls between them.
describe('the scan in its modal', () => {
  const css = () =>
    readFileSync(resolve(__dirname, '../SubscriptionScan.module.css'), 'utf8').replace(
      /\/\*[\s\S]*?\*\//g,
      ''
    )
  /** The declarations of the first rule for exactly `selector`, outside any media query. */
  const rule = (selector: string) => {
    const flat = withoutMediaQueries(css())
    const at = flat.indexOf(`\n${selector} {`)
    return at < 0 ? '' : flat.slice(at, flat.indexOf('}', at))
  }

  it('scrolls the list between the header and the actions, which stay outside it', async () => {
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(() => <SubscriptionScanModal isOpen={() => true} onClose={() => {}} />, host)
    await vi.waitFor(() => {
      expect(host.querySelectorAll('[data-test-id="sub-scan-row"]')).toHaveLength(2)
    })
    const modal = host.querySelector('[data-test-id="sub-scan-modal"]')!
    const list = modal.querySelector('[data-test-id="sub-scan-scroll"]')!
    const actions = modal.querySelector('[data-test-id="sub-scan-footer"]')!
    expect(list).not.toBeNull()
    expect(actions).not.toBeNull()
    for (const row of modal.querySelectorAll('[data-test-id="sub-scan-row"]')) {
      expect(list.contains(row)).toBe(true)
    }
    expect(list.contains(actions)).toBe(false)
    expect(actions.contains(modal.querySelector('[data-test-id="sub-scan-add-btn"]'))).toBe(true)
    expect(list.contains(modal.querySelector('h2'))).toBe(false)
  })

  // Review of 19 Nov: a failed Add said so at the end of the scrolling rows, out of view under a
  // long list, while the Add it answered sat in the pinned footer.
  it('says a failed add in the pinned footer, directly above the buttons', async () => {
    apiMocks.apiPost.mockImplementation(async (_url: string, body: { name: string }) => {
      if (body.name === 'Spotify') {
        throw new ApiError(400, BILL_MESSAGES.category, { category_id: BILL_MESSAGES.category })
      }
      return { id: 1 }
    })
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(() => <SubscriptionScanModal isOpen={() => true} onClose={() => {}} />, host)
    await vi.waitFor(() => {
      expect(host.querySelectorAll('[data-test-id="sub-scan-row"]')).toHaveLength(2)
    })
    const modal = host.querySelector('[data-test-id="sub-scan-modal"]')!
    const add = modal.querySelector<HTMLButtonElement>('[data-test-id="sub-scan-add-btn"]')!

    add.click()
    await vi.waitFor(() => {
      expect(notice()).toBe(`Couldn't add "Spotify". ${NO_CATEGORY('it')}`)
    })

    const footer = modal.querySelector('[data-test-id="sub-scan-footer"]')!
    const region = modal.querySelector('[data-test-id="sub-scan-notice"]')!
    expect(footer.contains(region)).toBe(true)
    expect(modal.querySelector('[data-test-id="sub-scan-scroll"]')!.contains(region)).toBe(false)
    expect(region.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  // maff, 20 Dec: no line under a title that explains what the thing is for.
  it('has its title and its cross at the head, and nothing under the title', async () => {
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(() => <SubscriptionScanModal isOpen={() => true} onClose={() => {}} />, host)
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="sub-scan-row"]')).not.toBeNull()
    })
    const title = host.querySelector('[data-test-id="sub-scan-modal"] h2')!
    expect(title.textContent).toBe('Detected subscriptions')
    expect(title.parentElement!.textContent).toBe('Detected subscriptions')
  })

  // The menu of a row is fixed to the window. On the page it is drawn under the dialog and a screen
  // reader does not find it; in a dialog that has a transform it is cut off at the dialog's edge.
  it("puts a row's menu in the dialog, which holds no transform once it is open", async () => {
    answerWithRentToo()
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(() => <SubscriptionScanModal isOpen={() => true} onClose={() => {}} />, host)
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="sub-scan-more"]')).not.toBeNull()
    })
    const row = host.querySelector('[data-test-id="sub-scan-more"]')!.closest('[data-name]')!
    expect(menuItem(row.getAttribute('data-name')!, 'sub-scan-loan-payment')).not.toBeNull()
    const menu = document.querySelector('[role="menu"]')!
    expect(host.querySelector('[role="dialog"]')!.contains(menu)).toBe(true)
    expect(rule('.overlay.open .modal')).toMatch(/transform:\s*none/)
  })

  function answerWithRentToo() {
    apiMocks.apiGet.mockImplementation(async (url: string) =>
      url === '/api/transactions'
        ? [95, 65, 35, 5].map((days, i) => ({
            ...charge('NETFLIX.COM AMSTERDAM', 13.99, days),
            id: 40 + i,
          }))
        : []
    )
  }

  /** The scan in its dialog, once the state named has come up. */
  async function openTo(state: string, onClose = vi.fn()) {
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(() => <SubscriptionScanModal isOpen={() => true} onClose={onClose} />, host)
    return vi.waitFor(() => {
      const found = host.querySelector(`[data-test-id="${state}"]`)
      expect(found).not.toBeNull()
      return found!
    })
  }

  it('offers a statement to import only where there was nothing to scan', async () => {
    apiMocks.apiGet.mockResolvedValue([])
    const onClose = vi.fn()
    const nothing = await openTo('sub-scan-nothing', onClose)
    nothing.querySelector<HTMLElement>('[data-test-id="sub-scan-import"]')!.click()
    expect(onClose).toHaveBeenCalledTimes(1)
    dispose?.()
    host.remove()

    apiMocks.apiGet.mockImplementation(async (url: string) =>
      url === '/api/transactions' ? [charge('Corner bakery', 4.2, 3)] : []
    )
    const none = await openTo('sub-scan-empty')
    expect(none.textContent).toBe('No subscriptions found')
  })

  // It said "No subscriptions found", which nobody had looked for: offline, that sent a person off
  // to import again.
  it('says when the scan could not read, and scans again from there', async () => {
    const silent = vi.spyOn(console, 'error').mockImplementation(() => {})
    const answers = apiMocks.apiGet.getMockImplementation()!
    apiMocks.apiGet.mockRejectedValue(new ApiError(0, 'No connection'))
    const failed = await openTo('sub-scan-failed')
    expect(failed.querySelector('p')?.textContent).toBe("The scan didn't finish")
    expect(host.querySelector('[data-test-id="sub-scan-empty"]')).toBeNull()

    apiMocks.apiGet.mockReset()
    apiMocks.apiGet.mockImplementation(answers)
    failed.querySelector<HTMLElement>('[data-test-id="sub-scan-again"]')!.click()
    await vi.waitFor(() => {
      expect(host.querySelectorAll('[data-test-id="sub-scan-row"]')).toHaveLength(2)
    })
    expect(host.querySelector('[data-test-id="sub-scan-failed"]')).toBeNull()
    silent.mockRestore()
  })

  it('caps its height on a tall screen, and scrolls only the list', () => {
    expect(rule('.modal')).toMatch(/max-height:\s*min\(720px,\s*calc\(100dvh - 2rem\)\)/)
    expect(rule('.modal .scroll')).toMatch(/overflow-y:\s*auto/)
    expect(rule('.body')).toMatch(/overflow:\s*hidden/)
    // Embedded in the setup wizard the panel does not scroll on its own: the wizard's middle does.
    expect(rule('.scroll')).not.toMatch(/overflow/)
  })
})

describe('the scan dialog and focus', () => {
  // It stays on the page while shut, faded out: it must not take focus until it opens.
  it('takes focus only when it opens, and gives it back to the opener when it shuts', async () => {
    const settle = () => new Promise((r) => setTimeout(r, 0))
    const [open, setOpen] = createSignal(false)
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(
      () => (
        <>
          <button data-test-id="scan">Scan</button>
          <SubscriptionScanModal isOpen={open} onClose={() => setOpen(false)} />
        </>
      ),
      host
    )
    const opener = host.querySelector<HTMLButtonElement>('[data-test-id="scan"]')!
    const dialog = host.querySelector('[role="dialog"]')!
    opener.focus()
    await settle()
    expect(document.activeElement).toBe(opener)

    setOpen(true)
    await vi.waitFor(() => {
      expect(dialog.contains(document.activeElement)).toBe(true)
    })

    setOpen(false)
    await settle()
    expect(document.activeElement).toBe(opener)
  })

  // Faded out to nothing while shut, but still on the page: without inert, Tab walked into its
  // Close button from the Bills and Import pages.
  it('is inert while shut, so Tab cannot reach it, and not while it is open', () => {
    const [open, setOpen] = createSignal(false)
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(
      () => <SubscriptionScanModal isOpen={open} onClose={() => setOpen(false)} />,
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

describe('the charges behind a find', () => {
  /** Three charges to an invented gym, a month apart, from an invented account. */
  function gymRows() {
    return [95, 65, 35].map((days, i) => ({
      ...charge('EXAMPLE GYM MEMBERSHIP', 24.5 + i * 0.2, days),
      id: 900 + i,
      account_id: 41,
    }))
  }

  beforeEach(() => {
    apiMocks.apiGet.mockImplementation(async (url: string) => {
      if (url === '/api/transactions') return gymRows()
      if (url === '/api/accounts') return [{ id: 41, name: 'Example Current' }]
      return []
    })
  })

  async function mountOne(props: Partial<Parameters<typeof SubscriptionScanPanel>[0]> = {}) {
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(() => <SubscriptionScanPanel active={() => true} {...props} />, host)
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="sub-scan-evidence-toggle"]')).not.toBeNull()
    })
    return host.querySelector<HTMLButtonElement>('[data-test-id="sub-scan-evidence-toggle"]')!
  }

  it('opens under the row with each charge, its account, and the gaps and amounts', async () => {
    const toggle = await mountOne()
    expect(toggle.textContent).toBe('3 charges')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(host.querySelector('[data-test-id="sub-scan-evidence-body"]')).toBeNull()

    toggle.click()
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    const body = host.querySelector('[data-test-id="sub-scan-evidence-body"]')!
    expect(toggle.getAttribute('aria-controls')).toBe(body.id)
    const charges = [...body.querySelectorAll('[data-test-id="sub-scan-evidence-charge"]')]
    expect(charges).toHaveLength(3)
    // Newest first, with the day and the amount in its currency.
    const newest = charges[0].textContent ?? ''
    expect(newest).toContain(dayText(gymRows()[2].date))
    expect(newest).toMatch(/24[.,]90/)
    // What every one of them has in common is said once, over the list (maff, 25 Dec: every row
    // repeated the same account and the same words).
    expect(newest).not.toContain('Example Current')
    expect(host.querySelector('[data-test-id="sub-scan-evidence-common"]')?.textContent).toBe(
      'Example Current · EXAMPLE GYM MEMBERSHIP'
    )
    expect(host.querySelector('[data-test-id="sub-scan-evidence-gaps"]')?.textContent).toBe(
      'Every 30 days'
    )
    expect(host.querySelector('[data-test-id="sub-scan-evidence-amounts"]')?.textContent).toMatch(
      /24[.,]50.* to .*24[.,]90/
    )
    // The setup wizard's panel: no link would leave the wizard.
    expect(body.querySelector('a')).toBeNull()

    toggle.click()
    expect(host.querySelector('[data-test-id="sub-scan-evidence-body"]')).toBeNull()
  })

  it("says on a charge what is its own: the account or the words that are not every charge's", async () => {
    apiMocks.apiGet.mockImplementation(async (url: string) => {
      if (url === '/api/transactions') {
        return gymRows().map((row, i) => ({
          ...row,
          description: `EXAMPLE GYM MEMBERSHIP ${i + 1}`,
          account_id: i === 2 ? 42 : 41,
        }))
      }
      if (url === '/api/accounts') {
        return [
          { id: 41, name: 'Example Current' },
          { id: 42, name: 'Example Joint' },
        ]
      }
      return []
    })
    ;(await mountOne()).click()
    const said = [...host.querySelectorAll('[data-test-id="sub-scan-evidence-charge"]')].map(
      (row) => row.textContent ?? ''
    )
    expect(said[0]).toContain('Example Joint · EXAMPLE GYM MEMBERSHIP 3')
    expect(said[1]).toContain('Example Current · EXAMPLE GYM MEMBERSHIP 2')
    expect(host.querySelector('[data-test-id="sub-scan-evidence-common"]')).toBeNull()
  })

  it('says when a price changed, and how many of the gaps fit when not all do', async () => {
    const rows = [160, 130, 70, 40, 10].map((days, i) =>
      charge('NETFLIX.COM AMSTERDAM', i < 3 ? 13.49 : 13.99, days)
    )
    apiMocks.apiGet.mockImplementation(async (url: string) =>
      url === '/api/transactions' ? rows : []
    )
    ;(await mountOne()).click()
    const said = (id: string) =>
      host.querySelector(`[data-test-id="sub-scan-evidence-${id}"]`)?.textContent
    expect(said('amounts')).toMatch(/13[.,]49.*, then .*13[.,]99.* since /)
    expect(said('amounts')).toContain(dayText(isoDaysAgo(40)))
    expect(said('gaps')).toBe('30 to 60 days apart, 3 of 4 monthly')
  })

  it('says one number for gaps that are all as long, in a rhythm it has no name for', async () => {
    apiMocks.apiGet.mockImplementation(async (url: string) =>
      url === '/api/transactions'
        ? [97, 52, 7].map((days) => charge('NETFLIX.COM AMSTERDAM', 13.99, days))
        : []
    )
    ;(await mountOne()).click()
    expect(host.querySelector('[data-test-id="sub-scan-evidence-gaps"]')?.textContent).toBe(
      '45 days apart, no regular period'
    )
  })

  it('shows the newest six of many, and all of them when asked', async () => {
    const days = Array.from({ length: 12 }, (_, i) => 5 + 30 * (11 - i))
    apiMocks.apiGet.mockImplementation(async (url: string) =>
      url === '/api/transactions' ? days.map((d) => charge('NETFLIX.COM AMSTERDAM', 13.99, d)) : []
    )
    ;(await mountOne()).click()
    const shown = () => host.querySelectorAll('[data-test-id="sub-scan-evidence-charge"]')
    expect(shown()).toHaveLength(6)
    expect(shown()[0].textContent).toContain(dayText(isoDaysAgo(5)))
    const all = host.querySelector<HTMLElement>('[data-test-id="sub-scan-evidence-all"]')!
    expect(all.textContent).toBe('All 12 charges')
    all.click()
    expect(shown()).toHaveLength(12)
    expect(host.querySelector('[data-test-id="sub-scan-evidence-all"]')).toBeNull()
  })

  it('links each charge to its day and account on Transactions when the host can close', async () => {
    const onOpen = vi.fn()
    const toggle = await mountOne({ onOpenTransaction: onOpen })
    toggle.click()
    const links = [
      ...host.querySelectorAll<HTMLAnchorElement>('[data-test-id="sub-scan-evidence-charge"] a'),
    ]
    expect(links).toHaveLength(3)
    const day = gymRows()[2].date
    expect(links[0].getAttribute('href')).toBe(`#transactions?from=${day}&to=${day}&accountId=41`)
    expect(links[0].getAttribute('aria-label')).toContain('Open in Transactions')
    links[0].addEventListener('click', (e) => {
      e.preventDefault()
    })
    links[0].click()
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('still scans when the accounts cannot be read', async () => {
    apiMocks.apiGet.mockImplementation(async (url: string) => {
      if (url === '/api/transactions') return gymRows()
      if (url === '/api/accounts') throw new Error('offline')
      return []
    })
    const toggle = await mountOne()
    toggle.click()
    expect(host.querySelectorAll('[data-test-id="sub-scan-evidence-charge"]')).toHaveLength(3)
  })
})

// The audit's yearly row: a yearly renewal, a store purchase and a small charge under one brand, so
// the scan guessed monthly from the latest charge. Set to yearly at the renewal's price, the row
// still sent the monthly guess's date, and the bill read due in 25 days.
describe('a row whose price or period is changed', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-07-16T12:00:00Z'))
    apiMocks.apiPost.mockResolvedValue({ id: 1 })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  /** The charges from the tests above, and `extra` with them. */
  function withCharges(...extra: ReturnType<typeof charge>[]) {
    apiMocks.apiGet.mockImplementation(async (url: string) => {
      if (url !== '/api/transactions') return []
      return [
        ...[95, 65, 35, 5].map((days) => charge('NETFLIX.COM AMSTERDAM', 13.99, days)),
        ...[95, 65, 35, 5].map((days) => charge('Spotify P0FF8B1C34', 10.99, days)),
        ...extra,
      ]
    })
  }

  const control = (name: string, test: string) =>
    host.querySelector<HTMLElement>(`[data-name="${name}"] [data-test-id="${test}"]`)!
  const period = (name: string) => control(name, 'sub-scan-frequency') as HTMLSelectElement

  const sent = (name: string) =>
    apiMocks.apiPost.mock.calls
      .map(([, body]) => body as { name: string; dueDate: string; frequency: string })
      .find((body) => body.name === name)

  function choose(select: HTMLSelectElement, value: string) {
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
  }

  it('adds with the date of the charge closest to its price, a period of the row on', async () => {
    // The renewal on 20 May, a purchase on 19 June, the latest charge on 10 July.
    withCharges(
      charge('DROPBOX RENEWAL', 119.88, 57),
      charge('DROPBOX', 3.5, 27),
      charge('DROPBOX', 7.25, 6)
    )
    const scan = await mountScan()
    control('Dropbox', 'sub-scan-row-checkbox').click()
    type(price('Dropbox'), '119.88')
    choose(period('Dropbox'), 'yearly')

    expect(await scan.addSelected()).toBe(3)
    expect(sent('Dropbox')).toMatchObject({ frequency: 'yearly', dueDate: '2027-05-20' })
    // A row left as found keeps the date the scan worked out.
    expect(sent('Netflix')).toMatchObject({ frequency: 'monthly', dueDate: '2026-08-11' })
  })

  it('asks whether a find with one charge is monthly or yearly, and adds nothing until told', async () => {
    withCharges(charge('DROPBOX', 119.88, 12))
    const scan = await mountScan()
    const select = period('Dropbox')
    expect(select.value).toBe('')
    expect(describedBy(select)).toBe('One charge so far. Monthly or yearly?')

    const total = () => host.querySelector('[data-test-id="sub-scan-total"]')!.textContent
    expect(total()).toMatch(/24[.,]98.* a month2 selected$/)
    control('Dropbox', 'sub-scan-row-checkbox').click()
    // A sum without the one that has no period yet would read as all three of them.
    expect(total()).toBe('3 selected')
    expect(await scan.addSelected()).toBe(0)
    expect(apiMocks.apiPost).not.toHaveBeenCalled()
    expect(select.getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(select)

    choose(select, 'yearly')
    // 13.99 and 10.99 a month, and a twelfth of 119.88.
    expect(total()).toMatch(/34[.,]97.* a month3 selected$/)
    expect(await scan.addSelected()).toBe(3)
    expect(sent('Dropbox')).toMatchObject({ frequency: 'yearly', dueDate: '2027-07-04' })
  })

  it('sums each currency on its own', async () => {
    withCharges(
      ...[95, 65, 35, 5].map((days) => ({ ...charge('DROPBOX', 10, days), currency: 'USD' }))
    )
    const scan = await mountScan(3)
    expect(scan.chosenCount()).toBe(3)
    const total = host.querySelector('[data-test-id="sub-scan-total"] b')!.textContent!
    expect(total).toMatch(/24[.,]98/)
    expect(total).toMatch(/10[.,]00/)
    expect(total).toContain(' + ')
    expect(total).not.toMatch(/34[.,]98/)
  })
})

describe('bills the person already has under another name', () => {
  /** The day `days` ago, as a charge is dated. */
  const daysAgo = (days: number) =>
    new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)

  /** A charge with an id, `days` ago. */
  const withId = (id: number, description: string, amount: number, days: number) => ({
    ...charge(description, amount, days),
    id,
  })

  /** Four monthly payments to a lettings company, the latest 5 days ago. */
  const lettings = [95, 65, 35, 5].map((days, i) =>
    withId(11 + i, 'BRAMBLE LETTINGS LTD', 950, days)
  )

  /** "Rent", set up with next month's date: monthly, on the day the lettings charges come. */
  const rentBill = (fields: Record<string, unknown> = {}) => {
    const next = new Date(`${daysAgo(5)}T00:00:00Z`)
    next.setUTCMonth(next.getUTCMonth() + 1)
    return {
      id: 7,
      name: 'Rent',
      type: 'bill',
      amount: 950,
      frequency: 'monthly',
      due_date: next.toISOString().slice(0, 10),
      payee_pattern: null,
      profile_id: 1,
      is_active: 1,
      ...fields,
    }
  }

  function answer(replies: Record<string, unknown>) {
    apiMocks.apiGet.mockImplementation(async (url: string) => {
      const reply = replies[url]
      if (reply instanceof Error) throw reply
      return reply ?? []
    })
  }

  async function mount(rowName: string): Promise<Exposed> {
    let exposed: Exposed | undefined
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(
      () => (
        <SubscriptionScanPanel
          active={() => true}
          expose={(api) => {
            exposed = api
          }}
        />
      ),
      host
    )
    await vi.waitFor(() => {
      expect(host.querySelector(`[data-name="${rowName}"]`)).not.toBeNull()
    })
    return exposed!
  }

  const rowOf = (name: string) => host.querySelector<HTMLElement>(`[data-name="${name}"]`)!
  const metaOf = (name: string) =>
    rowOf(name).querySelector('[data-test-id="sub-scan-meta"]')?.textContent ?? ''
  const linkButton = (name: string) =>
    rowOf(name).querySelector<HTMLButtonElement>('[data-test-id="sub-scan-link"]')

  it('offers to link a find to the bill it looks like, unticked, and one tap links it', async () => {
    answer({ '/api/transactions': lettings, '/api/bills': [rentBill({ name: 'Bramble flat' })] })
    apiMocks.apiPut.mockResolvedValue({ ok: true })
    const scan = await mount('BRAMBLE LETTINGS LTD')

    const row = rowOf('BRAMBLE LETTINGS LTD')
    expect(
      row.querySelector<HTMLInputElement>('[data-test-id="sub-scan-row-checkbox"]')!.checked
    ).toBe(false)
    expect(scan.chosenCount()).toBe(0)
    expect(row.querySelector('[data-test-id="sub-scan-lookalike"]')?.textContent).toContain(
      'Looks like your Bramble flat bill'
    )
    expect(linkButton('BRAMBLE LETTINGS LTD')?.getAttribute('aria-label')).toBe(
      'Link to Bramble flat'
    )

    linkButton('BRAMBLE LETTINGS LTD')!.click()
    await vi.waitFor(() => {
      expect(metaOf('BRAMBLE LETTINGS LTD')).toContain('Tracked as Bramble flat')
    })
    expect(apiMocks.apiPut).toHaveBeenCalledTimes(1)
    expect(apiMocks.apiPut).toHaveBeenCalledWith(
      '/api/bills/7',
      { payee_pattern: 'bramble lettings' },
      { profileId: 1 }
    )
    expect(apiMocks.showToast).toHaveBeenCalledWith(
      'Linked to "Bramble flat".',
      'success',
      expect.objectContaining({ action: expect.objectContaining({ label: 'Undo' }) })
    )
    expect(linkButton('BRAMBLE LETTINGS LTD')).toBeNull()
  })

  // Review finding 1: a wrong link taught the bill another payee's words, and nothing undid it.
  it("Undo in the toast takes the payee words off the bill again, in the bill's profile", async () => {
    answer({
      '/api/transactions': lettings,
      '/api/bills': [rentBill({ name: 'Bramble flat', profile_id: null })],
    })
    apiMocks.apiPut.mockResolvedValue({ ok: true })
    await mount('BRAMBLE LETTINGS LTD')
    linkButton('BRAMBLE LETTINGS LTD')!.click()
    await vi.waitFor(() => {
      expect(metaOf('BRAMBLE LETTINGS LTD')).toContain('Tracked as Bramble flat')
    })
    const linked = apiMocks.showToast.mock.calls.find(
      ([message]) => message === 'Linked to "Bramble flat".'
    )
    const undo = (linked?.[2] as { action?: { label: string; onClick: () => void } } | undefined)
      ?.action
    expect(undo?.label).toBe('Undo')

    // Review S3: the words had already let the matcher pay the bill with the payee's charges.
    // Undo asks the runtime to take those back with the words, in one write.
    apiMocks.apiPost.mockResolvedValue({ ok: true, dropped: 1 })
    undo!.onClick()
    await vi.waitFor(() => {
      expect(linkButton('BRAMBLE LETTINGS LTD')?.getAttribute('aria-label')).toBe(
        'Link to Bramble flat'
      )
    })
    expect(apiMocks.apiPost).toHaveBeenCalledWith(
      '/api/bills/7/forget-payee',
      {},
      { profileId: null }
    )
    expect(apiMocks.apiPut).toHaveBeenCalledTimes(1)
    expect(metaOf('BRAMBLE LETTINGS LTD')).not.toContain('Tracked')
  })

  // Review finding 7: a ticked row whose link was on its way was still added, a second bill for the
  // payee the link was teaching its bill.
  it('leaves a row out of the add while its link is on its way', async () => {
    answer({ '/api/transactions': lettings, '/api/bills': [rentBill({ name: 'Bramble flat' })] })
    let answerPut = (): void => undefined
    apiMocks.apiPut.mockImplementation(
      () =>
        new Promise((resolve) => {
          answerPut = () => {
            resolve({ ok: true })
          }
        })
    )
    const scan = await mount('BRAMBLE LETTINGS LTD')
    rowOf('BRAMBLE LETTINGS LTD')
      .querySelector<HTMLInputElement>('[data-test-id="sub-scan-row-checkbox"]')!
      .click()
    expect(scan.chosenCount()).toBe(1)

    linkButton('BRAMBLE LETTINGS LTD')!.click()
    expect(scan.chosenCount()).toBe(0)
    expect(await scan.addSelected()).toBe(0)
    expect(apiMocks.apiPost).not.toHaveBeenCalled()

    answerPut()
    await vi.waitFor(() => {
      expect(metaOf('BRAMBLE LETTINGS LTD')).toContain('Tracked as Bramble flat')
    })
  })

  it("says the server's words when the link is refused, and its own when nothing answered", async () => {
    answer({ '/api/transactions': lettings, '/api/bills': [rentBill({ name: 'Bramble flat' })] })
    apiMocks.apiPut.mockRejectedValueOnce(new ApiError(403, "You don't have access to that."))
    await mount('BRAMBLE LETTINGS LTD')

    linkButton('BRAMBLE LETTINGS LTD')!.click()
    const failure = () =>
      rowOf('BRAMBLE LETTINGS LTD').querySelector('[data-test-id="sub-scan-link-error"]')
        ?.textContent
    await vi.waitFor(() => {
      expect(failure()).toBe("You don't have access to that.")
    })
    expect(metaOf('BRAMBLE LETTINGS LTD')).not.toContain('Tracked')

    apiMocks.apiPut.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    linkButton('BRAMBLE LETTINGS LTD')!.click()
    await vi.waitFor(() => {
      expect(failure()).toBe("Couldn't link it. Try again.")
    })
  })

  // A bill whose name shares no word with the find is never offered on its own: a link teaches the
  // bill the find's words, which may be anyone's. The person picks it.
  it('offers a bill the find shares no word with only behind Link to a bill, and links the pick', async () => {
    answer({ '/api/transactions': lettings, '/api/bills': [rentBill()] })
    apiMocks.apiPut.mockResolvedValue({ ok: true })
    await mount('BRAMBLE LETTINGS LTD')
    const row = rowOf('BRAMBLE LETTINGS LTD')
    expect(row.querySelector('[data-test-id="sub-scan-lookalike"]')).toBeNull()
    expect(linkButton('BRAMBLE LETTINGS LTD')).toBeNull()
    expect(row.querySelector('[data-test-id="sub-scan-pick-bill"]')).toBeNull()

    menuItem('BRAMBLE LETTINGS LTD', 'sub-scan-pick-open')!.click()
    const picks = () => [
      ...rowOf('BRAMBLE LETTINGS LTD').querySelectorAll<HTMLButtonElement>(
        '[data-test-id="sub-scan-pick-bill"]'
      ),
    ]
    await vi.waitFor(() => {
      expect(picks().map((b) => b.getAttribute('aria-label'))).toEqual(['Link to Rent'])
    })
    // The bills come out lower in the row: focus goes to them, and the menu does not offer them again.
    expect(document.activeElement).toBe(picks()[0])
    expect(menuItem('BRAMBLE LETTINGS LTD', 'sub-scan-pick-open')).toBeNull()
    picks()[0]!.click()
    await vi.waitFor(() => {
      expect(metaOf('BRAMBLE LETTINGS LTD')).toContain('Tracked as Rent')
    })
    expect(apiMocks.apiPut).toHaveBeenCalledWith(
      '/api/bills/7',
      { payee_pattern: 'bramble lettings' },
      { profileId: 1 }
    )
  })

  it('takes a find off the bill whose payee words track it, ticked to add as its own bill', async () => {
    answer({
      '/api/transactions': lettings,
      '/api/bills': [rentBill({ name: 'Apple', amount: 2.99, payee_pattern: 'bramble lettings' })],
    })
    apiMocks.apiPost.mockResolvedValue({ ok: true, dropped: 0 })
    const scan = await mount('BRAMBLE LETTINGS LTD')
    expect(metaOf('BRAMBLE LETTINGS LTD')).toContain('Tracked as Apple')
    expect(scan.chosenCount()).toBe(0)
    const not = menuItem('BRAMBLE LETTINGS LTD', 'sub-scan-not-bill')
    expect(not?.textContent).toBe('Not Apple')

    not!.click()
    await vi.waitFor(() => {
      expect(metaOf('BRAMBLE LETTINGS LTD')).not.toContain('Tracked')
    })
    expect(apiMocks.apiPost).toHaveBeenCalledWith('/api/bills/7/forget-payee', {}, { profileId: 1 })
    expect(apiMocks.apiPost).toHaveBeenCalledTimes(1)
    expect(scan.chosenCount()).toBe(1)
    expect(apiMocks.showToast).toHaveBeenCalledWith(
      'No longer tracked as Apple.',
      'success',
      expect.anything()
    )
  })

  it('takes back the links of a find whose charges pay a bill of another name', async () => {
    answer({
      '/api/transactions': lettings,
      '/api/bills': [rentBill({ id: 8, name: 'Flat', amount: 400 })],
      '/api/bills/linked-transactions': {
        links: [
          { bill_id: 8, transaction_id: 13 },
          { bill_id: 8, transaction_id: 14 },
        ],
      },
    })
    apiMocks.apiPost.mockImplementation(async (url: string, body: { transactionId?: number }) => {
      // The second link was taken back already: the row still comes off the bill.
      if (body.transactionId === 14) throw new ApiError(409, 'That payment was undone already.')
      return { ok: true }
    })
    await mount('BRAMBLE LETTINGS LTD')
    menuItem('BRAMBLE LETTINGS LTD', 'sub-scan-not-bill')!.click()
    await vi.waitFor(() => {
      expect(metaOf('BRAMBLE LETTINGS LTD')).not.toContain('Tracked')
    })
    const urls = apiMocks.apiPost.mock.calls.map(([url, body]) => [url, body])
    expect(urls).toEqual([
      ['/api/bills/8/mark-unpaid', { transactionId: 13 }],
      ['/api/bills/8/mark-unpaid', { transactionId: 14 }],
    ])
  })

  it('says why under the row when the bill cannot let go of it', async () => {
    answer({
      '/api/transactions': lettings,
      '/api/bills': [rentBill({ name: 'Apple', amount: 2.99, payee_pattern: 'bramble lettings' })],
    })
    apiMocks.apiPost.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await mount('BRAMBLE LETTINGS LTD')
    menuItem('BRAMBLE LETTINGS LTD', 'sub-scan-not-bill')!.click()
    await vi.waitFor(() => {
      expect(
        rowOf('BRAMBLE LETTINGS LTD').querySelector('[data-test-id="sub-scan-link-error"]')
          ?.textContent
      ).toBe("Couldn't take it off that bill. Try again.")
    })
    expect(metaOf('BRAMBLE LETTINGS LTD')).toContain('Tracked as Apple')
  })

  // Review of 6.0.1: the runtime judges payee words on the profile's rows as they are now. Words it
  // refuses no longer fail the add: the bill goes without them, by its name.
  it('adds the bill without the payee words when the runtime refuses them', async () => {
    answer({ '/api/transactions': lettings })
    apiMocks.apiPost.mockImplementation(async (url: string, body: Record<string, unknown>) => {
      if (url === '/api/bills' && 'payee_pattern' in body) {
        throw new ApiError(400, 'These words are on charges to many different payees.', {
          payee_pattern: 'These words are on charges to many different payees.',
        })
      }
      if (url === '/api/bills') return { id: 40 }
      return { ok: true }
    })
    const scan = await mount('BRAMBLE LETTINGS LTD')
    expect(scan.chosenCount()).toBe(1)
    expect(await scan.addSelected()).toBe(1)
    const sent = apiMocks.apiPost.mock.calls.filter(([url]) => url === '/api/bills')
    expect(sent).toHaveLength(2)
    expect(sent[0]![1]).toHaveProperty('payee_pattern', 'bramble lettings')
    expect(sent[1]![1]).not.toHaveProperty('payee_pattern')
    expect(notice()).toBe('')
  })

  it('reads a find whose charge pays a bill of another name as tracked by that bill', async () => {
    answer({
      '/api/transactions': lettings,
      '/api/bills': [rentBill({ id: 8, name: 'Flat', amount: 400 })],
      '/api/bills/linked-transactions': { links: [{ bill_id: 8, transaction_id: 13 }] },
    })
    await mount('BRAMBLE LETTINGS LTD')
    expect(metaOf('BRAMBLE LETTINGS LTD')).toContain('Tracked as Flat')
    expect(linkButton('BRAMBLE LETTINGS LTD')).toBeNull()
  })

  it("reads a find whose charge is linked to a loan as the loan's, with nothing to add or link", async () => {
    answer({
      '/api/transactions': lettings,
      '/api/bills/linked-transactions': {
        links: [],
        loans: [{ loan_id: 3, name: 'Flat loan', transaction_id: 13 }],
      },
    })
    const scan = await mount('BRAMBLE LETTINGS LTD')
    expect(metaOf('BRAMBLE LETTINGS LTD')).toContain('Tracked as Flat loan')
    expect(scan.chosenCount()).toBe(0)
    const row = rowOf('BRAMBLE LETTINGS LTD')
    for (const id of ['sub-scan-not-bill', 'sub-scan-loan-payment']) {
      expect(row.querySelector(`[data-test-id="${id}"]`), id).toBeNull()
    }
  })

  it('scans all the same when the linked charges cannot be read', async () => {
    answer({
      '/api/transactions': lettings,
      '/api/bills/linked-transactions': new ApiError(500, 'Something went wrong.'),
    })
    const scan = await mount('BRAMBLE LETTINGS LTD')
    expect(metaOf('BRAMBLE LETTINGS LTD')).not.toContain('Tracked')
    expect(scan.found()).toBe(1)
  })

  it("adds a bill with the payee's words, anchored on the latest charge, and links that charge", async () => {
    const netflix = [95, 65, 35, 5].map((days, i) =>
      withId(1 + i, 'NETFLIX.COM AMSTERDAM', 13.99, days)
    )
    // The latest charge 40 days ago: a period on from it is past, so the row's date rolls on.
    const spotify = [100, 70, 40].map((days, i) =>
      withId(21 + i, 'Spotify P0FF8B1C34', 10.99, days)
    )
    answer({
      '/api/transactions': [...netflix, ...spotify],
      // The matcher linked the charge before Mark paid did: the new bill holds it.
      '/api/bills/31/payments': { payments: [{ id: 9, bill_id: 31, transaction_id: 4 }] },
    })
    apiMocks.apiPost.mockImplementation(async (url: string, body: { name?: string }) => {
      if (url === '/api/bills') return { id: body.name === 'Netflix' ? 31 : 32 }
      throw new ApiError(409, BILL_PAYMENT_MESSAGES.alreadyPaid)
    })
    const scan = await mount('Netflix')
    expect(scan.chosenCount()).toBe(2)

    expect(await scan.addSelected()).toBe(2)

    const sentBill = (name: string) =>
      apiMocks.apiPost.mock.calls.find(
        ([url, body]) => url === '/api/bills' && (body as { name: string }).name === name
      )?.[1]
    expect(sentBill('Netflix')).toMatchObject({ dueDate: daysAgo(5), frequency: 'monthly' })
    expect(apiMocks.apiPost).toHaveBeenCalledWith(
      '/api/bills/31/mark-paid',
      { transactionId: 4 },
      { profileId: 1 }
    )
    const rolled = sentBill('Spotify') as { dueDate: string }
    expect(rolled.dueDate > localToday()).toBe(true)
    // Review finding 2: a bill whose name names its charges keeps no payee words, as the matcher's
    // first link teaches none (patternToLearn): 'netflix com' would miss a later "PAYPAL *NETFLIX".
    expect(sentBill('Netflix')).not.toHaveProperty('payee_pattern')
    expect(sentBill('Spotify')).not.toHaveProperty('payee_pattern')
    expect(
      apiMocks.apiPost.mock.calls.filter(([url]) => url === '/api/bills/32/mark-paid')
    ).toEqual([])
    // The 409 is quiet: both were added, and nothing failed.
    expect(errorToasts()).toEqual([])
    expect(notice()).toBe('')
    expect(apiMocks.apiPut).not.toHaveBeenCalled()
    expect(host.querySelector('[data-test-id="sub-scan-add-note"]')).toBeNull()
    expect(apiMocks.showToast).toHaveBeenCalledWith('2 subscriptions added', 'success')
  })

  // Review finding 4: a 409 can also mean another bill holds the charge. The new bill was left due
  // on that charge's past date, overdue from the start.
  it("moves the bill to the row's date when another bill holds its latest charge, and says so", async () => {
    const netflix = [95, 65, 35, 5].map((days, i) =>
      withId(1 + i, 'NETFLIX.COM AMSTERDAM', 13.99, days)
    )
    answer({ '/api/transactions': netflix, '/api/bills/31/payments': { payments: [] } })
    apiMocks.apiPost.mockImplementation(async (url: string) => {
      if (url === '/api/bills') return { id: 31 }
      // Known by its code: the words are for the person, in their language.
      throw Object.assign(new ApiError(409, 'In another language.'), { code: CHARGE_TAKEN })
    })
    apiMocks.apiPut.mockResolvedValue({ ok: true })
    const scan = await mount('Netflix')
    expect(await scan.addSelected()).toBe(1)

    const next = new Date(`${daysAgo(5)}T00:00:00Z`)
    next.setUTCMonth(next.getUTCMonth() + 1)
    const rowDate = next.toISOString().slice(0, 10)
    expect(apiMocks.apiPut).toHaveBeenCalledWith(
      '/api/bills/31',
      { due_date: rowDate },
      { profileId: 1 }
    )
    await vi.waitFor(() => {
      expect(
        rowOf('Netflix').querySelector('[data-test-id="sub-scan-add-note"]')?.textContent
      ).toBe(`Added. Its latest charge pays another bill, so it's due ${dayText(rowDate)}.`)
    })
  })

  it("adds a regular payment with its payee's words: its name is the payee's own text", async () => {
    answer({ '/api/transactions': lettings })
    apiMocks.apiPost.mockResolvedValue({ id: 41 })
    const scan = await mount('BRAMBLE LETTINGS LTD')
    expect(await scan.addSelected()).toBe(1)
    expect(apiMocks.apiPost).toHaveBeenCalledWith(
      '/api/bills',
      expect.objectContaining({ name: 'BRAMBLE LETTINGS LTD', payee_pattern: 'bramble lettings' }),
      { profileId: 1 }
    )
  })

  it('links the charge in the profile the bill went to, if the profile changes during the add', async () => {
    const netflix = [95, 65, 35, 5].map((days, i) =>
      withId(1 + i, 'NETFLIX.COM AMSTERDAM', 13.99, days)
    )
    answer({ '/api/transactions': netflix })
    localStorage.setItem('currentProfileId', '1')
    apiMocks.apiPost.mockImplementation(async (url: string) => {
      // The person switches profile while the bill is being added.
      if (url === '/api/bills') {
        localStorage.setItem('currentProfileId', '2')
        return { id: 31 }
      }
      return { ok: true }
    })
    try {
      const scan = await mount('Netflix')
      expect(await scan.addSelected()).toBe(1)
      expect(apiMocks.apiPost).toHaveBeenCalledWith(
        '/api/bills/31/mark-paid',
        { transactionId: 4 },
        { profileId: 1 }
      )
    } finally {
      localStorage.removeItem('currentProfileId')
    }
  })

  // Review finding 5: the charges are the profile's that was active when the scan ran. Another tab
  // switching profile before Add sent the bill to that other profile.
  it('adds to the profile the scan read, though another tab switched profile since', async () => {
    const netflix = [95, 65, 35, 5].map((days, i) =>
      withId(1 + i, 'NETFLIX.COM AMSTERDAM', 13.99, days)
    )
    answer({ '/api/transactions': netflix })
    localStorage.setItem('currentProfileId', '1')
    apiMocks.apiPost.mockImplementation(async (url: string) =>
      url === '/api/bills' ? { id: 31 } : { ok: true }
    )
    try {
      const scan = await mount('Netflix')
      localStorage.setItem('currentProfileId', '2')
      expect(await scan.addSelected()).toBe(1)
      expect(apiMocks.apiPost).toHaveBeenCalledWith(
        '/api/bills',
        expect.objectContaining({ name: 'Netflix' }),
        { profileId: 1 }
      )
      expect(apiMocks.apiPost).toHaveBeenCalledWith(
        '/api/bills/31/mark-paid',
        { transactionId: 4 },
        { profileId: 1 }
      )
    } finally {
      localStorage.removeItem('currentProfileId')
    }
  })
})

describe('a find that pays a loan', () => {
  const PROFILE = 4

  // The picker loads on demand (LoanPaymentAction). Loaded here, so the test that it is not offered
  // fails when the check breaks, whatever ran first.
  beforeAll(async () => {
    await import('../../features/loans/LoanPaymentPicker')
  })

  beforeEach(() => {
    localStorage.setItem('currentProfileId', String(PROFILE))
    apiMocks.apiGet.mockImplementation(async (url: string) => {
      if (url === '/api/transactions') {
        return [95, 65, 35, 5].map((days, index) => ({
          ...charge('NORTHWIND BANK LOAN 0091', 640, days),
          id: 70 + index,
          account_id: 12,
        }))
      }
      if (url === '/api/loans') return [{ id: 3, name: 'Car loan', profile_id: PROFILE }]
      if (url === '/api/bills/linked-transactions') return { links: [] }
      return []
    })
    apiMocks.apiPost.mockImplementation(async (url: string) =>
      url === '/api/bills' ? { id: 90 } : { ok: true }
    )
  })

  afterEach(() => {
    localStorage.removeItem('currentProfileId')
  })

  /** "This is a loan payment" in the menu of the one find, which is opened for it. */
  const loanItem = () => {
    const name = host.querySelector('[data-name]')?.getAttribute('data-name')
    return name ? menuItem(name, 'sub-scan-loan-payment') : null
  }

  it('offers "This is a loan payment", and links every charge the scan found to the loan picked', async () => {
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(() => <SubscriptionScanPanel active={() => true} />, host)
    const button = await vi.waitFor(() => {
      const found = loanItem()
      expect(found).not.toBeNull()
      return found!
    })
    expect(button.textContent).toBe('This is a loan payment')
    button.click()
    const choice = await vi.waitFor(() => {
      const found = document.querySelector<HTMLElement>('[data-test-id="loan-payment-choice"]')
      expect(found).not.toBeNull()
      return found!
    })
    expect(apiMocks.apiGet).toHaveBeenCalledWith('/api/loans', 'active', { profileId: PROFILE })
    choice.click()
    await vi.waitFor(() => {
      expect(
        apiMocks.apiPost.mock.calls.filter(([url]) => String(url).endsWith('/mark-paid'))
      ).toHaveLength(4)
    })

    const [, bill, options] = apiMocks.apiPost.mock.calls.find(([url]) => url === '/api/bills')!
    expect(bill).toMatchObject({ name: 'Car loan', amount: 640, loan_id: 3, account_id: 12 })
    expect(options).toEqual({ profileId: PROFILE })
    const linked = apiMocks.apiPost.mock.calls
      .filter(([url]) => String(url).endsWith('/mark-paid'))
      .map(([, body, o]) => [(body as { transactionId: number }).transactionId, o])
    // Oldest first, each in the scan's profile.
    expect(linked).toEqual([70, 71, 72, 73].map((id) => [id, { profileId: PROFILE }]))
    await vi.waitFor(() => {
      expect(host.textContent).toContain('Car loan')
    })
  })

  /** Presses "This is a loan payment" on the find, then the one loan there. */
  async function linkToTheLoan(): Promise<HTMLElement> {
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(() => <SubscriptionScanPanel active={() => true} />, host)
    const find = (id: string) =>
      vi.waitFor(() => {
        const found = document.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
        expect(found).not.toBeNull()
        return found!
      })
    await find('sub-scan-more')
    loanItem()!.click()
    ;(await find('loan-payment-choice')).click()
    await vi.waitFor(() => {
      expect(document.querySelector('[data-test-id="loan-payment-picker"]')).toBeNull()
    })
    return host
  }
  /** The loan's history, whose months of `linked` other payments pay. */
  const historyWith = (due: string[], linked: string[]) => ({
    loan_id: 3,
    today: isoDaysAgo(0),
    due: due.map((due_date, i) => ({
      due_date,
      month: i + 1,
      expected: 640,
      before_history: false,
    })),
    next: null,
    linked: linked.map((due_date, i) => ({
      source: 'loan',
      id: 200 + i,
      transaction_id: 300 + i,
      due_date,
      stored_due_date: due_date,
      role: 'installment',
      amount: 640,
      charge: null,
      run_id: 'run-1',
      created_at: null,
      add_to_plan: false,
    })),
    found: [],
    questions: [],
    not_found: [],
    counts: { due: due.length, linked: linked.length, found: 0, asked: 0, not_found: 0 },
  })
  const answerWith = (history: unknown) => {
    const base = apiMocks.apiGet.getMockImplementation()!
    apiMocks.apiGet.mockImplementation(async (url: string, ...rest: unknown[]) =>
      url === '/api/loans/3/history' ? history : base(url, ...rest)
    )
    apiMocks.apiPost.mockImplementation(async () => ({ run_id: 'run-9' }))
  }

  it("says the find is the loan's once its months took the charges, with no bill", async () => {
    const due = [95, 65, 35, 5].map((days) => isoDaysAgo(days))
    // The newest month is paid already, so the others go to the loan itself.
    answerWith(historyWith(due, due.slice(-1)))
    const panel = await linkToTheLoan()
    const [url, body] = apiMocks.apiPost.mock.calls.at(-1)! as [string, { links: unknown[] }]
    expect(url).toBe('/api/loans/3/payments')
    expect(body.links).toHaveLength(3)
    await vi.waitFor(() => {
      expect(loanItem()).toBeNull()
    })
    expect(panel.textContent).toContain('Car loan')
  })

  it('offers the find again once Undo took its months back', async () => {
    const due = [95, 65, 35, 5].map((days) => isoDaysAgo(days))
    answerWith(historyWith(due, due.slice(-1)))
    await linkToTheLoan()
    await vi.waitFor(() => {
      expect(loanItem()).toBeNull()
    })
    apiMocks.apiDelete.mockResolvedValue({ ok: true })
    apiMocks.showToast.mock.calls.at(-1)![2].action.onClick()
    await vi.waitFor(() => {
      expect(loanItem()).not.toBeNull()
    })
  })

  it('leaves the find as it is when none of its charges could be linked', async () => {
    const due = [95, 65, 35, 5].map((days) => isoDaysAgo(days))
    answerWith(historyWith(due, due))
    const panel = await linkToTheLoan()
    expect(apiMocks.apiPost).not.toHaveBeenCalled()
    expect(loanItem()).not.toBeNull()
    expect(panel.textContent).not.toContain('Car loan')
  })

  it('leaves the find as it is when another loan took all of its charges meanwhile', async () => {
    const due = [95, 65, 35, 5].map((days) => isoDaysAgo(days))
    answerWith(historyWith(due, []))
    const base = apiMocks.apiGet.getMockImplementation()!
    let opened = false
    apiMocks.apiGet.mockImplementation(async (url: string, ...rest: unknown[]) => {
      // The scan reads them first, with nothing linked yet; the press reads them again.
      if (url === '/api/loans') opened = true
      if (url !== '/api/bills/linked-transactions' || !opened) return base(url, ...rest)
      const rows = await base('/api/transactions')
      return {
        links: [],
        loans: rows.map((row: { id: number }) => ({
          loan_id: 4,
          name: 'Boat loan',
          transaction_id: row.id,
        })),
      }
    })
    await linkToTheLoan()
    expect(apiMocks.showToast.mock.calls.at(-1)![0]).toContain(
      'are on another bill or loan already'
    )
    expect(apiMocks.apiPost).not.toHaveBeenCalled()
    expect(loanItem()).not.toBeNull()
  })

  it("isn't offered on a find in another currency: the bill would take the foreign amount", async () => {
    localStorage.setItem('localCurrency', 'EUR')
    apiMocks.apiGet.mockImplementation(async (url: string) => {
      if (url === '/api/transactions') {
        return [95, 65, 35, 5].map((days, index) => ({
          ...charge('NORTHWIND BANK LOAN 0091', 700, days),
          currency: 'USD',
          amount_local: 640,
          id: 80 + index,
        }))
      }
      if (url === '/api/loans') return [{ id: 3, name: 'Car loan', profile_id: PROFILE }]
      return []
    })
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(() => <SubscriptionScanPanel active={() => true} />, host)
    await vi.waitFor(() => {
      expect(host.textContent).toContain('NORTHWIND BANK')
    })
    expect(loanItem()).toBeNull()
    localStorage.removeItem('localCurrency')
  })
})
