/**
 * CashFlowChart: two ranked lists on a phone, the drawing on a wide card; a press opens a row's
 * entries, "N more" opens the rows it folds, and the drawing's rows are buttons a keyboard reaches.
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it } from 'vitest'
import { cashFlowReply } from '../../../../../shared/cashFlow'
import CashFlowChart from '../CashFlowChart'
import type { CashFlowGroup, CashFlowReply, FlowItem } from '../../../../../shared/cashFlow'
import type { FlowSide } from '../CashFlowChart'

const money = (cents: number) => `€${(cents / 100).toFixed(2)}`

let dispose: (() => void) | undefined
let host: HTMLDivElement

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
})

function mount(reply: CashFlowReply, width: number) {
  const opened: [FlowItem, FlowSide][] = []
  host = document.createElement('div')
  document.body.append(host)
  dispose = render(
    () => (
      <CashFlowChart
        reply={reply}
        periodText="November 2026"
        money={money}
        middleLabel="Income"
        fallbackWidth={width}
        onOpen={(item, side) => opened.push([item, side])}
      />
    ),
    host
  )
  return opened
}

const groups = (n: number, type: CashFlowGroup['type'], base = 1000): CashFlowGroup[] =>
  Array.from({ length: n }, (_, i) => ({ type, name: `${type} ${i + 1}`, cents: base * 100 - i }))

const flush = () => new Promise((r) => setTimeout(r, 0))

describe('CashFlowChart on a phone', () => {
  it('shows two lists, with From savings when spending is higher', () => {
    mount(
      cashFlowReply([
        { type: 'income', name: 'Salary', cents: 100000 },
        { type: 'expense', name: 'Rent', cents: 300000 },
      ]),
      360
    )
    expect(host.querySelector('[data-test-id="analytics-flow-drawing"]')).toBeNull()
    const lists = [...host.querySelectorAll('ul')]
    expect(lists).toHaveLength(2)
    const named = lists.map((ul) => document.getElementById(ul.getAttribute('aria-labelledby')!)!)
    expect(named.map((h) => h.textContent)).toEqual(['Where it came from', 'Where it went'])
    expect(
      [...lists[0]!.querySelectorAll('button')].map((b) => b.getAttribute('aria-label'))
    ).toEqual(['Salary, €1000.00, 33%', 'From savings, €2000.00, 67%'])
  })

  it('a press opens the row’s entries, with its side', () => {
    const opened = mount(
      cashFlowReply([
        { type: 'income', name: 'Salary', cents: 100000 },
        { type: 'expense', name: null, cents: 2000 },
      ]),
      360
    )
    host
      .querySelector<HTMLButtonElement>('[data-test-id="analytics-flow-row-right-uncategorised"]')!
      .click()
    host
      .querySelector<HTMLButtonElement>('[data-test-id="analytics-flow-row-left-category:Salary"]')!
      .click()
    expect(opened.map(([item, side]) => [item.kind, item.name, side])).toEqual([
      ['uncategorised', 'Uncategorized', 'right'],
      ['category', 'Salary', 'left'],
    ])
  })

  it('"N more" opens what it folds, and Show fewer folds it again, without opening entries', async () => {
    const opened = mount(
      cashFlowReply([...groups(20, 'income'), ...groups(1, 'expense', 500)]),
      360
    )
    const rows = () => host.querySelectorAll('ul')[0]!.querySelectorAll('li')
    expect(rows()).toHaveLength(7)
    const more = host.querySelector<HTMLButtonElement>(
      '[data-test-id="analytics-flow-row-left-more"]'
    )!
    expect(more.textContent).toContain('14 more')
    expect(more.getAttribute('aria-expanded')).toBe('false')
    more.click()
    await flush()
    expect(rows()).toHaveLength(20)
    // Focus moves to the first row that was folded.
    expect(document.activeElement?.getAttribute('data-flow-key')).toBe('category:income 7')
    host.querySelector<HTMLButtonElement>('[data-test-id="analytics-flow-fewer-left"]')!.click()
    await flush()
    expect(rows()).toHaveLength(7)
    expect(document.activeElement?.getAttribute('data-flow-key')).toBe('more')
    expect(opened).toEqual([])
  })
})

describe('CashFlowChart on a wide card', () => {
  it('draws, with each row a button in one of two lists, and Enter opens it', () => {
    const opened = mount(
      cashFlowReply([
        { type: 'income', name: 'Salary', cents: 400000 },
        { type: 'expense', name: 'Rent', cents: 310000 },
      ]),
      1000
    )
    const svg = host.querySelector('[data-test-id="analytics-flow-drawing"]')!
    expect(svg.getAttribute('width')).toBe('1000')
    const lists = [...svg.querySelectorAll('[role="list"]')]
    expect(lists.map((l) => l.getAttribute('aria-label'))).toEqual([
      'Where it came from',
      'Where it went',
    ])
    const buttons = [...svg.querySelectorAll('[role="button"]')]
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Salary, €4000.00, 100%',
      'Rent, €3100.00, 78%',
      'Kept, €900.00, 23%',
    ])
    expect(buttons.every((b) => b.getAttribute('tabindex') === '0')).toBe(true)
    buttons[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(opened.map(([item, side]) => [item.name, side])).toEqual([['Rent', 'right']])
  })

  it('a long name is cut in the drawing and whole in its accessible name', () => {
    const long = 'A category with a very long name that someone typed in full'
    mount(
      cashFlowReply([
        { type: 'income', name: 'Salary', cents: 400000 },
        { type: 'expense', name: long, cents: 310000 },
      ]),
      600
    )
    const node = host.querySelector(`[data-test-id="analytics-flow-node-right-category:${long}"]`)!
    expect(node.querySelector('text')!.textContent!.endsWith('…')).toBe(true)
    expect(node.getAttribute('aria-label')).toContain(long)
  })
})

// Every write reads the period again, and each answer is made of new objects. The entries open
// over the chart, so what is edited there sends the focus back to the row that opened them.
describe('CashFlowChart, read again', () => {
  const answer = (rent: number, more: CashFlowGroup[] = []) =>
    cashFlowReply([
      { type: 'income', name: 'Salary', cents: 400000 },
      { type: 'expense', name: 'Rent', cents: rent },
      { type: 'expense', name: 'Groceries', cents: 60000 },
      ...more,
    ])

  function mountRead(width: number) {
    const [reply, setReply] = createSignal(answer(310000))
    host = document.createElement('div')
    document.body.append(host)
    dispose = render(
      () => (
        <CashFlowChart
          reply={reply()}
          periodText="November 2026"
          money={money}
          middleLabel="Income"
          fallbackWidth={width}
          onOpen={() => {}}
        />
      ),
      host
    )
    return setReply
  }

  it.each([
    ['a phone', 360, 'analytics-flow-row-right-category:Groceries'],
    ['a wide card', 1000, 'analytics-flow-node-right-category:Groceries'],
  ])('keeps its rows and the focus on %s, with the new figures', (_, width, id) => {
    const setReply = mountRead(width)
    const row = () => host.querySelector<HTMLElement | SVGElement>(`[data-test-id="${id}"]`)!
    const before = row()
    before.focus()

    setReply(answer(310000, [{ type: 'expense', name: 'Groceries', cents: 1500 }]))
    expect(row()).toBe(before)
    expect(document.activeElement).toBe(before)
    expect(before.getAttribute('aria-label')).toBe('Groceries, €615.00, 15%')
    expect(before.textContent).toContain('€615.00')

    // One more category is one more row, in its place, and nothing else is drawn again.
    setReply(answer(310000, [{ type: 'expense', name: 'Fuel', cents: 200000 }]))
    expect(row()).toBe(before)
    const order = [...host.querySelectorAll('[data-flow-side="right"]')]
    expect(order.map((el) => el.getAttribute('data-flow-key'))).toEqual([
      'category:Rent',
      'category:Fuel',
      'category:Groceries',
    ])
  })
})
