/**
 * "Worth a look" on Progress (Look.tsx): a row for each piece of advice, its rest folded under it.
 * A long history can raise many, so the first three show and a button shows the rest.
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { slots } from '../../../core/richText'
import Look, { LOOK_SHOWN } from '../Look'
import type { JSX } from 'solid-js'
import type { AdviceCard } from '../../../core/achievements/advice'

const card = (n: number): AdviceCard => ({
  id: `card-${n}`,
  kind: 'budget-drift',
  circle: 2,
  tone: 'warn',
  title: `Card ${n}`,
  detail: `Detail ${n}`,
  figure: String(n),
  link: { page: 'budgets', label: 'Budgets' },
  weight: 100 - n,
  row: {
    name: `Card ${n}`,
    amount: `€${n}`,
    says: `${slots('amount').amount} of €50`,
    say: `Say ${n}`,
    more: `More ${n}.`,
  },
})
const cards = (n: number): AdviceCard[] => Array.from({ length: n }, (_, i) => card(i + 1))

let host: HTMLDivElement
let dispose: (() => void) | undefined
afterEach(() => {
  dispose?.()
  host?.remove()
})
const mount = (el: () => JSX.Element): HTMLDivElement => {
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(el, host)
  return host
}
const titles = (c: HTMLElement): string[] =>
  [...c.querySelectorAll('[data-advice-card]')].map(
    (li) => li.querySelector('[data-advice-title]')!.textContent!
  )
const toggle = (c: HTMLElement): HTMLButtonElement | null =>
  c.querySelector('[data-test-id="advice-toggle"]')

describe('Worth a look list', () => {
  it('shows three cards and a button for the rest', () => {
    expect(LOOK_SHOWN).toBe(3)
    const c = mount(() => <Look cards={cards(7)} onOpen={vi.fn()} onDismiss={vi.fn()} />)
    expect(titles(c)).toEqual(['Card 1', 'Card 2', 'Card 3'])
    const button = toggle(c)!
    expect(button.textContent).toBe('Show 4 more')
    expect(button.getAttribute('aria-expanded')).toBe('false')
    // The button names the list it opens, and sits in the same container as that list.
    const list = c.querySelector(`#${button.getAttribute('aria-controls')}`)!
    expect(list.tagName).toBe('UL')
    expect(list.parentElement).toBe(button.parentElement)
  })

  it('draws the figure and what is over inside their sentences', () => {
    const [plain, over] = [card(1), card(2)]
    over.row.say = `On course for €60, ${slots('over').over}`
    over.row.over = '€10 over'
    const alone = card(3)
    alone.row = { name: 'Card 3', amount: '€3', over: 'Set to miss May 2026', more: 'More 3.' }
    const c = mount(() => <Look cards={[plain, over, alone]} onOpen={vi.fn()} />)
    const lines = [...c.querySelectorAll('summary')].map((row) =>
      [...row.children].filter((el) => el.tagName === 'SPAN').map((el) => el.innerHTML)
    )
    expect(lines.map(([first]) => first.replace(/<!--.*?-->/g, ''))).toEqual([
      '<b data-advice-title="">Card 1</b><span><b>€1</b> of €50</span>',
      '<b data-advice-title="">Card 2</b><span><b>€2</b> of €50</span>',
      '<b data-advice-title="">Card 3</b><span><b>€3</b></span>',
    ])
    expect(lines.map(([, second]) => second.replace(/<!--.*?-->|<svg.*/g, ''))).toEqual([
      '<span>Say 1</span>',
      '<span>On course for €60, <em>€10 over</em></span>',
      '<span><em>Set to miss May 2026</em></span>',
    ])
  })

  it('opens to every card and closes again', () => {
    const c = mount(() => <Look cards={cards(5)} onOpen={vi.fn()} onDismiss={vi.fn()} />)
    toggle(c)!.click()
    expect(titles(c)).toHaveLength(5)
    expect(toggle(c)!.textContent).toBe('Show fewer')
    expect(toggle(c)!.getAttribute('aria-expanded')).toBe('true')
    toggle(c)!.click()
    expect(titles(c)).toHaveLength(3)
    expect(toggle(c)!.getAttribute('aria-expanded')).toBe('false')
  })

  it('has no button when three cards or fewer are left', () => {
    const c = mount(() => <Look cards={cards(3)} onOpen={vi.fn()} onDismiss={vi.fn()} />)
    expect(titles(c)).toHaveLength(3)
    expect(toggle(c)).toBeNull()
  })

  it('moves the next card up when one is dismissed', () => {
    const [list, setList] = createSignal(cards(5))
    const onDismiss = vi.fn((gone: AdviceCard) => setList((l) => l.filter((x) => x.id !== gone.id)))
    const c = mount(() => <Look cards={list()} onOpen={vi.fn()} onDismiss={onDismiss} />)
    ;(c.querySelector('[aria-label="Dismiss: Card 2"]') as HTMLButtonElement).click()
    expect(onDismiss.mock.calls[0][0].id).toBe('card-2')
    expect(titles(c)).toEqual(['Card 1', 'Card 3', 'Card 4'])
    expect(toggle(c)!.textContent).toBe('Show 1 more')
    ;(c.querySelector('[aria-label="Dismiss: Card 1"]') as HTMLButtonElement).click()
    expect(titles(c)).toEqual(['Card 3', 'Card 4', 'Card 5'])
    expect(toggle(c)).toBeNull()
  })

  it('closes again once dismissals leave nothing hidden, so new cards start folded', () => {
    const [list, setList] = createSignal(cards(5))
    const c = mount(() => (
      <Look
        cards={list()}
        onOpen={vi.fn()}
        onDismiss={(gone) => setList((l) => l.filter((x) => x.id !== gone.id))}
      />
    ))
    toggle(c)!.click()
    expect(toggle(c)!.textContent).toBe('Show fewer')
    ;(c.querySelector('[aria-label="Dismiss: Card 5"]') as HTMLButtonElement).click()
    ;(c.querySelector('[aria-label="Dismiss: Card 4"]') as HTMLButtonElement).click()
    expect(toggle(c)).toBeNull()
    setList((l) => [...l, card(8), card(9)])
    expect(titles(c)).toEqual(['Card 1', 'Card 2', 'Card 3'])
    expect(toggle(c)!.textContent).toBe('Show 2 more')
    expect(toggle(c)!.getAttribute('aria-expanded')).toBe('false')
  })

  describe('where focus goes after a dismissal', () => {
    const live = (n: number) => {
      const [list, setList] = createSignal(cards(n))
      const c = mount(() => (
        <Look
          cards={list()}
          onOpen={vi.fn()}
          onDismiss={(gone) => setList((l) => l.filter((x) => x.id !== gone.id))}
        />
      ))
      return c
    }
    const dismiss = async (c: HTMLElement, title: string): Promise<void> => {
      const button = c.querySelector(`[aria-label="Dismiss: ${title}"]`) as HTMLButtonElement
      button.focus()
      button.click()
      await Promise.resolve()
    }

    /** The row whose heading has focus: opening it is what comes next. */
    const focused = () =>
      document.activeElement?.matches('summary')
        ? document.activeElement.querySelector('[data-advice-title]')!.textContent
        : null

    it('moves to the next card', async () => {
      const c = live(5)
      await dismiss(c, 'Card 2')
      expect(focused()).toBe('Card 3')
    })

    it('moves to the card that moved up into the last place shown', async () => {
      const c = live(5)
      await dismiss(c, 'Card 3')
      expect(focused()).toBe('Card 4')
    })

    it('moves to the toggle when the last open card goes and others stay hidden', async () => {
      const c = live(5)
      toggle(c)!.click()
      await dismiss(c, 'Card 5')
      expect(titles(c)).toHaveLength(4)
      expect(document.activeElement).toBe(toggle(c))
    })

    it('moves to the card before when the last card goes and nothing is hidden', async () => {
      const c = live(2)
      await dismiss(c, 'Card 2')
      expect(focused()).toBe('Card 1')
    })

    it('moves to the line that says nothing is left when the last card goes', async () => {
      const c = live(1)
      await dismiss(c, 'Card 1')
      expect(document.activeElement).toBe(c.querySelector('[data-test-id="advice-empty"]'))
    })
  })

  it('sends a card link to the page it names', () => {
    const onOpen = vi.fn()
    const c = mount(() => <Look cards={cards(1)} onOpen={onOpen} onDismiss={vi.fn()} />)
    ;(c.querySelector('[data-advice-card] button') as HTMLButtonElement).click()
    expect(onOpen).toHaveBeenCalledWith('budgets')
  })

  it('says the figure on the row, and folds the circle it counts toward under it', () => {
    const c = mount(() => (
      <Look
        cards={[card(1), { ...card(2), kind: 'goal-pace', circle: 3 }]}
        onOpen={vi.fn()}
        onDismiss={vi.fn()}
      />
    ))
    const rows = [...c.querySelectorAll('[data-advice-card]')]
    expect(rows.map((row) => row.querySelector('summary')!.textContent)).toEqual([
      'Card 1€1 of €50Say 1',
      'Card 2€2 of €50Say 2',
    ])
    expect(rows.map((row) => row.querySelector('details')!.open)).toEqual([false, false])
    const links = rows.map((row) => row.querySelector<HTMLAnchorElement>('details a')!)
    expect(links.map((a) => [a.textContent, a.getAttribute('href'), a.ariaLabel])).toEqual([
      ['Paying your way', '#progress/2', 'Counts toward Paying your way'],
      ['Breathing room', '#progress/3', 'Counts toward Breathing room'],
    ])
  })

  it('offers no way to dismiss or restore where nothing may be written', () => {
    const c = mount(() => <Look cards={cards(1)} onOpen={vi.fn()} />)
    expect(c.querySelector('[data-dismiss]')).toBeNull()
    expect(c.querySelector('[data-test-id="advice-restore"]')).toBeNull()
  })

  describe('a budget drawn to its limit', () => {
    const bars = (gauge: { spent: number; limit: number; ahead: number | null }) => {
      const c = mount(() => (
        <Look cards={[{ ...card(1), row: { ...card(1).row, gauge } }]} onOpen={vi.fn()} />
      ))
      const out = Object.fromEntries(
        [...c.querySelectorAll<HTMLElement>('[data-bar]')].map((bar) => [
          bar.dataset.bar,
          [bar.style.left, bar.style.width],
        ])
      )
      dispose?.()
      host.remove()
      return out
    }

    it('keeps every limit at the same place, and spending inside it', () => {
      expect(bars({ spent: 50, limit: 100, ahead: null })).toEqual({
        base: ['', ''],
        spent: ['0%', '36%'],
        limit: ['72%', ''],
      })
    })

    it('draws where the month is heading, and what of that is past the limit', () => {
      const drawn = bars({ spent: 50, limit: 100, ahead: 125 })
      expect(drawn.ahead).toEqual(['36%', '36%'])
      expect(drawn['ahead-past']).toEqual(['calc(72% + 3px)', 'max(2px, 18% - 3px)'])
      expect(drawn.past).toBeUndefined()
    })

    it('draws what is spent past the limit, never past the end of the row', () => {
      const drawn = bars({ spent: 900, limit: 100, ahead: 950 })
      expect(drawn.spent).toEqual(['0%', '72%'])
      expect(drawn.past).toEqual(['calc(72% + 3px)', 'max(2px, 28% - 3px)'])
      expect(drawn.ahead).toBeUndefined()
    })
  })
})
