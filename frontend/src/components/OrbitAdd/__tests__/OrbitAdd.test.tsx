/**
 * The add button and its fan (components/OrbitAdd/OrbitAdd.tsx): its names, how the fan opens and
 * shuts, where focus goes, its keys, and what a chip runs.
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { orbitAddOpen, pressOrbitAdd } from '../../../core/orbitAdd'
import { registerPageAdds } from '../../../core/pageAddsRegistry'
import { lockDocumentScroll } from '../../../core/scrollLock'
import { resetSingleKeySwitch, setSingleKeyShortcuts } from '../../../core/singleKeySwitch'
import { setTourSteps, SPOTLIGHT_TOURS, tourSteps } from '../../../core/spotlightStore'
import { getCategorySvg } from '../../CategoryIcon'
import { ORBIT_ADD_MENU_ID, OrbitAdd } from '../OrbitAdd'
import type { Mock } from 'vitest'
import type { PageName } from '../../../types/models'

const undo: Array<() => void> = []
let host: HTMLDivElement | null = null
let unmount: (() => void) | null = null
let bill: Mock<() => void>
let subscription: Mock<() => void>
let account: Mock<() => void>
let addTransaction: Mock<() => void>

beforeEach(() => {
  bill = vi.fn<() => void>()
  subscription = vi.fn<() => void>()
  account = vi.fn<() => void>()
  addTransaction = vi.fn<() => void>()
  undo.push(registerPageAdds('bills', { bill, subscription }))
  undo.push(registerPageAdds('accounts', { account }))
})

afterEach(() => {
  unmount?.()
  host?.remove()
  unmount = null
  host = null
  for (const dispose of undo.splice(0)) dispose()
  resetSingleKeySwitch()
  vi.unstubAllGlobals()
})

function setup(start: PageName) {
  const [page, setPage] = createSignal<PageName>(start)
  host = document.createElement('div')
  document.body.appendChild(host)
  unmount = render(() => <OrbitAdd page={page} onAddTransaction={addTransaction} />, host)
  const button = byTestId('orbit-add-btn')!
  return { page, setPage, button }
}

const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-test-id="${id}"]`)
const menu = () => document.querySelector<HTMLElement>('[role="menu"]')
const chips = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
/** What it is called: its text without what is hidden from a screen reader. */
const label = (chip: HTMLElement) =>
  [...chip.children]
    .filter((part) => part.getAttribute('aria-hidden') !== 'true')
    .map((part) => part.textContent)
    .join('')
/** What stands under its icon. */
const word = (chip: HTMLElement) => chip.querySelector('[data-label]')?.textContent
const click = (el: Element) => {
  el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
}
const key = (key: string, init: KeyboardEventInit = {}) => {
  document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  )
}

describe('on a page with adds of its own', () => {
  it('is "Add", a menu button for the fan', () => {
    const { button } = setup('bills')
    expect(button.getAttribute('aria-label')).toBe('Add')
    expect(button.getAttribute('aria-haspopup')).toBe('menu')
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(button.getAttribute('aria-controls')).toBe(ORBIT_ADD_MENU_ID)
    expect(menu()).toBeNull()
  })

  it("opens a menu named Add: the page's adds in order, then Add transaction, focus on the top one", () => {
    const { button } = setup('bills')
    click(button)
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(menu()!.getAttribute('aria-label')).toBe('Add')
    expect(menu()!.id).toBe(ORBIT_ADD_MENU_ID)
    expect(chips().map(label)).toEqual(['Add bill', 'Add subscription', 'Add transaction'])
    expect(chips().map(word)).toEqual(['Bill', 'Subscription', 'Transaction'])
    expect(chips().map((chip) => chip.getAttribute('data-test-id'))).toEqual([
      'add-bill-btn',
      'add-subscription-btn',
      'orbit-add-transaction',
    ])
    expect(document.activeElement).toBe(chips()[0])
    expect(orbitAddOpen()).toBe(true)
  })

  // One arrow here and two on the wheel behind it: two signs for one thing on one screen.
  it('draws a subscription as the category of that name is drawn', () => {
    click(setup('bills').button)
    const drawn = chips()[1].querySelector('svg path')?.getAttribute('d')
    expect(drawn).toBe(
      (getCategorySvg('Subscriptions') as SVGElement).querySelector('path')?.getAttribute('d')
    )
  })

  it('walks the chips with the arrows, Home and End, without wrapping', () => {
    const { button } = setup('bills')
    click(button)
    const [first, second, third] = chips()
    key('ArrowDown')
    expect(document.activeElement).toBe(second)
    key('ArrowLeft')
    expect(document.activeElement).toBe(third)
    key('ArrowDown')
    expect(document.activeElement).toBe(third)
    key('ArrowUp')
    expect(document.activeElement).toBe(second)
    key('Home')
    expect(document.activeElement).toBe(first)
    key('ArrowRight')
    expect(document.activeElement).toBe(first)
    key('End')
    expect(document.activeElement).toBe(third)
  })

  it('from the button, an arrow goes to the top chip first', () => {
    const { button } = setup('bills')
    click(button)
    const [first] = chips()
    for (const arrow of ['ArrowDown', 'ArrowLeft', 'ArrowUp', 'ArrowRight']) {
      button.focus()
      key(arrow)
      expect(document.activeElement, arrow).toBe(first)
    }
    button.focus()
    key('End')
    expect(document.activeElement).toBe(chips()[2])
  })

  it('keeps its arrows to itself: nothing further up hears them', () => {
    const heard = vi.fn()
    document.addEventListener('keydown', heard)
    try {
      const { button } = setup('bills')
      click(button)
      key('ArrowLeft')
      key('ArrowRight')
      expect(heard).not.toHaveBeenCalled()
    } finally {
      document.removeEventListener('keydown', heard)
    }
  })

  const routes: Array<[string, () => void]> = [
    [
      'Escape',
      () => {
        key('Escape')
      },
    ],
    [
      'Tab',
      () => {
        key('Tab')
      },
    ],
    [
      'Shift+Tab',
      () => {
        key('Tab', { shiftKey: true })
      },
    ],
    [
      'a press on the dimmed page',
      () => {
        click(byTestId('orbit-add-scrim')!)
      },
    ],
    [
      'the close',
      () => {
        click(byTestId('orbit-add-btn')!)
      },
    ],
  ]
  for (const [how, shut] of routes) {
    it(`shuts with ${how}, and focus goes back to the button`, () => {
      const { button } = setup('bills')
      click(button)
      key('ArrowDown')
      shut()
      expect(button.getAttribute('aria-expanded')).toBe('false')
      expect(menu()).toBeNull()
      expect(document.activeElement).toBe(button)
      expect(orbitAddOpen()).toBe(false)
    })
  }

  it('shuts, then runs the chip picked with Enter, with focus on the button as it runs', () => {
    const { button } = setup('bills')
    let focusAtRun: Element | null = null
    subscription.mockImplementation(() => {
      focusAtRun = document.activeElement
    })
    click(button)
    key('ArrowDown')
    key('Enter')
    expect(subscription).toHaveBeenCalledTimes(1)
    expect(bill).not.toHaveBeenCalled()
    expect(focusAtRun).toBe(button)
    expect(button.getAttribute('aria-expanded')).toBe('false')
  })

  it('runs Add transaction from its chip, picked with a click or Space', () => {
    const { button } = setup('accounts')
    click(button)
    expect(chips().map(label)).toEqual(['Add account', 'Add transaction'])
    click(chips()[1])
    expect(addTransaction).toHaveBeenCalledTimes(1)
    click(button)
    key(' ')
    expect(account).toHaveBeenCalledTimes(1)
  })

  it('stands the choices round the button, Add transaction last, on its left', () => {
    const { button } = setup('bills')
    click(button)
    const at = (name: string) =>
      chips().map((chip) => parseFloat(chip.closest('li')!.style.getPropertyValue(name)))
    expect(at('--x')).toEqual([...at('--x')].sort((a, b) => b - a))
    expect(at('--y')).toEqual([...at('--y')].sort((a, b) => a - b))
    expect(new Set(at('--x')).size).toBe(3)
    for (const y of at('--y')) expect(y).toBeLessThan(0)
  })

  describe('pressed and held', () => {
    /** A finger on the button, `x` and `y` from where it came down. */
    const finger = (button: HTMLElement, type: string, x = 0, y = 0, id = 7) =>
      button.dispatchEvent(
        new PointerEvent(type, { bubbles: true, pointerId: id, clientX: 340 + x, clientY: 760 + y })
      )
    const tapEnd = (button: HTMLElement) => {
      finger(button, 'pointerup')
      button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    }

    it('is open as the finger comes down, and stays open as it lifts, focus on the top one', () => {
      const { button } = setup('bills')
      finger(button, 'pointerdown')
      expect(orbitAddOpen()).toBe(true)
      button.focus()
      tapEnd(button)
      expect(orbitAddOpen()).toBe(true)
      expect(document.activeElement).toBe(chips()[0])
      // The next tap is the close.
      finger(button, 'pointerdown')
      expect(orbitAddOpen()).toBe(true)
      tapEnd(button)
      expect(orbitAddOpen()).toBe(false)
    })

    it('picks the choice it has slid to when it lets go there, once', () => {
      const { button } = setup('bills')
      finger(button, 'pointerdown')
      finger(button, 'pointermove', -70, -5)
      expect(chips().map((chip) => /near/.test(chip.className))).toEqual([false, false, true])
      finger(button, 'pointermove', -50, -50)
      expect(chips().map((chip) => /near/.test(chip.className))).toEqual([false, true, false])
      finger(button, 'pointerup', -50, -50)
      button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
      expect(subscription).toHaveBeenCalledTimes(1)
      expect(bill).not.toHaveBeenCalled()
      expect(addTransaction).not.toHaveBeenCalled()
      expect(orbitAddOpen()).toBe(false)
    })

    it('picks nothing when it slides back, or away from every choice', () => {
      const { button } = setup('bills')
      finger(button, 'pointerdown')
      finger(button, 'pointermove', -50, -50)
      finger(button, 'pointermove', 5, 40)
      finger(button, 'pointerup', 5, 40)
      for (const run of [bill, subscription, addTransaction]) expect(run).not.toHaveBeenCalled()
      expect(orbitAddOpen()).toBe(true)
    })

    it('leaves the key its press after a finger the system took away', () => {
      const { button } = setup('bills')
      finger(button, 'pointerdown')
      finger(button, 'pointercancel')
      button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }))
      expect(orbitAddOpen()).toBe(false)
    })
  })

  it("shuts when the page's adds go away while it is open, and stays shut when they are back", () => {
    const { button } = setup('bills')
    click(button)
    expect(orbitAddOpen()).toBe(true)
    // Bills takes its adds back without a page change, as a page does when it goes.
    for (const dispose of undo.splice(0)) dispose()
    expect(orbitAddOpen()).toBe(false)
    expect(button.getAttribute('aria-label')).toBe('Add transaction')
    expect(document.activeElement).toBe(button)
    undo.push(registerPageAdds('bills', { bill, subscription }))
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(menu()).toBeNull()
    expect(orbitAddOpen()).toBe(false)
  })

  it('shuts when the page changes under it', () => {
    const { button, setPage } = setup('bills')
    click(button)
    setPage('accounts')
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(orbitAddOpen()).toBe(false)
  })

  it('locks document scroll while open and shares the counted lock with other overlays', () => {
    const { button } = setup('bills')
    expect(document.documentElement.style.overflow).toBe('')
    click(button)
    expect(document.documentElement.style.overflow).toBe('hidden')
    const releaseOther = lockDocumentScroll()
    key('Escape')
    // Another holder is still active, so document scroll stays locked until it releases.
    expect(document.documentElement.style.overflow).toBe('hidden')
    releaseOther()
    expect(document.documentElement.style.overflow).toBe('')
  })
})

describe('on a page without adds of its own', () => {
  it('is "Add transaction" and opens the quick entry straight away', () => {
    const { button } = setup('dashboard')
    expect(button.getAttribute('aria-label')).toBe('Add transaction')
    expect(button.hasAttribute('aria-haspopup')).toBe(false)
    expect(button.hasAttribute('aria-expanded')).toBe(false)
    expect(button.hasAttribute('aria-controls')).toBe(false)
    click(button)
    expect(addTransaction).toHaveBeenCalledTimes(1)
    expect(menu()).toBeNull()
    expect(byTestId('orbit-add-fan')).toBeNull()
  })

  it('follows the page: a page that mounts its adds gets the fan', () => {
    const { button, setPage } = setup('goals')
    expect(button.getAttribute('aria-label')).toBe('Add transaction')
    undo.push(registerPageAdds('goals', { goal: () => {} }))
    expect(button.getAttribute('aria-label')).toBe('Add')
    setPage('dashboard')
    expect(button.getAttribute('aria-label')).toBe('Add transaction')
  })
})

describe('the single-key shortcuts, N and T', () => {
  /** Touch sizes, as a phone or a coarse pointer gets them. */
  const touchLayout = () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
  }

  it('N, as App sends it, is a press: the fan opens with focus on the top chip', () => {
    const { button } = setup('bills')
    pressOrbitAdd()
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(chips()[0])
    // On a page without adds, a press is the quick entry.
    unmount?.()
    host?.remove()
    setup('dashboard')
    pressOrbitAdd()
    expect(addTransaction).toHaveBeenCalledTimes(1)
  })

  it('in the open fan, N shuts it with focus back on the button, and nothing further up hears it', () => {
    const { button } = setup('bills')
    const heard = vi.fn()
    document.addEventListener('keydown', heard)
    click(button)
    key('n')
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(button)
    expect(heard).not.toHaveBeenCalled()
    document.removeEventListener('keydown', heard)
  })

  it('in the open fan, T picks Add transaction, whichever chip has focus', () => {
    const { button } = setup('bills')
    click(button)
    key('T')
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(addTransaction).toHaveBeenCalledTimes(1)
    expect(bill).not.toHaveBeenCalled()
  })

  it('in the open fan, N and T do nothing with Ctrl, Cmd or Alt held, or when switched off', () => {
    const { button } = setup('bills')
    click(button)
    key('t', { ctrlKey: true })
    key('n', { altKey: true })
    key('t', { metaKey: true })
    setSingleKeyShortcuts(false)
    key('t')
    key('n')
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(addTransaction).not.toHaveBeenCalled()
  })

  it('shows T beside Add transaction on mouse layouts, and names both keys', () => {
    const { button } = setup('bills')
    click(button)
    const [bills, , transaction] = chips()
    expect(transaction.querySelector('kbd')?.textContent).toBe('T')
    expect(transaction.querySelector('kbd')?.getAttribute('aria-hidden')).toBe('true')
    expect(transaction.getAttribute('aria-keyshortcuts')).toBe('T')
    expect(button.getAttribute('aria-keyshortcuts')).toBe('N')
    expect(bills.querySelector('kbd')).toBeNull()
    expect(bills.hasAttribute('aria-keyshortcuts')).toBe(false)
  })

  it('shows no key on touch layouts, and names it still', () => {
    touchLayout()
    const { button } = setup('bills')
    click(button)
    const transaction = chips()[2]
    expect(transaction.querySelector('kbd')).toBeNull()
    expect(transaction.getAttribute('aria-keyshortcuts')).toBe('T')
  })

  it('shows and names no key while the single-key shortcuts are off', () => {
    setSingleKeyShortcuts(false)
    const { button } = setup('bills')
    click(button)
    const transaction = chips()[2]
    expect(transaction.querySelector('kbd')).toBeNull()
    expect(transaction.hasAttribute('aria-keyshortcuts')).toBe(false)
    expect(button.hasAttribute('aria-keyshortcuts')).toBe(false)
  })
})

describe('the guided tours', () => {
  const billsAdd = SPOTLIGHT_TOURS.flatMap((t) => t.steps).find(
    (s) => s.targetSelector === '[data-tour="bills-add"]'
  )!

  afterEach(() => setTourSteps([]))

  it('point their header-add steps at the button while it is drawn, and back when it goes', () => {
    setTourSteps([billsAdd])
    setup('bills')
    expect(tourSteps()[0]).toMatchObject({
      targetSelector: '[data-tour="orbit-add"]',
      description: 'Press the add button at the bottom right, then Add bill.',
    })
    expect(byTestId('orbit-add-btn')!.matches(tourSteps()[0].targetSelector)).toBe(true)
    unmount?.()
    unmount = null
    expect(tourSteps()[0]).toBe(billsAdd)
  })
})
