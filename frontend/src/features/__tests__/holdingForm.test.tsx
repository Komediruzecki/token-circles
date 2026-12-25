/**
 * The Portfolio page's form, for a new holding and for an edit, on the page that ships
 * (portfolioRedesign/PortfolioRedesign.tsx), run against the real local-first router on
 * fake-indexeddb. A holding's row opens its drawer, and Edit there opens the form in the drawer's place.
 *
 * A refused save said "Please fill all required fields" or "Failed to save holding" in a toast,
 * with nothing in the dialog marked. Now the form checks the values with the rules both runtimes
 * run (shared/holdingSchema.ts) and says at the question what is wrong, in their words. The one check
 * it cannot make is a merge's: the merged shares are an edit of the holding already there, and the
 * runtime refuses one past one trillion at the shares.
 *
 * Whether a buy of a ticker already held joins it was asked by a dialog over the form, once Add was
 * pressed. The form asks it itself, as soon as the ticker names a holding.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { HOLDING_MESSAGES as M } from '../../../../shared/holdingSchema'
import { answer, asked, choicesOf, saidOf, type, valueOf } from '../../components/lineForm/testing'
import { formatCurrency } from '../../core/api'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { __resetDataVersionsForTest, invalidateEntity } from '../../core/dataVersions'
import { pageAdds } from '../../core/pageAddsRegistry'
import { getDB } from '../../core/storage/idb'
import { removeToast, toasts } from '../../core/toastStore'

type Row = Record<string, unknown>

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeAll(async () => {
  await Promise.all([
    import('../portfolioRedesign/PortfolioRedesign'),
    import('../../core/storage/localApiRouter'),
  ])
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
  for (const toast of toasts()) removeToast(toast.id)

  setProfiles([{ id: 1, name: 'Me' }] as never)
  setCurrentProfile({ id: 1, name: 'Me' } as never)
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
  setPage('portfolio')
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  vi.unstubAllGlobals()
})

/** A holding stored before the page opens, as an older version may have stored it. */
async function seed(values: Row): Promise<void> {
  await (
    await getDB()
  ).add('portfolioHoldings', {
    profile_id: 1,
    ticker: 'EXMPL',
    shares: 10,
    purchase_price: 100,
    purchase_date: '2026-02-10',
    notes: '',
    created_at: '2026-02-10T09:00:00.000Z',
    ...values,
  } as never)
}

async function showPage(): Promise<void> {
  const { default: PortfolioRedesign } = await import('../portfolioRedesign/PortfolioRedesign')
  dispose = render(() => <PortfolioRedesign />, host)
  await vi.waitFor(() => {
    expect(host.querySelector('[data-test-id="page-portfolio"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="loading-state"]')).toBeNull()
  })
}

async function openAdd(): Promise<void> {
  await showPage()
  pageAdds('portfolio')
    .find((a) => a.testId === 'add-holding-btn')!
    .run()
  await vi.waitFor(() => {
    expect(dialog()).not.toBeNull()
  })
}

/** Open the holding's drawer from its row, and the form from its Edit. */
async function openEdit(): Promise<void> {
  await showPage()
  await vi.waitFor(() => {
    expect(host.querySelector('[data-test-id="portfolio-holding-row"]')).not.toBeNull()
  })
  host.querySelector<HTMLElement>('[data-test-id="portfolio-holding-row"]')!.click()
  await vi.waitFor(() => {
    expect(drawer()).not.toBeNull()
  })
  // The drawer says the figures, and no field holds them a second time.
  expect(host.querySelector('form')).toBeNull()
  drawer()!.querySelector<HTMLButtonElement>('[data-test-id="holding-edit-btn"]')!.click()
  await vi.waitFor(() => {
    expect(dialog()).not.toBeNull()
  })
  expect(drawer()).toBeNull()
}

const dialog = () => host.querySelector<HTMLElement>('[data-test-id="portfolio-modal"]')
const drawer = () => host.querySelector<HTMLElement>('[data-test-id="holding-detail-drawer"]')

const field = (label: string) => asked(dialog()!, label) as HTMLInputElement

/** Types a note, whose question is a button until one wants it. */
function note(text: string): void {
  dialog()!.querySelector<HTMLElement>('[data-test-id="line-add-notes"]')?.click()
  type(field('Notes'), text)
}

function submit(): void {
  dialog()!.querySelector<HTMLButtonElement>('button[type="submit"]')!.click()
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 50))

async function holdings(): Promise<Row[]> {
  return (await (await getDB()).getAll('portfolioHoldings')) as Row[]
}

const failureToasts = () =>
  toasts()
    .filter((t) => t.type === 'error' || t.type === 'warning')
    .map((t) => t.message)
const successToasts = () =>
  toasts()
    .filter((t) => t.type === 'success')
    .map((t) => t.message)

/** Fill in a buy of `ticker`. */
function fillBuy(ticker: string, shares: string, price: string, date: string): void {
  type(field('Ticker symbol'), ticker)
  type(field('Shares'), shares)
  type(field('Price per share'), price)
  type(field('Purchase date'), date)
}

describe('adding a holding', () => {
  it('marks a blank ticker, shares, price and date in their words, focuses the ticker, and sends nothing', async () => {
    await openAdd()

    submit()
    await settle()

    const ticker = field('Ticker symbol')
    expect(ticker.getAttribute('aria-invalid')).toBe('true')
    expect(saidOf(ticker)).toBe(M.ticker)
    expect(saidOf(field('Shares'))).toBe(M.shares)
    expect(saidOf(field('Price per share'))).toBe(M.price)
    expect(saidOf(field('Purchase date'))).toBe(M.date)
    expect(document.activeElement).toBe(ticker)
    expect(await holdings()).toEqual([])
    expect(failureToasts()).toEqual([])
  })

  it('marks shares of zero and a price that is not a number, under each', async () => {
    await openAdd()
    fillBuy('sampl', '0', 'cheap', '2026-03-02')

    submit()
    await settle()

    expect(saidOf(field('Shares'))).toBe(M.sharesPositive)
    expect(saidOf(field('Price per share'))).toBe(M.priceNumber)
    expect(document.activeElement).toBe(field('Shares'))
    expect(await holdings()).toEqual([])
    expect(failureToasts()).toEqual([])
  })

  it('takes the mark away once the field is fixed', async () => {
    await openAdd()
    submit()
    await settle()

    type(field('Ticker symbol'), 'sampl')

    expect(field('Ticker symbol').getAttribute('aria-invalid')).toBeNull()
    expect(saidOf(field('Shares'))).toBe(M.shares)
  })

  it('adds a holding with a comma for the decimals, says so, and closes', async () => {
    await openAdd()
    fillBuy('sampl', '2,5', '101,25', '2026-03-02')
    expect(saidOf(field('Price per share'))).toBe(`${formatCurrency(253.125)} in all`)

    submit()

    await vi.waitFor(async () => {
      expect(await holdings()).toEqual([
        expect.objectContaining({
          ticker: 'SAMPL',
          shares: 2.5,
          purchase_price: 101.25,
          purchase_date: '2026-03-02',
        }),
      ])
    })
    await vi.waitFor(() => {
      expect(dialog()).toBeNull()
    })
    expect(successToasts()).toEqual(['Added "SAMPL" to your portfolio.'])
    expect(failureToasts()).toEqual([])
  })
})

describe('a buy of a ticker already held', () => {
  const HELD = 'With the 10 you hold'

  it('is asked about once the ticker names one, with what the two make together', async () => {
    await seed({})
    await openAdd()
    type(field('Ticker symbol'), 'exmp')
    expect(() => field(HELD)).toThrow()

    type(field('Ticker symbol'), 'exmpl')
    expect(choicesOf(field(HELD)).map((c) => c.label)).toEqual(['Merge', 'Keep separate'])

    type(field('Shares'), '2')
    type(field('Price per share'), '110')
    expect(choicesOf(field(HELD)).map((c) => c.label)).toEqual([
      `Merge 12 at ${formatCurrency(101.66666667)}`,
      'Keep separate',
    ])
  })

  it('merges into that holding at the average price, rounded, from the earliest date', async () => {
    await seed({})
    await openAdd()
    fillBuy('exmpl', '2', '110', '2026-01-05')
    answer(dialog()!, HELD, 'merge')

    submit()

    await vi.waitFor(async () => {
      expect(await holdings()).toEqual([
        expect.objectContaining({
          ticker: 'EXMPL',
          shares: 12,
          purchase_price: 101.66666667,
          purchase_date: '2026-01-05',
        }),
      ])
    })
    await vi.waitFor(() => {
      expect(dialog()).toBeNull()
    })
    expect(successToasts()).toEqual([
      `Merged the buy into "EXMPL": 12 shares at an average of ${formatCurrency(101.66666667)}.`,
    ])
  })

  it('is added as a holding of its own when it is kept separate', async () => {
    await seed({})
    await openAdd()
    fillBuy('exmpl', '2', '110', '2026-03-02')
    answer(dialog()!, HELD, 'separate')

    submit()

    await vi.waitFor(async () => {
      expect((await holdings()).map((h) => h.shares)).toEqual([10, 2])
    })
    expect(successToasts()).toEqual(['Added "EXMPL" to your portfolio.'])
  })

  it('saves nothing until that is answered, and says so there', async () => {
    await seed({})
    await openAdd()
    fillBuy('exmpl', '2', '110', '2026-03-02')

    submit()
    await settle()

    expect(saidOf(field(HELD))).toBe('Merge it with the shares you hold, or keep it separate.')
    expect(document.activeElement).toBe(field(HELD))
    expect((await holdings()).map((h) => h.shares)).toEqual([10])
    expect(successToasts()).toEqual([])
  })

  it('asks again for another ticker: an answer is for the holding it was given for', async () => {
    await seed({})
    await seed({ ticker: 'SAMPL', shares: 4 })
    await openAdd()
    fillBuy('exmpl', '2', '110', '2026-03-02')
    answer(dialog()!, HELD, 'merge')

    type(field('Ticker symbol'), 'sampl')

    expect(valueOf(field('With the 4 you hold'))).toBe('')
  })

  it("is not offered as a merge into another profile's holding the household view lists", async () => {
    await (
      await getDB()
    ).add('profiles', { id: 2, name: 'Partner', created_at: '2026-01-01T00:00:00.000Z' })
    localStorage.setItem('selectedProfileIds', '[1,2]')
    await seed({ profile_id: 2 })
    await showPage()
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="portfolio-holding-row"]')).not.toBeNull()
    })
    pageAdds('portfolio')
      .find((a) => a.testId === 'add-holding-btn')!
      .run()
    await vi.waitFor(() => {
      expect(dialog()).not.toBeNull()
    })
    fillBuy('exmpl', '2', '110', '2026-03-02')
    expect(() => field(HELD)).toThrow()

    submit()

    await vi.waitFor(async () => {
      expect((await holdings()).map((h) => [h.profile_id, h.shares])).toEqual([
        [2, 10],
        [1, 2],
      ])
    })
    expect(successToasts()).toEqual(['Added "EXMPL" to your portfolio.'])
    expect(failureToasts()).toEqual([])
  })

  it("marks the shares when the runtime refuses the merged total, in the runtime's words", async () => {
    await seed({ shares: 600_000_000_000 })
    await openAdd()
    fillBuy('exmpl', '500000000000', '110', '2026-03-02')
    answer(dialog()!, 'With the 600000000000 you hold', 'merge')

    submit()

    await vi.waitFor(() => {
      expect(saidOf(field('Shares'))).toBe(M.sharesMax)
    })
    expect(field('Shares').getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(field('Shares'))
    expect(dialog()).not.toBeNull()
    expect((await holdings()).map((h) => h.shares)).toEqual([600_000_000_000])
    expect(failureToasts()).toEqual([])
  })
})

describe('editing a holding', () => {
  it('opens a sum with float error rounded, saves a change, and says so', async () => {
    await seed({ shares: 0.1 + 0.2, purchase_price: (30.3 + 71.4) / 10, notes: 'Plan' })
    await openEdit()
    expect(field('Shares').value).toBe('0.3')
    expect(field('Price per share').value).toBe('10.17')

    note('Paused')
    submit()

    await vi.waitFor(async () => {
      expect(await holdings()).toEqual([
        expect.objectContaining({ ticker: 'EXMPL', notes: 'Paused', purchase_date: '2026-02-10' }),
      ])
    })
    // The form shuts, and the list is read again with the change.
    await vi.waitFor(() => {
      expect(dialog()).toBeNull()
      expect(host.querySelector('[data-test-id="portfolio-holding-row"]')?.textContent).toContain(
        'Paused'
      )
    })
    expect(successToasts()).toEqual(['Saved your changes to "EXMPL".'])
    expect(failureToasts()).toEqual([])
  })

  it('gives the focus back to the holding it was opened from', async () => {
    await seed({ shares: 4 })
    await showPage()
    const row = await vi.waitFor(() => {
      const found = host.querySelector<HTMLElement>('[data-test-id="portfolio-holding-row"]')
      expect(found).not.toBeNull()
      return found!
    })
    const name = row.querySelector<HTMLElement>('[data-test-id="portfolio-row-name"]')!
    name.focus()
    name.click()
    await vi.waitFor(() => {
      expect(drawer()).not.toBeNull()
    })
    drawer()!.querySelector<HTMLElement>('[data-test-id="holding-edit-btn"]')!.click()
    await vi.waitFor(() => {
      expect(dialog()).not.toBeNull()
    })
    type(field('Shares'), '5')
    submit()
    await vi.waitFor(() => {
      expect(dialog()).toBeNull()
      expect(row.children[1]!.textContent).toBe('5')
    })
    expect(document.activeElement).toBe(name)
  })

  it('sends back shares and a price stored past eight decimals as they were, when only the notes change', async () => {
    await seed({ shares: 1.123456789123, purchase_price: 0.000012345678 })
    await openEdit()
    expect(field('Shares').value).toBe('1.123456789123')
    expect(field('Price per share').value).toBe('0.000012345678')

    note('Paused')
    submit()

    await vi.waitFor(async () => {
      expect(await holdings()).toEqual([
        expect.objectContaining({
          shares: 1.123456789123,
          purchase_price: 0.000012345678,
          notes: 'Paused',
        }),
      ])
    })
    expect(failureToasts()).toEqual([])
  })

  it('opens shares below a millionth written out, not as an exponent, and keeps them', async () => {
    await seed({ shares: 0.0000001, purchase_price: 0.00000025 })
    await openEdit()
    expect(field('Shares').value).toBe('0.0000001')
    expect(field('Price per share').value).toBe('0.00000025')

    note('Dust')
    submit()

    await vi.waitFor(async () => {
      expect(await holdings()).toEqual([
        expect.objectContaining({ shares: 0.0000001, purchase_price: 0.00000025, notes: 'Dust' }),
      ])
    })
    expect(failureToasts()).toEqual([])
  })

  it('saves a holding an older version stored, sending its values back as they were', async () => {
    await seed({ ticker: 'EXAMPLE-FUND-CLASS-A.XX', purchase_price: -5 })
    await openEdit()

    note('Still here')
    submit()

    await vi.waitFor(async () => {
      expect(await holdings()).toEqual([
        expect.objectContaining({
          ticker: 'EXAMPLE-FUND-CLASS-A.XX',
          purchase_price: -5,
          notes: 'Still here',
        }),
      ])
    })
    expect(failureToasts()).toEqual([])
  })

  it('marks blank shares and sends nothing', async () => {
    await seed({})
    await openEdit()

    type(field('Shares'), '')
    submit()
    await settle()

    expect(field('Shares').getAttribute('aria-invalid')).toBe('true')
    expect(saidOf(field('Shares'))).toBe(M.shares)
    expect((await holdings())[0]).toMatchObject({ ticker: 'EXMPL', shares: 10 })
    expect(successToasts()).toEqual([])
    expect(failureToasts()).toEqual([])
  })

  it('keeps what is typed when the page reads its list again behind the form', async () => {
    await seed({})
    await openEdit()
    note('Half typed')

    // Written elsewhere: another tab, or a sync.
    const db = await getDB()
    const [stored] = (await db.getAll('portfolioHoldings')) as Row[]
    await db.put('portfolioHoldings', { ...stored, shares: 25 } as never)
    invalidateEntity('portfolio')
    await vi.waitFor(() => {
      expect(host.querySelector('[data-test-id="portfolio-holding-row"]')?.textContent).toContain(
        '25'
      )
    })

    expect(field('Notes').value).toBe('Half typed')
  })
})
