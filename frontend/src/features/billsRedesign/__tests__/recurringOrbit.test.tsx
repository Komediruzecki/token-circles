/**
 * The wheel of bills (RecurringOrbit.tsx): what stands on it, what brings a category round, and the
 * colours to give one. Where each thing stands is billWheel.test.ts. Invented bills.
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CATEGORY_COLORS } from '../../../../../shared/categoryColors'
import { clusterRecurringItems } from '../clusterRecurringItems'
import RecurringOrbit from '../RecurringOrbit'
import type { RecurringRecord } from '../clusterRecurringItems'
import type { RecurringOrbitProps } from '../RecurringOrbit'

const TODAY = '2026-12-10'
const [ROSE] = CATEGORY_COLORS

const bill = (
  id: number,
  name: string,
  amount: number,
  category: string,
  due = '2026-12-28',
  color: string | null = null
): RecurringRecord => ({
  id,
  name,
  amount,
  due_date: due,
  next_due_date: due,
  frequency: 'monthly',
  paid: false,
  autopay: false,
  profile_id: 1,
  category_name: category,
  category_color: color,
  is_active: 1,
})

/** Four categories, the largest first; the next bill is the streaming one. */
const BILLS = [
  bill(1, 'Sample Lettings', 900, 'Housing'),
  bill(2, 'Sample Power', 80, 'Utilities', '2026-12-20', '#22c55e'),
  bill(3, 'Sample Rail Pass', 60, 'Transport', '2026-12-22', ROSE.color),
  ...['Film', 'Music', 'Games', 'News', 'Cloud'].map((what, i) =>
    bill(10 + i, `Sample ${what}`, 9 - i, 'Subscriptions', `2026-12-${12 + i}`)
  ),
]

let host: HTMLDivElement
let dispose: (() => void) | undefined
let width = 326
/** What it called, in order. */
let said: unknown[][] = []

beforeEach(() => {
  width = 326
  said = []
  // Layout as a browser gives it: nothing outside the page has a width.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement
  ) {
    const wide = this.isConnected ? width : 0
    return { width: wide, height: wide, left: 0, top: 0, right: wide, bottom: wide } as DOMRect
  })
})
afterEach(() => {
  dispose?.()
  host.remove()
  vi.restoreAllMocks()
})

const get = (id: string) => host.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const all = (selector: string) => [...host.querySelectorAll<HTMLElement>(selector)]
const group = (id: string) => get(`orbit-cluster-${id}`)!
const bills = () => all('[data-test-id^="orbit-satellite-"]').map((el) => el.dataset.testId)
/** Where a circle stands, in degrees from 0 to 360. */
const at = (el: HTMLElement) =>
  ((Math.round(parseFloat(el.style.getPropertyValue('--a'))) % 360) + 360) % 360

function mount(records = BILLS, more: Partial<RecurringOrbitProps> = {}) {
  const [locked, setLocked] = createSignal<string | null>(null)
  host = document.createElement('div')
  document.body.append(host)
  dispose = render(
    () => (
      <RecurringOrbit
        model={clusterRecurringItems(records, TODAY)}
        lockedClusterId={locked()}
        onLockCluster={(id) => {
          said.push(['lock', id])
          setLocked(id)
        }}
        onOpenItem={(id) => said.push(['open', id])}
        onShowAllInList={(id) => said.push(['list', id])}
        onPaint={(cluster, color) => said.push(['paint', cluster.id, color])}
        today={TODAY}
        {...more}
      />
    ),
    host
  )
  return { setLocked }
}

/** A finger on the wheel, from the middle of the 326 px it measures, by steps. */
function swipe(from: [number, number], ...steps: [number, number][]) {
  const face = group('housing').parentElement!
  const send = (type: string, [x, y]: [number, number], time: number) => {
    const event = new PointerEvent(type, {
      pointerId: 1,
      button: 0,
      buttons: type === 'pointerup' ? 0 : 1,
      clientX: 163 + x,
      clientY: 163 + y,
      bubbles: true,
    })
    Object.defineProperty(event, 'timeStamp', { value: time })
    face.dispatchEvent(event)
  }
  send('pointerdown', from, 0)
  steps.forEach((step, i) => {
    send('pointermove', step, 200 * (i + 1))
  })
  send('pointerup', steps[steps.length - 1]!, 200 * steps.length + 1)
}

describe('the wheel of bills', () => {
  it.each([
    [326, 90],
    [620, 0],
  ])('%i px wide is drawn at that width before anything paints', (px, rest) => {
    width = px
    mount()
    expect(get('orbit-wheel')!.hasAttribute('data-wide')).toBe(px > 500)
    expect(at(group('subscriptions'))).toBe(rest)
  })

  it('opens on the category whose bill comes next, with its amount in the middle', () => {
    mount()
    expect(group('subscriptions').getAttribute('aria-expanded')).toBe('true')
    expect(get('orbit-core-label')!.textContent).toBe('Subscriptions')
    expect(get('orbit-core-value')!.textContent).toMatch(/35.*\/mo/)
    expect(get('orbit-next')!.textContent).toMatch(/Next: Sample Film.*2d.*9/)
    // The list below still shows everything.
    expect(said).toEqual([])
  })

  it('stands as many bills on a phone as fit with their names, and counts the others', () => {
    mount()
    expect(bills()).toEqual([
      'orbit-satellite-10',
      'orbit-satellite-11',
      'orbit-satellite-12',
      'orbit-satellite-more',
    ])
    expect(get('orbit-satellite-more')!.textContent).toContain('+2')
    get('orbit-satellite-more')!.click()
    expect(said).toEqual([
      ['lock', 'subscriptions'],
      ['list', 'subscriptions'],
    ])
  })

  it('has room for all five on a wide card', () => {
    width = 620
    mount()
    expect(bills()).toHaveLength(5)
    expect(get('orbit-satellite-more')).toBeNull()
  })

  it('brings a category round with a tap, and stays there when the list shows all again', () => {
    const { setLocked } = mount()
    group('housing').click()
    expect(said).toEqual([['lock', 'housing']])
    expect(at(group('housing'))).toBe(90)
    expect(bills()).toEqual(['orbit-satellite-1'])
    expect(get('orbit-core-label')!.textContent).toBe('Housing')
    setLocked(null)
    expect(at(group('housing'))).toBe(90)
    expect(bills()).toEqual(['orbit-satellite-1'])
  })

  it('opens the bill that is tapped, and the one the line under it tells of', () => {
    mount()
    get('orbit-satellite-11')!.click()
    const line = get('orbit-next')!
    line.click()
    get('orbit-satellite-12')!.dispatchEvent(new FocusEvent('focus'))
    expect(line.textContent).toMatch(/^Sample Games/)
    line.click()
    expect(said).toEqual([
      ['open', 11],
      ['open', 10],
      ['open', 12],
    ])
  })
})

describe('turned with a finger', () => {
  // Subscriptions rests at the bottom; Housing, a quarter further on, stands at the left.
  const quarter = 84 * Math.PI * 0.5
  it.each<[string, [number, number], [number, number][]]>([
    [
      'up along its right side',
      [90, 20],
      [
        [84, -10],
        [70, -50],
        [40, -80],
        [10, -90],
      ],
    ],
    [
      'down along its left side',
      [-90, -20],
      [
        [-84, 10],
        [-70, 50],
        [-40, 80],
        [-10, 90],
      ],
    ],
    [
      'sideways from the middle',
      [30, 0],
      [
        [0, 0],
        [-30, 0],
        [30 - quarter, 0],
      ],
    ],
    [
      'up from the middle',
      [0, 30],
      [
        [0, 0],
        [0, -30],
        [0, 30 - quarter],
      ],
    ],
  ])('%s brings the next category round', (_, from, steps) => {
    mount()
    expect(at(group('housing'))).toBe(180)
    swipe(from, ...steps)
    expect(said).toEqual([['lock', 'housing']])
    expect(at(group('housing'))).toBe(90)
  })

  it('stays with the open one after a small turn, and says nothing', () => {
    mount()
    swipe([90, 0], [90, 9], [88, 18])
    expect(at(group('subscriptions'))).toBe(90)
    expect(said).toEqual([])
  })

  it('does not turn for a mouse let go outside it that comes back with no button down', () => {
    mount()
    const face = group('housing').parentElement!
    const send = (type: string, x: number, y: number, held: number) =>
      face.dispatchEvent(
        new PointerEvent(type, {
          pointerId: 1,
          pointerType: 'mouse',
          button: type === 'pointermove' ? -1 : 0,
          buttons: held,
          clientX: x,
          clientY: y,
          bubbles: true,
        })
      )
    // Pressed at the rim and let go past it: the wheel hears of no pointerup.
    send('pointerdown', 323, 163, 1)
    send('pointermove', 300, 200, 0)
    send('pointermove', 250, 260, 0)
    expect(at(group('subscriptions'))).toBe(90)
    expect(get('orbit-wheel')!.hasAttribute('data-held')).toBe(false)

    // The next press turns it as ever.
    send('pointerdown', 253, 163, 1)
    send('pointermove', 250, 200, 1)
    expect(get('orbit-wheel')!.hasAttribute('data-held')).toBe(true)
  })

  it('turns for a finger after a mouse was let go outside it', () => {
    mount()
    group('housing').parentElement!.dispatchEvent(
      new PointerEvent('pointerdown', {
        pointerId: 7,
        pointerType: 'mouse',
        button: 0,
        buttons: 1,
        clientX: 323,
        clientY: 163,
        bubbles: true,
      })
    )
    const quarter = 84 * Math.PI * 0.5
    swipe([0, 30], [0, 0], [0, -30], [0, 30 - quarter])
    expect(said).toEqual([['lock', 'housing']])
  })

  it('takes a finger that hardly moves for a tap', () => {
    mount()
    swipe([90, 0], [90, 5])
    expect(get('orbit-wheel')!.hasAttribute('data-held')).toBe(false)
    expect(said).toEqual([])
  })
})

describe('the colour of a category', () => {
  it('is on its circle once a person has picked one, and one the app gave is not', () => {
    mount()
    const own = all('[data-test-id^="orbit-cluster-"][data-own]')
    expect(own.map((el) => el.dataset.testId)).toEqual(['orbit-cluster-transport'])
    expect(own[0]!.style.getPropertyValue('--own')).toMatch(/^oklch/)
    group('transport').click()
    expect(get('orbit-satellites')!.style.getPropertyValue('--own')).toMatch(/^oklch/)
  })

  it('is picked in the middle, where the open category is named', () => {
    mount(BILLS, { painting: true })
    expect(get('orbit-core-value')).toBeNull()
    const swatches = () =>
      [...get('orbit-palette')!.querySelectorAll('button')].map((el) => [
        el.getAttribute('aria-label'),
        el.getAttribute('aria-pressed'),
      ])
    expect(swatches()).toEqual([
      ['No color', 'true'],
      ...CATEGORY_COLORS.map(({ name }) => [name, 'false']),
    ])
    group('transport').click()
    expect(swatches().filter(([, pressed]) => pressed === 'true')).toEqual([['Rose', 'true']])
    const [none, , amber] = get('orbit-palette')!.querySelectorAll('button')
    amber!.click()
    none!.click()
    expect(said.slice(1)).toEqual([
      ['paint', 'transport', CATEGORY_COLORS[1].color],
      ['paint', 'transport', null],
    ])
  })

  it('says why a circle takes none', () => {
    mount(BILLS, { painting: true, notPainted: () => 'Several categories' })
    expect(get('orbit-palette')!.textContent).toBe('SubscriptionsSeveral categories')
    expect(get('orbit-palette')!.querySelector('button')).toBeNull()
  })
})
