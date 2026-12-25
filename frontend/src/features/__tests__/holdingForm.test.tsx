/**
 * The Portfolio page's form, for a new holding and for an edit, on the page that ships
 * (portfolioRedesign/PortfolioRedesign.tsx), run against the real local-first router on
 * fake-indexeddb. A holding's row opens its drawer, and Edit there opens the form in the drawer's place.
 *
 * A refused save said "Please fill all required fields" or "Failed to save holding" in a toast,
 * with nothing in the dialog marked. Now the dialog checks the values with the rules both runtimes
 * run (shared/holdingSchema.ts) and marks the field in their words. The one check the dialog cannot
 * make is a merge's: the merged shares are an edit of the holding already there, and the runtime
 * refuses one past one trillion at the shares field.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { HOLDING_MESSAGES as M } from '../../../../shared/holdingSchema'
import { formatCurrency } from '../../core/api'
import { setCurrentProfile, setPage, setProfiles } from '../../core/appStore'
import { chooseAlternative, confirmRequests, resolveConfirm } from '../../core/confirmStore'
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
  for (const request of confirmRequests()) resolveConfirm(request.id, false)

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

/** The page, and with `asks` the dialog that asks the merge question, as App has them. */
async function showPage(asks = false): Promise<void> {
  const { default: PortfolioRedesign } = await import('../portfolioRedesign/PortfolioRedesign')
  const { default: ConfirmDialog } = await import('../../components/ConfirmDialog')
  dispose = render(
    () => (
      <>
        <PortfolioRedesign />
        {asks && <ConfirmDialog />}
      </>
    ),
    host
  )
  await vi.waitFor(() => {
    expect(host.querySelector('[data-test-id="page-portfolio"]')).not.toBeNull()
    expect(host.querySelector('[data-test-id="loading-state"]')).toBeNull()
  })
}

async function openAdd(asks = false): Promise<void> {
  await showPage(asks)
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

/** The control under the label that starts with `text`, as a person finds it. */
function field(text: string): HTMLInputElement {
  const label = Array.from(dialog()!.querySelectorAll('label')).find((l) =>
    l.textContent?.trim().startsWith(text)
  )
  if (!label) throw new Error(`no ${text} field`)
  return document.getElementById(label.htmlFor) as HTMLInputElement
}

function type(el: HTMLInputElement, value: string): void {
  el.focus()
  el.value = value
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

function submit(): void {
  dialog()!.querySelector<HTMLButtonElement>('button[type="submit"]')!.click()
}

const describedBy = (el: HTMLElement): string =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' | ')

const settle = () => new Promise((resolve) => setTimeout(resolve, 50))

async function holdings(): Promise<Row[]> {
  return (await (await getDB()).getAll('portfolioHoldings')) as Row[]
}

/** Answer the merge question the dialog asks: Merge, or Add separately. */
async function answerMerge(answer: 'merge' | 'separately'): Promise<string> {
  await vi.waitFor(() => {
    expect(confirmRequests()).toHaveLength(1)
  })
  const [request] = confirmRequests()
  if (answer === 'merge') resolveConfirm(request.id, true)
  else chooseAlternative(request.id)
  return typeof request.message === 'string' ? request.message : request.message.join(' ')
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
  type(field('Ticker Symbol'), ticker)
  type(field('Shares'), shares)
  type(field('Purchase Price'), price)
  type(field('Purchase Date'), date)
}

describe('adding a holding', () => {
  it('marks a blank ticker, shares, price and date in their words, focuses the ticker, and sends nothing', async () => {
    await openAdd()

    submit()
    await settle()

    const ticker = field('Ticker Symbol')
    expect(ticker.getAttribute('aria-invalid')).toBe('true')
    expect(describedBy(ticker)).toBe(M.ticker)
    expect(describedBy(field('Shares'))).toBe(M.shares)
    expect(describedBy(field('Purchase Price'))).toBe(M.price)
    expect(describedBy(field('Purchase Date'))).toBe(M.date)
    expect(document.activeElement).toBe(ticker)
    expect(await holdings()).toEqual([])
    expect(failureToasts()).toEqual([])
  })

  it('marks shares of zero and a price that is not a number, under each', async () => {
    await openAdd()
    fillBuy('sampl', '0', 'cheap', '2026-03-02')

    submit()
    await settle()

    expect(describedBy(field('Shares'))).toBe(M.sharesPositive)
    expect(describedBy(field('Purchase Price'))).toBe(M.priceNumber)
    expect(document.activeElement).toBe(field('Shares'))
    expect(await holdings()).toEqual([])
    expect(failureToasts()).toEqual([])
  })

  it('takes the mark away once the field is fixed', async () => {
    await openAdd()
    submit()
    await settle()

    type(field('Ticker Symbol'), 'sampl')

    expect(field('Ticker Symbol').getAttribute('aria-invalid')).toBeNull()
    expect(describedBy(field('Shares'))).toBe(M.shares)
  })

  it('adds a holding with a comma for the decimals, says so, and closes', async () => {
    await openAdd()
    fillBuy('sampl', '2,5', '101,25', '2026-03-02')
    expect(field('Ticker Symbol').value).toBe('SAMPL')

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
  it('merges into that holding at the average price, rounded, from the earliest date', async () => {
    await seed({})
    await openAdd()
    fillBuy('exmpl', '2', '110', '2026-01-05')

    submit()
    const question = await answerMerge('merge')

    expect(question).toContain('You already hold 10 shares of EXMPL')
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

  it('is added as a holding of its own on Add separately', async () => {
    await seed({})
    await openAdd()
    fillBuy('exmpl', '2', '110', '2026-03-02')

    submit()
    await answerMerge('separately')

    await vi.waitFor(async () => {
      expect((await holdings()).map((h) => h.shares)).toEqual([10, 2])
    })
    expect(successToasts()).toEqual(['Added "EXMPL" to your portfolio.'])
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

    submit()

    await vi.waitFor(async () => {
      expect((await holdings()).map((h) => [h.profile_id, h.shares])).toEqual([
        [2, 10],
        [1, 2],
      ])
    })
    expect(confirmRequests()).toEqual([])
    expect(successToasts()).toEqual(['Added "EXMPL" to your portfolio.'])
    expect(failureToasts()).toEqual([])
  })

  it("marks the shares when the runtime refuses the merged total, in the runtime's words", async () => {
    await seed({ shares: 600_000_000_000 })
    await openAdd()
    fillBuy('exmpl', '500000000000', '110', '2026-03-02')

    submit()
    await answerMerge('merge')

    await vi.waitFor(() => {
      expect(describedBy(field('Shares'))).toBe(M.sharesMax)
    })
    expect(field('Shares').getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(field('Shares'))
    expect(dialog()).not.toBeNull()
    expect((await holdings()).map((h) => h.shares)).toEqual([600_000_000_000])
    expect(failureToasts()).toEqual([])
  })
})

describe('the merge question, answered in its dialog', () => {
  const question = () => document.querySelector<HTMLElement>('[role="alertdialog"]')

  /** Submits a buy of the held ticker and waits for the question. */
  async function ask(): Promise<HTMLElement> {
    await seed({})
    await openAdd(true)
    fillBuy('exmpl', '2', '110', '2026-03-02')
    submit()
    return vi.waitFor(() => {
      expect(question()).not.toBeNull()
      return question()!
    })
  }

  /** Waits for the submit to end: the form no longer busy, or shut. */
  async function submitEnded(): Promise<void> {
    await vi.waitFor(() => {
      expect(dialog()?.querySelector('form')?.getAttribute('aria-busy') ?? 'shut').not.toBe('true')
    })
    await settle()
  }

  /** Nothing saved, and the form still open with the buy as it was typed. */
  async function nothingSaved(): Promise<void> {
    await submitEnded()
    expect(question()).toBeNull()
    expect((await holdings()).map((h) => h.shares)).toEqual([10])
    expect(dialog()).not.toBeNull()
    expect(field('Shares').value).toBe('2')
    expect(field('Purchase Price').value).toBe('110')
    expect(field('Purchase Date').value).toBe('2026-03-02')
    expect(successToasts()).toEqual([])
  }

  it('saves nothing on Escape, and the form keeps what was typed', async () => {
    await ask()
    ;(document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    )
    await nothingSaved()
  })

  it('saves nothing on a click outside it, or on Cancel', async () => {
    const asked = await ask()
    asked.parentElement!.click()
    await nothingSaved()

    submit()
    await vi.waitFor(() => {
      expect(question()).not.toBeNull()
    })
    question()!.querySelector<HTMLButtonElement>('[data-test-id="confirm-cancel"]')!.click()
    await nothingSaved()
  })

  it('offers Merge, Add separately and Cancel, and Add separately adds a holding of its own', async () => {
    const asked = await ask()
    expect([...asked.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Cancel',
      'Add separately',
      'Merge',
    ])
    asked.querySelector<HTMLButtonElement>('[data-test-id="confirm-alternative"]')!.click()

    await vi.waitFor(async () => {
      expect((await holdings()).map((h) => h.shares)).toEqual([10, 2])
    })
    expect(successToasts()).toEqual(['Added "EXMPL" to your portfolio.'])
  })
})

describe('editing a holding', () => {
  it('opens a sum with float error rounded, saves a change, and says so', async () => {
    await seed({ shares: 0.1 + 0.2, purchase_price: (30.3 + 71.4) / 10, notes: 'Plan' })
    await openEdit()
    expect(field('Shares').value).toBe('0.3')
    expect(field('Purchase Price').value).toBe('10.17')

    type(field('Notes'), 'Paused')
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

  it('sends back shares and a price stored past eight decimals as they were, when only the notes change', async () => {
    await seed({ shares: 1.123456789123, purchase_price: 0.000012345678 })
    await openEdit()
    expect(field('Shares').value).toBe('1.123456789123')
    expect(field('Purchase Price').value).toBe('0.000012345678')

    type(field('Notes'), 'Paused')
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
    expect(field('Purchase Price').value).toBe('0.00000025')

    type(field('Notes'), 'Dust')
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

    type(field('Notes'), 'Still here')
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
    expect(describedBy(field('Shares'))).toBe(M.shares)
    expect((await holdings())[0]).toMatchObject({ ticker: 'EXMPL', shares: 10 })
    expect(successToasts()).toEqual([])
    expect(failureToasts()).toEqual([])
  })

  it('keeps what is typed when the page reads its list again behind the form', async () => {
    await seed({})
    await openEdit()
    type(field('Notes'), 'Half typed')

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
