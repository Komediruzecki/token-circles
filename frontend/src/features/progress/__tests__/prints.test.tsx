/**
 * The years on Progress: the newest print with its twelve months in money, the plate of a first
 * one filling in, what every year kept, and each print large in its sheet, read petal by petal.
 * Invented entries, worked out from the badges' snapshot as the app does.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { trackedMonthsOf } from '../../../../../shared/trackedMonths'
import { addMonths } from '../../../core/achievements/months'
import * as store from '../../../core/achievementsStore'
import { openLanguage } from '../../../core/language'
import { sharePrint } from '../../../core/prints/share'
import { addToast } from '../../../core/toastStore'
import Progress from '../../Progress'

vi.mock('../../../core/prints/share', () => ({ sharePrint: vi.fn() }))
vi.mock('../../../core/toastStore', () => ({ addToast: vi.fn() }))
vi.mock('../../../core/guidance', async () => {
  const { facts, viewOf } = await import('../../../core/__tests__/guidanceFixtures')
  const view = viewOf(facts())
  return { useGuidance: () => () => view, takeAnswers: vi.fn() }
})
vi.mock('../../../core/achievementsStore', async () => {
  const { createSignal } = await import('solid-js')
  const [snapshot, setSnapshot] = createSignal<unknown>(null)
  return {
    snapshot,
    setSnapshot,
    evaluationFailure: () => null,
    unlocks: () => [],
    streak: () => 12,
    dismissedAdvice: () => [],
    dismissAdvice: vi.fn(),
    restoreAdvice: vi.fn(),
  }
})
const setSnapshot = (store as unknown as { setSnapshot: (v: unknown) => void }).setSnapshot

interface Entry {
  date: string
  type: string
  amount: number
  category_id: number | null
}

const CATEGORIES = [
  { id: 1, name: 'Pay', type: 'income' },
  { id: 2, name: 'Rent', type: 'expense' },
  { id: 3, name: 'Food', type: 'expense' },
]

/** Four entries a month: pay, rent and two shops, 100 kept where nothing else is said. */
function aMonth(month: string, n = 4, pay = 1000, shop = 200): Entry[] {
  return [
    { date: `${month}-01`, type: 'income', amount: pay, category_id: 1 },
    { date: `${month}-02`, type: 'expense', amount: 500, category_id: 2 },
    { date: `${month}-10`, type: 'expense', amount: shop, category_id: 3 },
    { date: `${month}-21`, type: 'expense', amount: shop, category_id: 3 },
  ].slice(0, n)
}

const months = (from: string, n: number): string[] =>
  Array.from({ length: n }, (_, i) => addMonths(from, i))
const year = (from: string, n: number, make = (m: string, _i: number) => aMonth(m)): Entry[] =>
  months(from, n).flatMap(make)

/** A snapshot as the badges' evaluation makes one. */
function snap(transactions: Entry[], today: string) {
  return {
    profileId: 1,
    transactions,
    categories: CATEGORIES,
    budgets: [],
    goals: [],
    importLogs: [],
    loans: [],
    bills: [],
    evaluation: {
      trackedMonths: trackedMonthsOf(
        transactions.map((t) => t.date),
        today
      ),
    },
    today,
  }
}

let host: HTMLDivElement
let dispose: (() => void) | undefined
beforeEach(() => {
  localStorage.setItem('localCurrency', 'EUR')
  history.replaceState(null, '', '#progress')
  vi.mocked(sharePrint).mockReset()
  vi.mocked(addToast).mockClear()
})
afterEach(() => {
  dispose?.()
  host?.remove()
  setSnapshot(null)
})

/** The page once all of it is drawn, which takes a few tasks. */
async function mount(): Promise<HTMLDivElement> {
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(() => <Progress />, host)
  await drawn()
  return host
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
const drawn = () =>
  vi.waitFor(() => {
    expect(q('badges-all')).not.toBeNull()
  })
const q = (id: string, c: ParentNode = document) =>
  c.querySelector<HTMLElement>(`[data-test-id="${id}"]`)!

function go(hash: string) {
  const oldURL = window.location.href
  history.pushState(null, '', hash)
  window.dispatchEvent(new HashChangeEvent('hashchange', { oldURL, newURL: window.location.href }))
}
/** A ledger as its names and values. */
const ledger = (c: ParentNode) =>
  Object.fromEntries(
    [...c.querySelectorAll('dl > div')].map((row) => [
      row.querySelector('dt')!.textContent,
      row.querySelector('dd')!.textContent,
    ])
  )

describe('the newest print', () => {
  it('holds its place while Progress draws what is above it, then shows', async () => {
    setSnapshot(snap(year('2025-01', 12), '2026-01-05'))
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(() => <Progress />, host)
    expect(q('progress-prints').getAttribute('aria-busy')).toBe('true')
    expect(q('badges-all')).toBeNull()
    await drawn()
    expect(q('progress-prints').hasAttribute('aria-busy')).toBe(false)
    expect(q('prints-seal').dataset.from).toBe('2025-01')
  })

  it('says its twelve months in money, by the months drawn on it', async () => {
    // 100 kept a month, 400 in June; 2026 has one entry, too few to count.
    setSnapshot(
      snap(
        [
          ...year('2025-01', 12, (m) => aMonth(m, 4, m === '2025-06' ? 1300 : 1000)),
          ...aMonth('2026-01', 1),
        ],
        '2026-01-05'
      )
    )
    await mount()
    expect(q('prints-title').textContent).toBe('2025')
    expect(q('prints-kept').parentElement!.textContent).toBe('€1,500 kept of €12,300')
    expect(ledger(q('progress-prints'))).toEqual({
      Spent: '€10,800',
      'Best month': 'June, €400 kept',
      'Top category': 'Rent, €6,000',
      Streak: '12 months in a row',
    })
    // No tracked month in 2026, so nothing to say about it.
    expect(q('progress-review')).toBeNull()
  })

  it('says how much more went out in a year that lost money, and what came in', async () => {
    setSnapshot(
      snap(
        year('2025-01', 12, (m) => aMonth(m, 4, 800)),
        '2026-01-05'
      )
    )
    await mount()
    expect(q('prints-kept').parentElement!.textContent).toBe('€1,200 more out than in')
    expect(ledger(q('progress-prints'))).toMatchObject({ 'Came in': '€9,600', Spent: '€10,800' })
  })

  it('gives the running year a row of its own where the print is of other months', async () => {
    setSnapshot(snap(year('2025-04', 18), '2026-10-05'))
    await mount()
    // A phone's heading says it in short; its link, its sheet and its button in full.
    expect(q('prints-title').textContent).toBe('Apr 2025 to Mar 2026')
    expect(q('prints-share').getAttribute('aria-label')).toBe(
      'Share the print for April 2025 to March 2026'
    )
    expect(ledger(q('progress-prints'))['Best month']).toBe('April 2025, €100 kept')
    const row = q('progress-review')
    expect(row.textContent).toBe('2026 so far€900 kept')
    expect(row.getAttribute('href')).toBe('#progress/year/2026')
    go('#progress/year/2026')
    const review = q('review-view')
    expect(q('review-saved', review).textContent).toBe('€900')
    expect(ledger(review)).toMatchObject({
      'Tracked months': '9',
      Entries: '36',
      Spent: '€8,100',
      'Top category': 'Rent, €4,500',
    })
    expect(review.querySelectorAll('tbody tr')).toHaveLength(10)
  })
})

describe('before a first print', () => {
  it('shows the empty plate, and says in its sheet how a month counts', async () => {
    setSnapshot(snap(aMonth('2026-10', 2), '2026-10-05'))
    const c = await mount()
    const link = q('prints-seal', c)
    expect(link.dataset.kind).toBe('empty')
    expect(link.textContent).toBe('Your first print0 of 12 months')
    expect(q('prints-kept', c)).toBeNull()
    expect(q('progress-years', c)).toBeNull()
    go('#progress/prints/next')
    const figure = q('prints-figure')
    expect(figure.getAttribute('role')).toBe('img')
    expect(figure.getAttribute('aria-label')).toBe(
      'An empty seal with twelve places, one for each month you track.'
    )
    expect(figure.querySelector('.seal-petal')).toBeNull()
    expect(q('print-title').textContent).toBe('Your first print')
    expect(q('prints-readout').textContent).toBe(
      'It fills in here, one petal for each month you track. A month counts once it holds three entries.'
    )
    // Nothing to page to, read or share yet.
    for (const id of ['sheet-next', 'prints-wedge', 'prints-months', 'print-share'])
      expect(q(id)).toBeNull()
  })

  it('fills the plate in with what its months hold, and says how many more finish it', async () => {
    setSnapshot(snap(year('2026-04', 6), '2026-10-05'))
    const c = await mount()
    expect(q('prints-seal', c).dataset.kind).toBe('plate')
    expect(q('prints-title', c).textContent).toBe('6 of 12 months')
    expect(q('prints-kept', c).parentElement!.textContent).toBe('€600 kept of €6,000')
    expect(q('progress-review', c)).toBeNull()
    go('#progress/prints/next')
    expect(q('prints-readout').textContent).toBe(
      '6 of 12 months. Six more tracked months in a row finish it.'
    )
    expect(q('prints-figure').getAttribute('aria-label')).toMatch(
      /^A seal with 6 of its 12 petals so far, April 2026 to September 2026\./
    )
    // Drawn a task after the sheet opens.
    expect(q('prints-figure').childElementCount).toBe(0)
    await tick()
    expect(q('prints-figure').querySelectorAll('.seal-petal')).toHaveLength(6)
  })

  it('names the month that stopped the run, with the entries it holds', async () => {
    setSnapshot(snap([...year('2026-01', 6), ...aMonth('2026-07', 2)], '2026-10-05'))
    const c = await mount()
    expect(q('prints-title', c).textContent).toBe('6 of 12 months, up to June 2026')
    go('#progress/prints/next')
    expect(q('prints-readout').textContent).toBe(
      '6 of 12 months, up to June 2026. July 2026 has 2 entries; a month counts once it holds three.'
    )
  })
})

describe('what every year kept', () => {
  /** Five years, each keeping 1,200 more than the one before, from 1,200 under. */
  const five = () =>
    snap(
      year('2021-01', 60, (m) => aMonth(m, 4, 800 + (Number(m.slice(0, 4)) - 2021) * 100)),
      '2026-01-05'
    )
  const range = () => q('progress-year-range') as HTMLInputElement
  const pick = (i: number) => {
    range().value = String(i)
    range().dispatchEvent(new InputEvent('input', { bubbles: true }))
  }

  it('starts at the year before the newest print, and reads any other', async () => {
    setSnapshot(five())
    await mount()
    const row = q('progress-year-row')
    expect(range().max).toBe('4')
    expect(row.textContent).toBe('2024€2,400 kept')
    pick(0)
    expect(row.textContent).toBe('2021€1,200 more out than in')
    expect(range().getAttribute('aria-valuetext')).toBe('2021, €1,200 more out than in')
    pick(4)
    expect(row.textContent).toBe('2025€3,600 kept')
    expect(row.getAttribute('href')).toBe('#progress/prints/2025-01')
  })

  it('is read where a finger is put on it, and along its slide', async () => {
    setSnapshot(five())
    await mount()
    const strip = q('progress-years-strip')
    strip.getBoundingClientRect = () => new DOMRect(20, 100, 400, 88)
    const touch = (type: string, clientX: number, buttons = 1) =>
      strip.dispatchEvent(
        new PointerEvent(type, { pointerType: 'touch', clientX, buttons, bubbles: true })
      )
    const read = () => q('progress-year-row').querySelector('b')!.textContent
    expect(read()).toBe('2024')
    // Far from the year being read, which the range under it would not take on an iPhone.
    touch('pointerdown', 25)
    expect(read()).toBe('2021')
    touch('pointermove', 215)
    expect(read()).toBe('2023')
    // Off the strip's end is its last year, and a finger lifted reads nothing more.
    touch('pointermove', 900)
    expect(read()).toBe('2025')
    touch('pointermove', 25, 0)
    expect(read()).toBe('2025')
    expect(range().valueAsNumber).toBe(4)
  })

  it('says the streak, which a single year has in its own figures', async () => {
    setSnapshot(five())
    await mount()
    expect(q('progress-streak').textContent).toBe('12 months in a row')
    expect(document.querySelectorAll('[data-test-id="progress-streak"]')).toHaveLength(1)
    setSnapshot(snap(year('2025-01', 12), '2026-01-05'))
    expect(q('progress-years')).toBeNull()
    expect(ledger(q('progress-prints')).Streak).toBe('12 months in a row')
  })
})

describe('a print in its sheet', () => {
  const two = () =>
    snap(
      year('2024-01', 24, (m, i) => aMonth(m, 4, 1000 + (i % 12) * 10, 200 + (i === 14 ? 50 : 0))),
      '2026-01-05'
    )

  it('pages from the first print to the next one', async () => {
    setSnapshot(two())
    await mount()
    go('#progress/prints/2025-01')
    const [back, on] = [q('sheet-previous'), q('sheet-next')] as HTMLButtonElement[]
    const at = () => q('progress-sheet').getAttribute('aria-label')
    expect(back.parentElement!.textContent).toBe('Print 2 of 2')
    expect(at()).toBe('2025')
    on.focus()
    on.click()
    await tick()
    expect([at(), window.location.hash]).toEqual(['Next print', '#progress/prints/next'])
    expect(q('prints-readout').textContent).toBe('Starts with January 2026.')
    // Its button can take no focus any more, so the other one has it.
    expect([on.disabled, document.activeElement === back]).toEqual([true, true])
    back.click()
    back.click()
    expect([at(), window.location.hash]).toEqual(['2024', '#progress/prints/2024-01'])
    expect(back.disabled).toBe(true)
  })

  it('reads a petal in money, and lets go of it', async () => {
    setSnapshot(two())
    await mount()
    go('#progress/prints/2025-01')
    await tick()
    const readout = q('prints-readout')
    expect(readout.getAttribute('aria-live')).toBe('polite')
    // The month that kept the most and the one that spent the most.
    expect(readout.textContent).toBe('Most kept in December, most spent in March.')
    const wedge = (m: number) => document.querySelector(`[data-slot-of="${m}"]`)!
    const tap = (m: number) => wedge(m).dispatchEvent(new MouseEvent('click', { bubbles: true }))
    const point = (m: number, type: string) =>
      wedge(m).dispatchEvent(Object.assign(new Event(type), { pointerType: 'mouse' }))
    const faded = () => [
      ...new Set(
        [...q('prints-figure').querySelectorAll<HTMLElement>('[data-dim]')].map(
          (g) => g.dataset.slot
        )
      ),
    ]
    expect(wedge(0).closest('svg')!.getAttribute('aria-hidden')).toBe('true')
    tap(2)
    expect(readout.textContent).toBe('March 2025: €1,020 in, €1,000 spent, €20 kept')
    expect(faded()).toHaveLength(11)
    expect(faded()).not.toContain('2')
    // A mouse over another petal reads it, and the tapped one is back after.
    point(3, 'pointerenter')
    expect(readout.textContent).toContain('April 2025')
    point(3, 'pointerleave')
    expect(readout.textContent).toContain('March 2025')
    point(2, 'pointerenter')
    tap(2)
    expect(readout.textContent).toBe('Most kept in December, most spent in March.')
    expect(faded()).toEqual([])
    // Another print starts with nothing read.
    tap(2)
    q('sheet-previous').click()
    expect(readout.textContent).toBe('Most kept in December, most spent in January.')
  })

  it('lists every month in money', async () => {
    setSnapshot(two())
    await mount()
    go('#progress/prints/2025-01')
    const rows = [...q('prints-months').querySelectorAll('tbody tr')].map((tr) =>
      [...tr.children].map((cell) => cell.textContent)
    )
    expect(rows).toHaveLength(12)
    expect(rows[2]).toEqual(['Mar 2025', '€1,020', '€1,000', '€20'])
  })

  it("says a currency written in letters once, in the table's head", async () => {
    localStorage.setItem('localCurrency', 'HUF')
    setSnapshot(two())
    await mount()
    go('#progress/prints/2025-01')
    const table = q('prints-months').querySelector('table')!
    expect(table.querySelector('th')!.textContent).toBe('In HUF')
    expect(table.textContent!.match(/HUF/g)).toHaveLength(1)
    expect(table.querySelectorAll('tbody tr')[2].textContent).toBe('Mar 20251,0201,00020')
    // Croatian writes it after the amount.
    await openLanguage('hr')
    await vi.waitFor(() => {
      expect(table.querySelectorAll('tbody tr')[2].textContent).toContain('1.0201.00020')
    })
    expect(table.textContent!.match(/HUF/g)).toHaveLength(1)
    await openLanguage('en')
  })

  it('says when this month is on it and still running', async () => {
    setSnapshot(snap(year('2025-11', 12), '2026-10-25'))
    await mount()
    go('#progress/prints/2025-11')
    expect(q('print-view').textContent).toContain(
      'October 2026 is still running, so its petal can still change.'
    )
  })

  it('opens the next print for a month no print starts in', async () => {
    setSnapshot(two())
    await mount()
    go('#progress/prints/1999-07')
    expect(q('print-view').dataset.from).toBe('next')
  })
})

describe('sharing a print', () => {
  const two = () => snap(year('2024-01', 24), '2026-01-05')

  it('shares the one on the page, and the one in the sheet, the first as "my first print"', async () => {
    vi.mocked(sharePrint).mockResolvedValue('downloaded')
    setSnapshot(two())
    await mount()
    q('prints-share').click()
    await tick()
    expect(vi.mocked(sharePrint).mock.calls[0]).toMatchObject([{ from: '2025-01' }, false])
    expect(addToast).toHaveBeenCalledWith('Print saved as a PNG.', 'success', { channel: 'prints' })
    go('#progress/prints/2024-01')
    q('print-share').click()
    await tick()
    expect(vi.mocked(sharePrint).mock.calls[1]).toMatchObject([{ from: '2024-01' }, true])
  })

  it('says nothing after the share sheet shared it, or was closed', async () => {
    setSnapshot(two())
    await mount()
    vi.mocked(sharePrint).mockResolvedValue('shared')
    q('prints-share').click()
    await tick()
    vi.mocked(sharePrint).mockRejectedValue(new DOMException('closed', 'AbortError'))
    q('prints-share').click()
    await tick()
    expect(sharePrint).toHaveBeenCalledTimes(2)
    expect(addToast).not.toHaveBeenCalled()
  })

  it('says so when the image could not be drawn', async () => {
    vi.mocked(sharePrint).mockRejectedValue(new Error('no canvas'))
    setSnapshot(two())
    await mount()
    q('prints-share').click()
    await tick()
    expect(addToast).toHaveBeenCalledWith('Could not draw the print as an image.', 'error', {
      channel: 'prints',
    })
  })
})

// The Progress tour's Prints step spotlights this anchor, in every state.
describe('the tour', () => {
  it.each([
    ['nothing yet', () => snap([], '2026-10-05'), 'empty'],
    ['a plate filling in', () => snap(year('2026-04', 6), '2026-10-05'), 'plate'],
    ['the first print', () => snap(year('2025-10', 12), '2026-10-05'), 'print'],
    ['26 prints', () => snap(year('2000-01', 322), '2026-10-15'), 'print'],
  ])('points at the drawing for %s', async (_, make, kind) => {
    setSnapshot(make())
    const c = await mount()
    const anchors = c.querySelectorAll<HTMLElement>('[data-tour="progress-prints"]')
    expect(anchors).toHaveLength(1)
    expect(anchors[0].dataset.kind).toBe(kind)
  })
})
