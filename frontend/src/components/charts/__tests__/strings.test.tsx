/**
 * The strings the charts are drawn with. The chart of income and expenses was two lines with dots, one
 * green and one red, as in every other app; the owner picked this drawing out of four.
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { colour, contrast, over, ratio, THEMED } from '../../../__tests__/themeCss'
import { BarChart, IncomeExpenseChart, LineChart } from '../index'
import { stringsBetween, stringsOfBar, stringsOfOne, stringsOfTwo } from '../stringLayout'
import { drawStrings, onFirstSeen, pluckStrings } from '../stringMotion'

const XS = [0, 100, 200]
const lengths = (strings: ReturnType<typeof stringsOfTwo>, kind: string, index: number) =>
  strings.filter((s) => s.kind === kind && s.index === index).map((s) => s.bottom - s.top)

let dispose: (() => void) | undefined

function mount(view: () => unknown) {
  const host = document.createElement('div')
  document.body.append(host)
  dispose = render(view as never, host)
  return host
}
afterEach(() => {
  dispose?.()
  dispose = undefined
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('strings under income and expenses', () => {
  // y grows downward: zero is at 100, an income at 20 is larger than expenses at 60.
  it('are as long as the income, lit where money was left', () => {
    const strings = stringsOfTwo(XS, [20, 20, 20], [60, 60, 60], 100, 10)
    expect(lengths(strings, 'spent', 1).every((l) => l === 40)).toBe(true)
    expect(lengths(strings, 'kept', 1).every((l) => l === 40)).toBe(true)
    expect(strings.some((s) => s.kind === 'short')).toBe(false)
  })

  it('are dashed for what was missing, above the income', () => {
    const strings = stringsOfTwo([0], [70], [40], 100, 10)
    expect(new Set(strings.map((s) => s.kind))).toEqual(new Set(['spent', 'short']))
    const missing = strings.find((s) => s.kind === 'short')!
    expect([missing.top, missing.bottom]).toEqual([40, 70])
    // The faint part ends where the income does: only that much was there to spend.
    expect(strings.find((s) => s.kind === 'spent')!.top).toBe(70)
  })

  it('are all dashed in a month without income', () => {
    const strings = stringsOfTwo([0], [100], [40], 100, 10)
    expect(new Set(strings.map((s) => s.kind))).toEqual(new Set(['short']))
  })

  it('belong to the nearest month, every month to some', () => {
    const strings = stringsOfTwo(XS, [20, 20, 20], [60, 60, 60], 100, 10)
    for (const s of strings) expect(Math.abs(s.x - XS[s.index]!)).toBeLessThanOrEqual(50)
    expect(new Set(strings.map((s) => s.index))).toEqual(new Set([0, 1, 2]))
  })

  it('draw nothing for no months, and nothing where both are zero', () => {
    expect(stringsOfTwo([], [], [], 100, 10)).toEqual([])
    expect(stringsOfTwo(XS, [100, 100, 100], [100, 100, 100], 100, 10)).toEqual([])
  })
})

describe('strings under one line', () => {
  it('hang from it and never pass the axis', () => {
    const strings = stringsOfOne(XS, [10, 50, 90], 10, { reach: 40, floor: 100 })
    for (const s of strings) {
      expect(s.kind).toBe('hung')
      expect(s.bottom).toBeLessThanOrEqual(100)
      expect(s.bottom - s.top).toBeLessThanOrEqual(40)
    }
  })

  it('stand between the line and zero where the axis crosses it, dashed below', () => {
    const strings = stringsOfOne([0, 100], [20, 80], 10, { reach: 90, floor: 100, zero: 50 })
    for (const s of strings.filter(({ kind }) => kind === 'below')) expect(s.top).toBe(50)
    for (const s of strings.filter(({ kind }) => kind === 'hung')) expect(s.bottom).toBe(50)
    expect(new Set(strings.map((s) => s.kind))).toEqual(new Set(['hung', 'below']))
  })
})

it('two lines that compete are parted by the lead, lit for the first and dashed for the second', () => {
  const kinds = (better: 'higher' | 'lower') =>
    stringsBetween([0, 100], [20, 80], [80, 20], 10, better).map((s) => s.kind)
  expect(kinds('higher')[0]).toBe('kept')
  expect(kinds('higher').at(-1)).toBe('below')
  // A cost is better when it is lower.
  expect(kinds('lower')[0]).toBe('below')
  expect(stringsBetween([0, 100], [20, 20], [20, 20], 10, 'higher')).toEqual([])
})

it('a bar is a bundle of three strings or more, from zero to its amount', () => {
  const bar = stringsOfBar(0, 12, 10, 11, 30, 100, 'kept')
  expect(bar.length).toBeGreaterThanOrEqual(3)
  expect(bar.map((s) => s.x).at(-1)).toBe(21)
  // Twelve months on a 320 px phone; thinner ones have fewer.
  expect(stringsOfBar(0, 12, 10, 8.96, 30, 100, 'kept')).toHaveLength(3)
  expect(stringsOfBar(0, 60, 10, 2.6, 30, 100, 'kept')).toHaveLength(1)
  for (const s of bar) expect([s.top, s.bottom, s.from]).toEqual([30, 100, 100])
  expect(stringsOfBar(0, 12, 10, 11, 100, 100, 'kept')).toEqual([])
})

it('bars stay apart however many months there are', () => {
  // A phone's chart; the box is measured by its own rectangle. Past 110 a month has less than the
  // 2 px its line is thick.
  const box = vi
    .spyOn(Element.prototype, 'getBoundingClientRect')
    .mockReturnValue({ width: 324, height: 264, x: 0, y: 0, top: 0, left: 0 } as DOMRect)
  for (const count of [2, 12, 24, 60, 110]) {
    const host = mount(() => (
      <BarChart
        sentence="Expenses by month"
        seriesLabel="Expenses"
        bars={Array.from({ length: count }, (_, i) => ({ label: String(i), value: 100 + i }))}
      />
    ))
    const caps = [...host.querySelectorAll('[class*="barCap"]')].map((line) => [
      Number(line.getAttribute('x1')) - 1,
      Number(line.getAttribute('x2')) + 1,
    ])
    expect(caps).toHaveLength(count)
    for (let i = 1; i < count; i++)
      expect(caps[i]![0]! - caps[i - 1]![1]!, `${String(count)} months`).toBeGreaterThan(-0.001)
    const middles = [...host.querySelectorAll('[data-string]')].map(
      (string) => Number(string.getAttribute('x')) + Number(string.getAttribute('width')) / 2
    )
    expect(middles.length).toBeGreaterThanOrEqual(count)
    for (let i = 1; i < middles.length; i++)
      expect(middles[i]! - middles[i - 1]!, `${String(count)} months`).toBeGreaterThan(2)
    dispose?.()
    dispose = undefined
    host.remove()
  }
  box.mockRestore()
})

const YEAR = [
  { label: 'Jan', name: 'January 2026', income: 3200, expense: 2650 },
  { label: 'Feb', name: 'February 2026', income: 3200, expense: 4850 },
  { label: 'Mar', name: 'March 2026', income: 0, expense: 1200 },
]

describe('the income and expenses chart', () => {
  const chart = (onSelect: (i: number) => void = () => {}, first = 0) => {
    const [selected, setSelected] = createSignal(first)
    return mount(() => (
      <IncomeExpenseChart
        sentence="Monthly income versus expenses for 2026"
        months={YEAR}
        selected={selected()}
        onSelect={(i) => {
          setSelected(i)
          onSelect(i)
        }}
        selectTestId="month"
      />
    ))
  }
  const figures = (host: HTMLElement) =>
    [...host.querySelectorAll('dl > div')].map((f) => f.textContent?.trim())
  const slider = (host: HTMLElement) => host.querySelector('[role="slider"]') as HTMLElement

  it('has the figures of the month in hand above it, and a loss is written as one', () => {
    const host = chart()
    expect(figures(host)).toEqual(['Income€3,200', 'Expenses€2,650', 'Kept€550'])
    const month = host.querySelector('[data-test-id="month"]') as HTMLSelectElement
    month.value = '1'
    month.dispatchEvent(new Event('change', { bubbles: true }))
    expect(figures(host)).toEqual(['Income€3,200', 'Expenses€4,850', 'Kept-€1,650'])
  })

  it('goes from month to month by the arrow keys, and stops at its ends', () => {
    const picked: number[] = []
    const host = chart((i) => picked.push(i))
    const press = (key: string) =>
      slider(host).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    press('ArrowLeft')
    press('ArrowRight')
    press('End')
    press('ArrowRight')
    expect(picked).toEqual([1, 2])
    expect(slider(host).getAttribute('aria-valuetext')).toBe(
      'March 2026: Income €0, Expenses €1,200, Kept -€1,200'
    )
  })

  it("keeps its arrow keys from the page, whose own change the period, and leaves the browser's", () => {
    const picked: number[] = []
    const host = chart((i) => picked.push(i))
    const heard: string[] = []
    const page = (e: KeyboardEvent) => heard.push(e.key)
    document.addEventListener('keydown', page)
    const press = (init: KeyboardEventInit) => {
      const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
      slider(host).dispatchEvent(e)
      return e.defaultPrevented
    }
    expect(press({ key: 'ArrowRight' })).toBe(true)
    expect(heard).toEqual([])
    // Alt and the left arrow is Back.
    expect(press({ key: 'ArrowLeft', altKey: true })).toBe(false)
    document.removeEventListener('keydown', page)
    expect(picked).toEqual([1])
  })

  it('leaves the other months readable, and one month in hand', () => {
    const host = chart()
    const back = [...host.querySelectorAll('[data-point]')].filter((g) =>
      g.getAttribute('class')?.includes('Back')
    )
    expect(back.map((g) => g.getAttribute('data-point'))).toEqual(['1', '2'])
  })
})

describe('the income and expenses chart on a page of its own', () => {
  it('starts at the last month, keeps the one taken, and starts again with other months', () => {
    const [months, setMonths] = createSignal(YEAR)
    const host = mount(() => <IncomeExpenseChart sentence="Tagged Holiday" months={months()} />)
    const name = () => host.querySelector('select')!.selectedOptions[0]!.textContent
    expect(name()).toBe('March 2026')
    host
      .querySelector('[role="slider"]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    expect(name()).toBe('January 2026')
    // The same months, read again.
    setMonths(YEAR.map((m) => ({ ...m })))
    expect(name()).toBe('January 2026')
    setMonths(YEAR.slice(0, 2))
    expect(name()).toBe('February 2026')
  })

  it('names transfers only where there are some', () => {
    const moved = YEAR.map((m, i) => ({ ...m, transfer: i === 2 ? 900 : 0 }))
    const host = mount(() => <IncomeExpenseChart sentence="Tagged Savings" months={moved} />)
    expect(host.querySelector('dl')!.textContent).toContain('Transfers€900')
    const said = host.querySelector('[role="slider"]')!.getAttribute('aria-valuetext')
    expect(said).toContain('€900')
    dispose?.()
    const without = mount(() => <IncomeExpenseChart sentence="Tagged Food" months={YEAR} />)
    expect(without.querySelector('dl')!.textContent).not.toContain('Transfers')
  })

  it('draws one month, and none, without a gap or an error', () => {
    const one = mount(() => <IncomeExpenseChart sentence="One" months={YEAR.slice(0, 1)} />)
    expect(one.querySelectorAll('[data-string]').length).toBeGreaterThan(10)
    expect(one.innerHTML).not.toMatch(/NaN|undefined|Infinity/)
    dispose?.()
    const none = mount(() => <IncomeExpenseChart sentence="None" months={[]} />)
    expect(none.innerHTML).not.toMatch(/NaN|undefined|Infinity/)
  })
})

describe('how strings move', () => {
  const still = (reduce: boolean) => {
    vi.stubGlobal('matchMedia', () => ({ matches: reduce }))
    const animate = vi.fn((): { onfinish: (() => void) | null; oncancel: null } => ({
      onfinish: null,
      oncancel: null,
    }))
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.append(document.createElementNS('http://www.w3.org/2000/svg', 'g'))
    ;(svg.firstChild as SVGElement).setAttribute('data-string', '0.5')
    Element.prototype.animate = animate as never
    return { svg, animate }
  }
  afterEach(() => {
    delete (Element.prototype as Partial<Element>).animate
  })
  const strings = stringsOfTwo([0], [20], [60], 100, 10)

  it('draws, and plucks only the lit part of the month in hand', () => {
    const { svg, animate } = still(false)
    drawStrings(svg)
    expect(animate).toHaveBeenCalledTimes(1)
    pluckStrings(svg, strings, 0)
    expect(svg.querySelectorAll('path')).toHaveLength(
      strings.filter((s) => s.kind === 'kept').length
    )
    pluckStrings(svg, strings, 5)
    expect(animate).toHaveBeenCalledTimes(1 + svg.querySelectorAll('path').length)
  })

  it('leaves nothing behind once a pluck or the light on the line is over', () => {
    const { svg, animate } = still(false)
    const runs: { onfinish: (() => void) | null; oncancel: null }[] = []
    animate.mockImplementation(() => {
      const run = { onfinish: null, oncancel: null }
      runs.push(run)
      return run
    })
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    line.setAttribute('data-string-line', '')
    Object.assign(line, { getTotalLength: () => 100, getPointAtLength: () => ({ x: 0, y: 0 }) })
    svg.append(line)
    const before = svg.childNodes.length
    drawStrings(svg)
    pluckStrings(svg, strings, 0)
    expect(svg.childNodes.length).toBeGreaterThan(before + 1)
    for (const run of runs) run.onfinish?.()
    expect(svg.childNodes.length).toBe(before)
  })

  it('draws a chart once, the first time it is on screen', () => {
    let seen: ((on: boolean) => void) | undefined
    const stopped = vi.fn()
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(tell: (entries: { isIntersecting: boolean }[]) => void) {
          seen = (on) => {
            tell([{ isIntersecting: on }])
          }
        }
        observe() {}
        disconnect = stopped
      }
    )
    const draw = vi.fn()
    mount(() => {
      const el = document.createElement('div')
      onFirstSeen(() => el, draw)
      return el
    })
    seen!(false)
    expect(draw).not.toHaveBeenCalled()
    seen!(true)
    expect(draw).toHaveBeenCalledTimes(1)
    expect(stopped).toHaveBeenCalled()
  })

  it('does neither under reduced motion', () => {
    const { svg, animate } = still(true)
    drawStrings(svg)
    pluckStrings(svg, strings, 0)
    expect(animate).not.toHaveBeenCalled()
    expect(svg.querySelectorAll('path')).toHaveLength(0)
  })
})

describe('what the charts are drawn in', () => {
  it('has no colour that means money in one line, and red only for a loss', () => {
    const line = mount(() => (
      <LineChart
        sentence="Balance"
        seriesLabel="Balance"
        points={[
          { label: 'May', value: -20 },
          { label: 'Jun', value: 30 },
        ]}
        includeZero
      />
    ))
    expect(line.querySelector('[data-kind="below"]')).not.toBeNull()
    expect(line.querySelector('[data-kind="short"]')).toBeNull()
    dispose?.()
    const bars = mount(() => (
      <BarChart
        sentence="Kept"
        seriesLabel="Kept"
        bars={[
          { label: 'May', value: -20 },
          { label: 'Jun', value: 30 },
        ]}
      />
    ))
    expect(bars.querySelector('[data-kind="short"]')).not.toBeNull()
  })

  it.each(THEMED)(
    'is seen on the card: lit strings, a loss and both lines, in $id',
    ({ tokens }) => {
      for (const [ink, least] of [
        ['--text', 7],
        ['--text-secondary', 4.5],
        ['--kept', 4.5],
        ['--expense', 3],
      ] as const)
        expect(contrast(tokens, ink, '--card-bg'), ink).toBeGreaterThanOrEqual(least)
      // A month that is not in hand, at 74 %: still a drawing one can read.
      const card = colour(tokens, 'var(--card-bg)')
      const kept = colour(tokens, 'var(--kept)')
      expect(ratio(over([kept[0], kept[1], kept[2], 0.74], card), card)).toBeGreaterThanOrEqual(3)
    }
  )
})
