/**
 * The Summary card as direction A ("Ledger rows"): label and "i" on the left, the figure in neutral
 * ink with its change line under it, the arrows as the app's SVG icons, and a press anywhere on a
 * row (but its "i" and Trace) choosing it. The behaviour the old card had is kept: the radiogroup
 * and its keys, Trace by button, long press and right click.
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { keepRoom } from '../../../core/cardRoom'
import SummaryCard from '../SummaryCard'
import type { MonthChange } from '../../dashboardMonth'
import type { SummaryMetric, UpcomingMonth } from '../SummaryCard'

let host: HTMLDivElement | undefined
let dispose: (() => void) | undefined

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  host = undefined
  vi.useRealTimers()
})

const up = (amount: string): MonthChange => ({
  arrow: '↑',
  direction: 'up',
  amount,
  against: 'vs November',
})

function mount(
  overrides: {
    onTrace?: (m: SummaryMetric) => void
    profiles?: string[]
    upcoming?: UpcomingMonth | null
    loading?: boolean
  } = {}
) {
  const [selected, setSelected] = createSignal<SummaryMetric>('kept')
  const onSelect = vi.fn((m: SummaryMetric) => setSelected(m))
  const onTrace = vi.fn(overrides.onTrace ?? (() => {}))
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(
    () => (
      <SummaryCard
        selected={selected()}
        onSelect={onSelect}
        onTrace={onTrace}
        periodLabel="December 2026"
        netWorth={65911.34}
        income={3200}
        expenses={1325.09}
        kept={1874.91}
        netWorthDelta={up('€1,874.91')}
        incomeDelta={{ arrow: '→', direction: 'level', amount: '€0.00', against: 'vs November' }}
        expenseDelta={up('€74.50')}
        scope={null}
        profiles={overrides.profiles ?? []}
        upcoming={overrides.upcoming}
        tagName={null}
        onToggleIncludeExcluded={() => {}}
        loading={overrides.loading ?? false}
        error={null}
        empty={false}
        onRetry={() => {}}
      />
    ),
    host
  )
  const q = (id: string) => host!.querySelector<HTMLElement>(`[data-test-id="${id}"]`)!
  return { q, onSelect, onTrace, selected }
}

describe('SummaryCard, direction A', () => {
  it('writes each change line with an SVG arrow and no typed arrow character', () => {
    const { q } = mount()
    const lines = [...host!.querySelectorAll('[data-test-id="dashboard-metric-change"]')]
    expect(lines.map((l) => l.textContent)).toEqual([
      '€1,874.91 vs Nov',
      '€0 vs Nov',
      '€74.50 vs Nov',
      '59% of income',
    ])
    for (const line of lines) expect(line.textContent).not.toMatch(/[↑↓→]/)
    const arrows = lines.map((l) => l.querySelector('[data-arrow]')?.getAttribute('data-arrow'))
    expect(arrows).toEqual(['arrow-up', 'arrow-right', 'arrow-up', undefined])
    expect(lines[0]!.querySelector('[data-arrow] svg path')?.getAttribute('d')).toBe(
      'M12 19V5M5 12l7-7 7 7'
    )
    // The arrow is said, not drawn only: the radio is described by its change line.
    const radio = q('summary-select-networth')
    const described = document.getElementById(radio.getAttribute('aria-describedby')!)!
    expect(described.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('Up')
  })

  it('keeps money colour on the change line, never on the figure', () => {
    const { q } = mount()
    const expenses = q('dashboard-metric-expenses')
    const income = q('dashboard-metric-income')
    const networth = q('dashboard-metric-networth')
    // An expense that rose is bad news, net worth that rose is good news, a level income neither.
    const tone = (row: HTMLElement) =>
      row.querySelector('[data-test-id="dashboard-metric-change"]')!.className
    expect(tone(expenses)).toMatch(/deltaNegative/)
    expect(tone(networth)).toMatch(/deltaPositive/)
    expect(tone(income)).not.toMatch(/deltaPositive|deltaNegative/)
    for (const row of [expenses, income, networth]) {
      const figure = row.querySelector('[role="radio"] [class*="value"]')!
      expect(figure.className).not.toMatch(/Income|Expense|Positive|Negative/)
    }
  })

  it('names each radio by its label and figure, with the label outside it', () => {
    const { q } = mount()
    const radio = q('summary-select-income')
    const name = radio
      .getAttribute('aria-labelledby')!
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent)
      .join(' ')
    expect(name).toBe('Income €3,200.00')
    expect(radio.textContent).not.toContain('Income')
    // The "i" and Trace are the row's, beside the radio, never inside it.
    expect(radio.querySelector('button, [data-info-tip]')).toBeNull()
    expect(q('dashboard-metric-income').querySelector('[data-info-tip]')).not.toBeNull()
  })

  it('says Today over Net worth only, the one figure the period never filters', () => {
    const { q } = mount()
    expect(host!.querySelectorAll('[data-test-id="summary-today"]')).toHaveLength(1)
    expect(q('dashboard-metric-networth').querySelector('[data-test-id="summary-today"]')).not.toBe(
      null
    )
    const name = q('summary-select-networth')
      .getAttribute('aria-labelledby')!
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent)
      .join(' ')
    expect(name).toBe('Net worth Today €65,911.34')
  })

  it('chooses a row from a press on its label, but not from its "i" or Trace', () => {
    const { q, onSelect, onTrace } = mount()
    const row = q('dashboard-metric-income')
    ;(row.querySelector('[data-summary-label]') as HTMLElement).click()
    expect(onSelect).toHaveBeenLastCalledWith('income')
    expect(q('summary-select-income').getAttribute('aria-checked')).toBe('true')
    onSelect.mockClear()
    q('dashboard-scope-expenses').click()
    q('dashboard-trace-networth').click()
    expect(onSelect).not.toHaveBeenCalled()
    expect(onTrace).toHaveBeenCalledWith('networth')
  })

  it('moves the choice with every arrow key, Home and End, and keeps focus on it', () => {
    const { q } = mount()
    const key = (id: string, k: string) =>
      q(id).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }))
    q('summary-select-kept').focus()
    key('summary-select-kept', 'Home')
    expect(document.activeElement).toBe(q('summary-select-networth'))
    key('summary-select-networth', 'ArrowRight')
    expect(q('summary-select-income').getAttribute('aria-checked')).toBe('true')
    key('summary-select-income', 'ArrowLeft')
    expect(q('summary-select-networth').getAttribute('aria-checked')).toBe('true')
    key('summary-select-networth', 'End')
    expect(document.activeElement).toBe(q('summary-select-kept'))
    expect(q('summary-select-kept').tabIndex).toBe(0)
    expect(q('summary-select-income').tabIndex).toBe(-1)
  })

  it('traces a row from a right click and from a long press, without choosing it', () => {
    vi.useFakeTimers()
    const { q, onSelect, onTrace } = mount()
    const row = q('dashboard-metric-expenses')
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    expect(onTrace).toHaveBeenLastCalledWith('expenses')
    onTrace.mockClear()
    const label = row.querySelector('[data-summary-label]')!
    label.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        pointerType: 'touch',
        clientX: 5,
        clientY: 5,
      })
    )
    vi.advanceTimersByTime(800)
    label.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' }))
    ;(label as HTMLElement).click()
    expect(onTrace).toHaveBeenCalledWith('expenses')
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('marks the chosen row by its tint alone: no side bar, no border', () => {
    mount()
    expect(host!.querySelector('[data-test-id="summary-selected-mark"]')).toBeNull()
    expect(host!.querySelectorAll('[data-selected="true"]')).toHaveLength(1)
  })
})

describe('SummaryCard for a month that has not started', () => {
  const bill = (id: number, name: string, date: string, amount: number) => ({
    id,
    name,
    date,
    amount,
  })
  const ready = (list: ReturnType<typeof bill>[]): UpcomingMonth['bills'] => ({
    status: 'ready',
    list,
    total: list.reduce((sum, b) => sum + b.amount, 0),
  })
  const upcoming = (over: Partial<UpcomingMonth> = {}): UpcomingMonth => ({
    starts: 'January starts in 11 days.',
    bills: ready([bill(1, 'Rent', '2027-01-01', 800), bill(2, 'Phone', '2027-01-14', 25.5)]),
    budget: { status: 'ready', amount: 1500 },
    onRetry: () => {},
    ...over,
  })

  it('says when it starts, with the bills due in it, their total and its budget', () => {
    const { q } = mount({ upcoming: upcoming() })
    expect(q('summary-starts').textContent).toBe('January starts in 11 days.')
    expect(q('summary-upcoming-bills').textContent).toBe('2 bills due€825.50')
    expect(
      [...host!.querySelectorAll('[data-test-id="summary-upcoming-bill"]')].map(
        (b) => b.textContent
      )
    ).toEqual(['Rent1 Jan€800.00', 'Phone14 Jan€25.50'])
    expect(q('summary-upcoming-budget').textContent).toBe('Budget€1,500.00')
  })

  it('has no figures to choose from and no change lines', () => {
    mount({ upcoming: upcoming() })
    expect(host!.querySelector('[role="radiogroup"]')).toBeNull()
    expect(host!.querySelector('[data-test-id="dashboard-metric-change"]')).toBeNull()
  })

  it('leaves the budget out when none is set, and says no bills when there are none', () => {
    const { q } = mount({
      upcoming: upcoming({ budget: { status: 'ready', amount: null }, bills: ready([]) }),
    })
    expect(q('summary-upcoming-budget')).toBeNull()
    expect(q('summary-upcoming-bills').textContent).toBe('0 bills due€0.00')
  })

  it('shows a placeholder, never a zero, while the bills and the budget are on their way', () => {
    const { q } = mount({
      upcoming: upcoming({ bills: { status: 'loading' }, budget: { status: 'loading' } }),
    })
    for (const id of ['summary-upcoming-bills', 'summary-upcoming-budget']) {
      expect(q(id).getAttribute('aria-busy'), id).toBe('true')
      expect(q(id).textContent, id).not.toMatch(/\d/)
    }
    expect(q('summary-upcoming-bills').textContent).toBe('Bills due')
  })

  it('says the bills could not be loaded, with Retry, instead of 0 bills due', () => {
    const onRetry = vi.fn()
    const { q } = mount({
      upcoming: upcoming({ bills: { status: 'error' }, budget: { status: 'error' }, onRetry }),
    })
    expect(q('summary-upcoming-bills').textContent).toContain("Couldn't load the bills due.")
    expect(q('summary-upcoming-bills').textContent).not.toMatch(/\d/)
    expect(q('summary-upcoming-budget').textContent).toBe("Couldn't load the budget.")
    // One Retry for both reads.
    const retries = host!.querySelectorAll('[data-test-id="summary-upcoming-retry"]')
    expect(retries).toHaveLength(1)
    ;(retries[0] as HTMLButtonElement).click()
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('offers Retry on the budget alone when only the budget failed', () => {
    const { q } = mount({ upcoming: upcoming({ budget: { status: 'error' } }) })
    expect(q('summary-upcoming-bills').textContent).toBe('2 bills due€825.50')
    expect(
      q('summary-upcoming-budget').querySelector('[data-test-id="summary-upcoming-retry"]')
    ).not.toBeNull()
  })

  it('lists the first five bills by date, then one way to all of them on Bills', () => {
    const list = Array.from({ length: 25 }, (_, i) =>
      bill(i + 1, `Bill ${i + 1}`, `2027-01-${String(i + 1).padStart(2, '0')}`, 10)
    )
    const { q } = mount({ upcoming: upcoming({ bills: ready(list) }) })
    const shown = [...host!.querySelectorAll('[data-test-id="summary-upcoming-bill"]')]
    expect(shown.map((b) => b.querySelector('span')?.textContent)).toEqual([
      'Bill 1',
      'Bill 2',
      'Bill 3',
      'Bill 4',
      'Bill 5',
    ])
    expect(q('summary-upcoming-bills').textContent).toBe('25 bills due€250.00')
    const all = q('summary-upcoming-all-bills') as HTMLAnchorElement
    expect(all.textContent).toBe('All 25 bills')
    expect(all.getAttribute('href')).toBe('#bills')
  })

  it('has no way to all bills when five or fewer are due', () => {
    const { q } = mount({ upcoming: upcoming() })
    expect(q('summary-upcoming-all-bills')).toBeNull()
  })
})

describe('the Summary while it loads', () => {
  const room = () => host!.querySelector<HTMLElement>('[aria-busy="true"]')

  afterEach(() => {
    localStorage.removeItem('dashboard_summary_room')
  })

  it('has the room of its four rows from the first frame, and then a block in each', () => {
    vi.useFakeTimers()
    mount({ loading: true })
    expect(room()?.dataset.loadingHold).toBe('true')
    expect(room()?.style.minHeight).toBe('240px')
    const rows = () => room()!.querySelector('[class*="waitingRows"]')
    expect(rows()?.children).toHaveLength(4)
    vi.advanceTimersByTime(150)
    expect(room()?.dataset.loadingBlocks).toBe('true')
    expect(rows()?.children).toHaveLength(4)
  })

  it('has the room its rows took last time, when that was more', () => {
    keepRoom('summary', 388)
    mount({ loading: true })
    expect(room()?.style.minHeight).toBe('388px')
  })
})
