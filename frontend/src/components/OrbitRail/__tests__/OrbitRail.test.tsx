/**
 * The Orbit rail in jsdom (components/OrbitRail/OrbitRail.tsx). jsdom has no matchMedia, so the
 * rail takes its desktop layout, 'rail'. What is checked here is what a screen reader and a
 * keyboard get: one nav named Main holding every page once, its label always in the tree, the
 * page on screen marked current, and groups that are disclosure buttons: Enter, Space or Right
 * opens one and moves focus to its first page, Up and Down walk it, Escape or Left closes it and
 * hands focus back. Layout, motion and colour are measured in the browser (tests/redesign).
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { OrbitRail } from '../OrbitRail'
import { RAIL_GROUPS, RAIL_PAGES } from '../railModel'
import { PIN_KEY, resetRailStateForTests } from '../railState'

const LABELS: Record<string, string> = {
  dashboard: 'Dashboard',
  transactions: 'Transactions',
  categories: 'Categories',
  accounts: 'Accounts',
  bills: 'Bills',
  progress: 'Progress',
  budgets: 'Budgets',
  goals: 'Savings Goals',
  loans: 'Loans',
  retirement: 'Retirement',
  compound: 'Compound Interest',
  emergency: 'Emergency Fund',
  rentBuy: 'Rent vs Buy',
  analytics: 'Analytics',
  portfolio: 'Portfolio',
  tags: 'Tags',
  housing: 'Housing',
  counterparties: 'Counterparties',
  import: 'Import',
  settings: 'Settings',
}
const ITEMS = RAIL_PAGES.map((name) => ({ name, label: LABELS[name] }))

const disposers: (() => void)[] = []

beforeEach(() => {
  localStorage.clear()
  resetRailStateForTests()
})

afterEach(() => {
  while (disposers.length) disposers.pop()?.()
  document.body.innerHTML = ''
  resetRailStateForTests()
})

function mount(options: { page?: string; signedIn?: boolean } = {}) {
  const [page, setPage] = createSignal(options.page ?? 'dashboard')
  const [open, setOpen] = createSignal(false)
  const calls = { navigate: [] as string[], tours: 0, dismiss: 0, login: 0, logout: 0, create: 0 }
  const host = document.createElement('div')
  document.body.append(host)
  disposers.push(
    render(
      () => (
        <OrbitRail
          items={ITEMS}
          activePage={page}
          onNavigate={(p) => {
            calls.navigate.push(p)
            setPage(p)
          }}
          onTours={() => (calls.tours += 1)}
          household={{
            open,
            onToggle: () => setOpen(!open()),
            onDismiss: () => {
              calls.dismiss += 1
              setOpen(false)
            },
            profiles: () => [
              { id: 1, name: 'Mara' },
              { id: 2, name: 'Ivo' },
            ],
            selectedIds: () => [1],
            currentId: () => 1,
            chipLabel: () => 'Mara',
            initial: () => 'M',
            signedIn: () => options.signedIn ?? true,
            onToggleProfile: () => {},
            onSelectProfile: () => {},
            onCreateProfile: () => (calls.create += 1),
            onLogin: () => (calls.login += 1),
            onLogout: () => (calls.logout += 1),
            chipRef: () => {},
          }}
        />
      ),
      host
    )
  )
  const q = (selector: string): HTMLElement => {
    const el = host.querySelector<HTMLElement>(selector)
    if (!el) throw new Error(`no ${selector}`)
    return el
  }
  return { host, calls, setPage, q }
}

const key = (el: Element, k: string) =>
  el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
const click = (el: Element, detail: number) =>
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail }))
const groupButton = (host: HTMLElement, label: string) => {
  const found = [...host.querySelectorAll('button[aria-expanded]')].find(
    (b) => b.textContent?.trim() === label
  )
  if (!found) throw new Error(`no group ${label}`)
  return found as HTMLButtonElement
}

describe('the Orbit rail', () => {
  it('lists every page once, as a link named by its label, in one nav named Main', () => {
    const { host } = mount()
    const navs = host.querySelectorAll('nav')
    expect(navs).toHaveLength(1)
    expect(navs[0].getAttribute('aria-label')).toBe('Main')
    const links = [...host.querySelectorAll<HTMLAnchorElement>('[data-test-id^="nav-link-"]')]
    expect(links.map((a) => a.dataset.testId).sort()).toEqual(
      RAIL_PAGES.map((p) => `nav-link-${p}`).sort()
    )
    for (const a of links) {
      const page = a.dataset.testId!.slice('nav-link-'.length)
      expect(a.getAttribute('href')).toBe(`#${page}`)
      expect(a.textContent?.trim()).toBe(LABELS[page])
      expect(navs[0].contains(a)).toBe(true)
    }
  })

  it('keeps every label in the accessibility tree; the glyphs and the moon stay out of it', () => {
    const { host } = mount()
    for (const svg of host.querySelectorAll('nav svg')) {
      expect(svg.closest('[aria-hidden="true"]')).not.toBeNull()
    }
    for (const link of host.querySelectorAll('nav a, nav button')) {
      expect(link.closest('[aria-hidden="true"]')).toBeNull()
      expect(link.textContent?.trim()).not.toBe('')
    }
  })

  it('marks the page on screen, and the group that holds it', () => {
    const { host, setPage, q } = mount()
    expect([...host.querySelectorAll('[aria-current="page"]')].map((a) => a.textContent)).toEqual([
      'Dashboard',
    ])
    setPage('goals')
    expect(q('[data-test-id="nav-link-goals"]').getAttribute('aria-current')).toBe('page')
    expect(host.querySelectorAll('[aria-current="page"]')).toHaveLength(1)
    expect(groupButton(host, 'Planning').hasAttribute('data-current')).toBe(true)
    expect(groupButton(host, 'Reports').hasAttribute('data-current')).toBe(false)
  })

  it('names its four groups as disclosure buttons that control their pages', () => {
    const { host } = mount()
    for (const group of RAIL_GROUPS) {
      const button = groupButton(host, group.label)
      expect(button.getAttribute('aria-expanded')).toBe('false')
      const list = document.getElementById(button.getAttribute('aria-controls')!)
      expect(list).not.toBeNull()
      expect([...list!.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(
        group.pages.map((p) => `#${p}`)
      )
    }
  })

  it('opens a group on Right, walks it with Up and Down, and closes it on Escape', () => {
    const { host, q } = mount()
    const planning = groupButton(host, 'Planning')
    planning.focus()
    key(planning, 'ArrowRight')
    expect(planning.getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(q('[data-test-id="nav-link-budgets"]'))
    key(document.activeElement!, 'ArrowDown')
    expect(document.activeElement).toBe(q('[data-test-id="nav-link-goals"]'))
    key(document.activeElement!, 'ArrowUp')
    key(document.activeElement!, 'ArrowUp')
    expect(document.activeElement).toBe(q('[data-test-id="nav-link-retirement"]'))
    key(document.activeElement!, 'Escape')
    expect(planning.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(planning)
  })

  it('opens a group on Enter or Space and moves focus in; Left closes it', () => {
    const { host, q } = mount()
    const tools = groupButton(host, 'Tools')
    tools.focus()
    // A button activated from the keyboard fires a click with no pointer detail.
    click(tools, 0)
    expect(tools.getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(q('[data-test-id="nav-link-housing"]'))
    key(document.activeElement!, 'ArrowLeft')
    expect(tools.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(tools)
  })

  it('opens one flyout at a time, and a page in it navigates and closes it', () => {
    const { host, calls, q } = mount()
    const planning = groupButton(host, 'Planning')
    const reports = groupButton(host, 'Reports')
    click(planning, 1)
    expect(planning.getAttribute('aria-expanded')).toBe('true')
    click(reports, 1)
    expect(planning.getAttribute('aria-expanded')).toBe('false')
    expect(reports.getAttribute('aria-expanded')).toBe('true')
    click(q('[data-test-id="nav-link-tags"]'), 1)
    expect(calls.navigate).toEqual(['tags'])
    expect(reports.getAttribute('aria-expanded')).toBe('false')
    expect(q('[data-test-id="nav-link-tags"]').getAttribute('aria-current')).toBe('page')
  })

  it('takes a closed flyout out of the tab order at once, while it is still fading out', () => {
    const { host } = mount()
    const reports = groupButton(host, 'Reports')
    // Solid sets inert as a property, which jsdom keeps as a plain one and does not reflect.
    const inert = () => {
      const el = host.querySelector<HTMLElement>('#rail-group-reports')
      return el !== null && (el.inert || el.hasAttribute('inert'))
    }
    expect(inert()).toBe(true)
    click(reports, 1)
    expect(inert()).toBe(false)
    click(reports, 1)
    expect(reports.getAttribute('aria-expanded')).toBe('false')
    expect(inert()).toBe(true)
  })

  it('navigates from an everyday token', () => {
    const { calls, q } = mount()
    click(q('[data-test-id="nav-link-bills"]'), 1)
    expect(calls.navigate).toEqual(['bills'])
  })

  it('pins open and keeps the choice; open, a group unfolds in place and is remembered', () => {
    const { host, q } = mount()
    const rail = q('[data-layout]')
    expect(rail.dataset.layout).toBe('rail')
    const pin = q('button[aria-pressed]')
    expect(pin.getAttribute('aria-label')).toBe('Keep the sidebar open')
    expect(pin.getAttribute('aria-pressed')).toBe('false')
    click(pin, 1)
    expect(localStorage.getItem(PIN_KEY)).toBe('1')
    expect(rail.dataset.layout).toBe('open')
    expect(q('button[aria-pressed]').getAttribute('aria-pressed')).toBe('true')
    const planning = groupButton(host, 'Planning')
    expect(planning.getAttribute('aria-expanded')).toBe('false')
    click(planning, 1)
    expect(planning.getAttribute('aria-expanded')).toBe('true')
    expect(JSON.parse(localStorage.getItem('sidebarGroupsOpen')!)).toEqual({ Planning: true })
    const list = document.getElementById(planning.getAttribute('aria-controls')!)!
    expect(list.hidden).toBe(false)
  })

  it('opens the tour menu from Tours', () => {
    const { calls, q } = mount()
    const tours = q('[data-test-id="whats-new-btn"]')
    expect(tours.textContent?.trim()).toBe('Tours')
    click(tours, 1)
    expect(calls.tours).toBe(1)
  })
})

describe("the rail's household placeholder", () => {
  it("opens today's profile menu from the chip, and Escape closes it onto the chip", () => {
    const { host, calls, q } = mount()
    const chip = q('[data-test-id="profile-dropdown-btn"]')
    expect(chip.getAttribute('aria-expanded')).toBe('false')
    expect(host.querySelector('[data-profile-id]')).toBeNull()
    click(chip, 1)
    expect(chip.getAttribute('aria-expanded')).toBe('true')
    expect(host.querySelectorAll('[data-profile-id]')).toHaveLength(2)
    expect(q('[data-test-id="profile-create-item"]').textContent?.trim()).toBe('Create Profile')
    const names = [...host.querySelectorAll('#rail-household button')].map((b) =>
      b.textContent?.trim()
    )
    expect(names).toEqual(['Create Profile', 'Manage Account', 'Logout'])
    expect(host.querySelector('[title="Logout"]')).not.toBeNull()
    click(q('[data-test-id="profile-create-item"]'), 1)
    expect(calls.create).toBe(1)
    key(q('#rail-household'), 'Escape')
    expect(calls.dismiss).toBe(1)
    expect(document.activeElement).toBe(chip)
  })

  it('offers Login on the rail and Sign In in the menu while no one is signed in', () => {
    const { host, calls, q } = mount({ signedIn: false })
    const login = [...host.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Login'
    )
    expect(login).toBeDefined()
    click(login!, 1)
    expect(calls.login).toBe(1)
    click(q('[data-test-id="profile-dropdown-btn"]'), 1)
    const names = [...host.querySelectorAll('#rail-household button')].map((b) =>
      b.textContent?.trim()
    )
    expect(names).toEqual(['Create Profile', 'Sign In'])
  })
})
