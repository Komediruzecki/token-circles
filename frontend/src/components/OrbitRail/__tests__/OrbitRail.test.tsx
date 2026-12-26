/**
 * The Orbit rail in jsdom (components/OrbitRail/OrbitRail.tsx). jsdom has no matchMedia, so the
 * rail takes its desktop layout, 'rail'. What is checked here is what a screen reader and a
 * keyboard get: one nav named Main holding every page once, its label always in the tree, the
 * page on screen marked current, and groups that are disclosure buttons: Enter, Space or Right
 * opens a flyout and moves focus to its first page (in the open layout Enter and Space keep focus
 * on the header), Up and Down walk it, Escape or Left closes it and hands focus back. Layout,
 * motion and colour are measured in the browser (tests/redesign).
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { initialsOf } from '../../../utils/profileInitials'
import { satelliteAngle } from '../orbitGeometry'
import { OrbitRail } from '../OrbitRail'
import styles from '../OrbitRail.module.css'
import { GROUPS_OPEN_KEY, RAIL_GROUPS, RAIL_PAGES } from '../railModel'
import { PIN_KEY, resetRailStateForTests } from '../railState'

const LABELS: Record<string, string> = {
  dashboard: 'Dashboard',
  transactions: 'Transactions',
  categories: 'Categories',
  accounts: 'Accounts',
  bills: 'Bills',
  progress: 'Progress',
  budgets: 'Budgets',
  goals: 'Savings goals',
  loans: 'Loans',
  retirement: 'Retirement',
  compound: 'Compound interest',
  emergency: 'Emergency fund',
  rentBuy: 'Rent vs buy',
  grossNet: 'Gross to net (Croatia)',
  carCosts: 'Car costs',
  analytics: 'Analytics',
  portfolio: 'Portfolio',
  tags: 'Tags',
  housing: 'Housing',
  counterparties: 'Counterparties',
  people: 'Who owes whom',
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

type Profile = { id: number; name: string }

function mount(
  options: {
    page?: string
    signedIn?: boolean
    profiles?: Profile[]
    selected?: number[]
    current?: number
    /** On a phone, whether the drawer is open. */
    drawerOpen?: () => boolean
  } = {}
) {
  const [page, setPage] = createSignal(options.page ?? 'dashboard')
  const [open, setOpen] = createSignal(false)
  const profiles = options.profiles ?? [
    { id: 1, name: 'Mara' },
    { id: 2, name: 'Ivo' },
  ]
  const [selected, setSelected] = createSignal<number[]>(options.selected ?? [1])
  const current = () => options.current ?? selected()[0]
  const calls = {
    navigate: [] as string[],
    tours: 0,
    dismiss: 0,
    login: 0,
    logout: 0,
    create: 0,
    picked: [] as number[],
    /** The household calls, in order. */
    order: [] as string[],
  }
  const host = document.createElement('div')
  document.body.append(host)
  disposers.push(
    render(
      () => (
        <OrbitRail
          items={ITEMS}
          drawerOpen={options.drawerOpen}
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
              calls.order.push('dismiss')
              setOpen(false)
            },
            profiles: () => profiles,
            selectedIds: selected,
            currentId: current,
            signedIn: () => options.signedIn ?? true,
            // As App does: the last profile in view stays in view.
            onToggleProfile: (id) => {
              const now = selected()
              if (!now.includes(id)) setSelected([...now, id])
              else if (now.length > 1) setSelected(now.filter((x) => x !== id))
            },
            onSelectProfile: (id) => {
              calls.picked.push(id)
              setSelected([id])
              setOpen(false)
            },
            onCreateProfile: () => {
              calls.create += 1
              calls.order.push('create')
            },
            onLogin: () => {
              calls.login += 1
              calls.order.push('login')
            },
            onManageAccount: () => {
              calls.order.push('account')
            },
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
/** A mouse pointer's enter or leave, which the flyouts listen for (pointer events do not bubble). */
const pointer = (el: Element, type: 'pointerenter' | 'pointerleave', at = { x: 0, y: 0 }) => {
  const e = new MouseEvent(type, { clientX: at.x, clientY: at.y })
  Object.defineProperty(e, 'pointerType', { value: 'mouse' })
  el.dispatchEvent(e)
}
/** Longer than the pointer's dwell before a flyout opens, and its grace before one closes. */
const DWELL = 200
const GRACE = 300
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

  it('lays a lit copy of the glyph over each page and group disc, and none on Tours or the chip', () => {
    const { host } = mount()
    const tokens = [
      ...host.querySelectorAll<HTMLElement>('a[data-test-id^="nav-link-"]'),
      ...host.querySelectorAll<HTMLElement>('button[aria-controls^="rail-group-"]'),
    ].filter((t) => t.querySelector(`.${styles.disc}`))
    // Six everyday pages, Settings and four groups: the pages inside groups draw nodes.
    expect(tokens).toHaveLength(11)
    for (const token of tokens) {
      const disc = token.querySelector(`.${styles.disc}`)!
      const lit = disc.querySelector(`:scope > .${styles.lit}`)
      expect(lit, token.textContent ?? '').not.toBeNull()
      expect(lit!.getAttribute('aria-hidden')).toBe('true')
      // The same glyph, drawn again on the lit disc.
      expect(lit!.querySelector('svg')?.innerHTML).toBe(
        disc.querySelector(':scope > svg')?.innerHTML
      )
    }
    for (const id of ['whats-new-btn', 'profile-dropdown-btn']) {
      expect(host.querySelector(`[data-test-id="${id}"] .${styles.lit}`), id).toBeNull()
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
    // The pin's name says what a press does next.
    const pin = q('button[aria-label="Keep the sidebar open"]')
    expect(pin.title).toBe('Keep the sidebar open')
    expect(pin.hasAttribute('aria-pressed')).toBe(false)
    click(pin, 1)
    expect(localStorage.getItem(PIN_KEY)).toBe('1')
    expect(rail.dataset.layout).toBe('open')
    expect(pin.getAttribute('aria-label')).toBe('Collapse the sidebar')
    expect(pin.title).toBe('Collapse the sidebar')
    const planning = groupButton(host, 'Planning')
    expect(planning.getAttribute('aria-expanded')).toBe('false')
    click(planning, 1)
    expect(planning.getAttribute('aria-expanded')).toBe('true')
    expect(JSON.parse(localStorage.getItem(GROUPS_OPEN_KEY)!)).toEqual({ Planning: true })
    const list = document.getElementById(planning.getAttribute('aria-controls')!)!
    expect(list.hidden).toBe(false)
  })

  it('opens, on the open rail, the group that holds the page on screen, and stores nothing', () => {
    localStorage.setItem(PIN_KEY, '1')
    const { host, setPage } = mount({ page: 'tags' })
    expect(groupButton(host, 'Reports').getAttribute('aria-expanded')).toBe('true')
    for (const other of ['Planning', 'Calculators', 'Tools']) {
      expect(groupButton(host, other).getAttribute('aria-expanded')).toBe('false')
    }
    expect(localStorage.getItem(GROUPS_OPEN_KEY)).toBeNull()
    // Every layout marks the group the page is in.
    expect(groupButton(host, 'Reports').hasAttribute('data-current')).toBe(true)
    // A page in another group opens that group too; the first stays as it was.
    setPage('housing')
    expect(groupButton(host, 'Tools').getAttribute('aria-expanded')).toBe('true')
    expect(groupButton(host, 'Reports').getAttribute('aria-expanded')).toBe('true')
    expect(groupButton(host, 'Tools').hasAttribute('data-current')).toBe(true)
    expect(groupButton(host, 'Reports').hasAttribute('data-current')).toBe(false)
  })

  it("keeps a group's stored choice over the page on screen", () => {
    localStorage.setItem(PIN_KEY, '1')
    localStorage.setItem(GROUPS_OPEN_KEY, JSON.stringify({ Reports: false }))
    const { host, setPage } = mount({ page: 'tags' })
    const reports = groupButton(host, 'Reports')
    expect(reports.getAttribute('aria-expanded')).toBe('false')
    expect(reports.hasAttribute('data-current')).toBe(true)
    setPage('analytics')
    expect(reports.getAttribute('aria-expanded')).toBe('false')
  })

  it("keeps its open groups under a key of its own, and leaves the old sidebar's alone", () => {
    localStorage.setItem(PIN_KEY, '1')
    // The old sidebar's own choices, under its own names, which the rail must not read.
    const old = JSON.stringify({ Planning: true, Analytics: false })
    localStorage.setItem('sidebarGroupsOpen', old)
    const { host } = mount()
    expect(GROUPS_OPEN_KEY).not.toBe('sidebarGroupsOpen')
    const planning = groupButton(host, 'Planning')
    expect(planning.getAttribute('aria-expanded')).toBe('false')
    click(planning, 1)
    expect(JSON.parse(localStorage.getItem(GROUPS_OPEN_KEY)!)).toEqual({ Planning: true })
    expect(localStorage.getItem('sidebarGroupsOpen')).toBe(old)
  })

  it('on the open rail, Enter or Space folds and unfolds a group in place; focus stays on it', () => {
    localStorage.setItem(PIN_KEY, '1')
    const { host, q } = mount()
    const tools = groupButton(host, 'Tools')
    tools.focus()
    click(tools, 0)
    expect(tools.getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(tools)
    click(tools, 0)
    expect(tools.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(tools)
    // Right moves in, unfolding the group first; Left comes back out.
    key(tools, 'ArrowRight')
    expect(tools.getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(q('[data-test-id="nav-link-housing"]'))
    key(document.activeElement!, 'ArrowLeft')
    expect(document.activeElement).toBe(tools)
  })

  it('gives focus to the token when the pointer leaves a flyout that holds it, and it closes', () => {
    vi.useFakeTimers()
    try {
      const { host, q } = mount()
      const planning = groupButton(host, 'Planning')
      const item = planning.closest('li')!
      pointer(item, 'pointerenter')
      vi.advanceTimersByTime(DWELL)
      expect(planning.getAttribute('aria-expanded')).toBe('true')
      // Tab carries focus into the flyout the pointer opened; then the pointer wanders off.
      q('[data-test-id="nav-link-budgets"]').focus()
      pointer(item, 'pointerleave', { x: 900, y: 400 })
      vi.advanceTimersByTime(GRACE)
      expect(planning.getAttribute('aria-expanded')).toBe('false')
      expect(document.activeElement).toBe(planning)
    } finally {
      vi.useRealTimers()
    }
  })

  it("gives focus to the token when the pointer opens another group's flyout over one that holds it", () => {
    vi.useFakeTimers()
    try {
      const { host, q } = mount()
      const planning = groupButton(host, 'Planning')
      const calculators = groupButton(host, 'Calculators')
      planning.focus()
      click(planning, 0)
      expect(document.activeElement).toBe(q('[data-test-id="nav-link-budgets"]'))
      pointer(calculators.closest('li')!, 'pointerenter')
      vi.advanceTimersByTime(DWELL)
      expect(calculators.getAttribute('aria-expanded')).toBe('true')
      expect(planning.getAttribute('aria-expanded')).toBe('false')
      expect(document.activeElement).toBe(planning)
    } finally {
      vi.useRealTimers()
    }
  })

  it('leaves focus where it is when a flyout that does not hold it closes', () => {
    const { host } = mount()
    const tools = groupButton(host, 'Tools')
    click(tools, 1)
    const field = document.createElement('input')
    document.body.append(field)
    field.focus()
    field.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    expect(tools.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(field)
  })

  it('leaves focus where Tab took it when focus leaves an open flyout', () => {
    const { host, q } = mount()
    const tools = groupButton(host, 'Tools')
    tools.focus()
    click(tools, 0)
    expect(document.activeElement).toBe(q('[data-test-id="nav-link-housing"]'))
    const settings = q('[data-test-id="nav-link-settings"]')
    settings.focus()
    expect(tools.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(settings)
  })

  it('closes an open flyout when the rail scrolls past a small slip, keeping focus without scrolling back', () => {
    const { host, q } = mount()
    const scroll = q('nav > div')
    const planning = groupButton(host, 'Planning')
    const focusSpy = vi.spyOn(planning, 'focus')
    planning.focus()
    focusSpy.mockClear()

    scroll.scrollTop = 100
    click(planning, 0)
    expect(planning.getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(q('[data-test-id="nav-link-budgets"]'))

    // A stale scroll event with no movement, and a small slip (6 px), keep the flyout open.
    scroll.dispatchEvent(new Event('scroll'))
    expect(planning.getAttribute('aria-expanded')).toBe('true')
    scroll.scrollTop = 106
    scroll.dispatchEvent(new Event('scroll'))
    expect(planning.getAttribute('aria-expanded')).toBe('true')

    // Scrolling further shuts the flyout and returns focus with preventScroll so the scroll holds.
    scroll.scrollTop = 140
    scroll.dispatchEvent(new Event('scroll'))
    expect(planning.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(planning)
    expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true })
  })

  it("watches the lists that mount later for size, as the open layout's do", () => {
    const watched = new Set<Element>()
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(el: Element) {
          watched.add(el)
        }
        unobserve(el: Element) {
          watched.delete(el)
        }
        disconnect() {
          watched.clear()
        }
      }
    )
    try {
      const { host, q } = mount()
      click(q('button[aria-label="Keep the sidebar open"]'), 1)
      const inline = [...host.querySelectorAll('ul[id^="rail-group-"]')]
      expect(inline).toHaveLength(RAIL_GROUPS.length)
      for (const list of inline) expect(watched.has(list), list.id).toBe(true)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('leaves every group folded on the narrow rail, marking the one the page is in', () => {
    const { host } = mount({ page: 'tags' })
    for (const group of RAIL_GROUPS) {
      expect(groupButton(host, group.label).getAttribute('aria-expanded')).toBe('false')
    }
    expect(groupButton(host, 'Reports').hasAttribute('data-current')).toBe(true)
  })

  it('opens the tour menu from Tours', () => {
    const { calls, q } = mount()
    const tours = q('[data-test-id="whats-new-btn"]')
    expect(tours.textContent?.trim()).toBe('Tours')
    click(tours, 1)
    expect(calls.tours).toBe(1)
  })
})

const FIVE: Profile[] = [
  { id: 1, name: 'Mara Horvat' },
  { id: 2, name: 'Ivo' },
  { id: 3, name: 'Lena' },
  { id: 4, name: 'Toma' },
  { id: 5, name: 'Nika' },
]

describe("the rail's household", () => {
  /** What the chip draws: its disc's letters, its satellites' angles, its label and its name. */
  const chipOf = (host: HTMLElement) => {
    const chip = host.querySelector<HTMLElement>('[data-test-id="profile-dropdown-btn"]')!
    const disc = chip.querySelector<HTMLElement>(`.${styles.disc}`)!
    return {
      chip,
      discs: chip.querySelectorAll(`.${styles.disc}`).length,
      letters: disc.textContent,
      angles: [...disc.querySelectorAll<HTMLElement>(`.${styles.sat}`)].map((s) =>
        s.style.getPropertyValue('--a')
      ),
      label: chip.querySelector(`.${styles.pill}`)?.textContent,
      name: chip.getAttribute('aria-label'),
    }
  }
  const angles = (count: number) =>
    Array.from({ length: count }, (_, i) => `${satelliteAngle(i, count)}deg`)

  it('draws the primary profile as a token, with a satellite for each other profile in view', () => {
    const { q } = mount({ profiles: FIVE.slice(0, 3), selected: [1, 2, 3], current: 2 })
    const chip = chipOf(q('[data-layout]'))
    expect(chip.discs).toBe(1)
    expect(chip.letters).toBe('Iv')
    expect(chip.angles).toEqual(angles(2))
    expect(chip.label).toBe('Ivo + 2')
    expect(chip.name).toBe('Ivo and 2 more profiles')
    expect(chip.chip.getAttribute('aria-haspopup')).toBe('dialog')
  })

  it('names the demo household by its primary profile and the count of the others', () => {
    const demo: Profile[] = [
      { id: 1, name: 'Example Low Income' },
      { id: 2, name: 'Example Mid Income' },
      { id: 3, name: 'Example High Income' },
    ]
    const { q } = mount({ profiles: demo, selected: [1, 2, 3], current: 2 })
    const chip = chipOf(q('[data-layout]'))
    expect(chip.letters).toBe('EM')
    expect(chip.label).toBe('Example Mid Income + 2')
    expect(chip.name).toBe('Example Mid Income and 2 more profiles')
  })

  it('counts one more profile in the singular', () => {
    const { q } = mount({ profiles: FIVE.slice(0, 2), selected: [1, 2], current: 1 })
    const chip = chipOf(q('[data-layout]'))
    expect(chip.angles).toEqual(angles(1))
    expect(chip.label).toBe('Mara Horvat + 1')
    expect(chip.name).toBe('Mara Horvat and 1 more profile')
  })

  it('draws one profile alone as a single disc with no satellites, and names it in full', () => {
    const { q } = mount({ profiles: FIVE, selected: [1], current: 1 })
    const chip = chipOf(q('[data-layout]'))
    expect(chip.discs).toBe(1)
    expect(chip.letters).toBe('MH')
    expect(chip.angles).toEqual([])
    expect(chip.label).toBe('Mara Horvat')
    expect(chip.name).toBe('Mara Horvat')
  })

  it('stops at eight satellites; the label and the name count every profile in view', () => {
    const many: Profile[] = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, name: `P${i + 1}` }))
    const { q } = mount({ profiles: many, selected: many.map((p) => p.id), current: 3 })
    const chip = chipOf(q('[data-layout]'))
    expect(chip.letters).toBe('P3')
    expect(chip.angles).toEqual(angles(8))
    expect(chip.label).toBe('P3 + 11')
    expect(chip.name).toBe('P3 and 11 more profiles')
  })

  // Before profiles shared one set of rules, a local-first rename stored the name as sent, blank
  // included, and a rename that sends the stored name back keeps it.
  it('calls a profile whose name is blank "Unnamed profile", alone and with others', () => {
    const blank: Profile[] = [
      { id: 1, name: '   ' },
      { id: 2, name: 'Mara Horvat' },
      { id: 3, name: '' },
    ]
    const alone = chipOf(mount({ profiles: blank, selected: [1], current: 1 }).q('[data-layout]'))
    // The disc takes its letters from the name it shows, as for any other profile.
    expect(alone.letters).toBe('UP')
    expect(alone.label).toBe('Unnamed profile')
    expect(alone.name).toBe('Unnamed profile')
    const all = chipOf(
      mount({ profiles: blank, selected: [1, 2, 3], current: 1 }).q('[data-layout]')
    )
    expect(all.label).toBe('Unnamed profile + 2')
    expect(all.name).toBe('Unnamed profile and 2 more profiles')
  })

  // Someone who keeps their data in the browser is not logged in to anything.
  it('says "No profile selected" when there are profiles but none is in view', () => {
    const none = chipOf(mount({ selected: [] }).q('[data-layout]'))
    expect(none.letters).toBe('?')
    expect(none.label).toBe('No profile selected')
    expect(none.name).toBe('No profile selected')
  })

  it('calls a profile whose name is blank "Unnamed profile" in the popover too', () => {
    const blank: Profile[] = [
      { id: 1, name: 'Mara Horvat' },
      { id: 2, name: '   ' },
    ]
    const { q } = mount({ profiles: blank, selected: [1], current: 1 })
    click(q('[data-test-id="profile-dropdown-btn"]'), 1)
    const row = q('[data-profile-id="2"]')
    expect(row.querySelector('input')?.getAttribute('aria-label')).toBe('Include Unnamed profile')
    expect(row.querySelector('button')?.textContent).toBe('Unnamed profile')
    // Other names read as they are kept.
    expect(q('[data-profile-id="1"] button').textContent).toBe('Mara Horvatprimary')
    expect(q('[data-profile-id="1"] input').getAttribute('aria-label')).toBe('Include Mara Horvat')
  })

  it('never lights the chip: it has no lit layer, whatever page is on screen', () => {
    const { q } = mount({ profiles: FIVE.slice(0, 3), selected: [1, 2, 3], current: 2 })
    const chip = chipOf(q('[data-layout]')).chip
    expect(chip.querySelector(`.${styles.lit}`)).toBeNull()
    expect(chip.hasAttribute('aria-current')).toBe(false)
  })

  it('takes the first letters of the first two words, or the first two of one word', () => {
    expect(initialsOf('Example Mid Income')).toBe('EM')
    expect(initialsOf('Personal Profile')).toBe('PP')
    expect(initialsOf('Lena')).toBe('Le')
    expect(initialsOf('  lena  ')).toBe('Le')
    expect(initialsOf('ana   marija horvat')).toBe('AM')
    expect(initialsOf('E2E Fixture')).toBe('EF')
    expect(initialsOf('Ž')).toBe('Ž')
    // A letter and its combining accent stay one letter.
    expect(initialsOf('émile')).toBe('Ém')
    expect(initialsOf('   ')).toBe('?')
  })

  it('renders the popover only while open, moves focus into it, and Escape closes it onto the chip', () => {
    const { host, calls, q } = mount()
    const chip = q('[data-test-id="profile-dropdown-btn"]')
    expect(chip.getAttribute('aria-expanded')).toBe('false')
    expect(chip.hasAttribute('aria-controls')).toBe(false)
    expect(host.querySelector('#rail-household')).toBeNull()
    click(chip, 1)
    const pop = q('#rail-household')
    expect(pop.getAttribute('role')).toBe('dialog')
    expect(pop.getAttribute('aria-label')).toBe('Profiles')
    expect(chip.getAttribute('aria-controls')).toBe('rail-household')
    expect(document.activeElement).toBe(q('[data-profile-id="1"] input'))
    expect(host.querySelectorAll('[data-profile-id]')).toHaveLength(2)
    key(document.activeElement!, 'Escape')
    expect(calls.dismiss).toBe(1)
    expect(host.querySelector('#rail-household')).toBeNull()
    expect(document.activeElement).toBe(chip)
  })

  it('closes when focus moves to a control outside it', () => {
    const { calls, q } = mount()
    click(q('[data-test-id="profile-dropdown-btn"]'), 1)
    const outside = q('[data-test-id="whats-new-btn"]')
    q('[data-profile-id="1"] input').dispatchEvent(
      new FocusEvent('focusout', { bubbles: true, relatedTarget: outside })
    )
    expect(calls.dismiss).toBe(1)
  })

  it('ticks a profile in, and keeps the last one ticked as App does', () => {
    const { q } = mount()
    click(q('[data-test-id="profile-dropdown-btn"]'), 1)
    const mara = q('[data-profile-id="1"] input') as HTMLInputElement
    const ivo = q('[data-profile-id="2"] input') as HTMLInputElement
    expect(mara.getAttribute('aria-label')).toBe('Include Mara')
    expect([mara.checked, ivo.checked]).toEqual([true, false])
    ivo.click()
    expect(ivo.checked).toBe(true)
    ivo.click()
    expect(ivo.checked).toBe(false)
    mara.click()
    expect(mara.checked).toBe(true)
  })

  it('makes a profile the primary from its name, then hands focus to the chip', () => {
    const { host, calls, q } = mount()
    const chip = q('[data-test-id="profile-dropdown-btn"]')
    click(chip, 1)
    expect(q('[data-profile-id="1"]').textContent).toContain('primary')
    expect(q('[data-profile-id="2"]').textContent).not.toContain('primary')
    const name = q('[data-profile-id="2"] span')
    expect(name.textContent).toBe('Ivo')
    expect(name.closest('button')?.title).toBe('Set as primary profile')
    click(name, 1)
    expect(calls.picked).toEqual([2])
    expect(host.querySelector('#rail-household')).toBeNull()
    expect(document.activeElement).toBe(chip)
  })

  it('closes before Create profile opens its dialog', () => {
    const { host, calls, q } = mount()
    click(q('[data-test-id="profile-dropdown-btn"]'), 1)
    click(q('[data-test-id="profile-create-item"]'), 1)
    expect(calls.order).toEqual(['dismiss', 'create'])
    expect(host.querySelector('#rail-household')).toBeNull()
  })

  // Manage account opens Settings, Account: a signed-in account is never asked to sign in.
  it('closes before Manage account opens Settings, Account, or Sign in opens sign-in', () => {
    for (const [signedIn, name, opened] of [
      [true, 'Manage account', 'account'],
      [false, 'Sign in', 'login'],
    ] as const) {
      const { host, calls, q } = mount({ signedIn })
      click(q('[data-test-id="profile-dropdown-btn"]'), 1)
      const action = [...host.querySelectorAll<HTMLElement>('#rail-household button')].find(
        (b) => b.textContent?.trim() === name
      )
      expect(action, name).toBeDefined()
      click(action!, 1)
      expect(calls.order, name).toEqual(['dismiss', opened])
      expect(host.querySelector('#rail-household'), name).toBeNull()
      while (disposers.length) disposers.pop()?.()
      document.body.innerHTML = ''
    }
  })

  const actions = (host: HTMLElement) =>
    [...host.querySelectorAll('#rail-household button:not([title="Set as primary profile"])')].map(
      (b) => b.textContent?.trim()
    )

  it('offers Manage account and Logout while signed in', () => {
    const { host, calls, q } = mount()
    click(q('[data-test-id="profile-dropdown-btn"]'), 1)
    expect(actions(host)).toEqual(['Create profile', 'Manage account', 'Logout'])
    const logout = q('#rail-household [title="Logout"]')
    click(logout, 1)
    expect(calls.logout).toBe(1)
  })

  it('keeps the chip while no one is signed in, with status caption and Sign in in the popover, and no Login token', () => {
    const { host, calls, q } = mount({ signedIn: false })
    const buttons = () => [...host.querySelectorAll('button')].map((b) => b.textContent?.trim())
    expect(buttons()).not.toContain('Login')
    click(q('[data-test-id="profile-dropdown-btn"]'), 1)
    expect(q('[data-test-id="household-auth-status"]').textContent?.trim()).toBe(
      'This browser only'
    )
    expect(actions(host)).toEqual(['Create profile', 'Sign in'])
    click(
      [...host.querySelectorAll<HTMLElement>('#rail-household button')].find(
        (b) => b.textContent?.trim() === 'Sign in'
      )!,
      1
    )
    expect(calls.login).toBe(1)
  })

  it('shows "Example data" in the popover status caption when viewing an example profile signed out', () => {
    const demo: Profile[] = [
      { id: 1, name: 'Example Low Income' },
      { id: 2, name: 'Example Mid Income' },
    ]
    const { host, q } = mount({ profiles: demo, selected: [2], current: 2, signedIn: false })
    click(q('[data-test-id="profile-dropdown-btn"]'), 1)
    expect(q('[data-test-id="household-auth-status"]').textContent?.trim()).toBe('Example data')
    expect(actions(host)).toEqual(['Create profile', 'Sign in'])
  })

  it('shows Login in place of the chip when there is no profile at all', () => {
    const { host, calls } = mount({ profiles: [], selected: [], signedIn: false })
    expect(host.querySelector('[data-test-id="profile-dropdown-btn"]')).toBeNull()
    const login = [...host.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Login'
    )
    expect(login).toBeDefined()
    click(login!, 1)
    expect(calls.login).toBe(1)
  })
})

describe("the rail as a phone's drawer", () => {
  // A window 390 px wide: the phone's and the tablet's queries match, the wide one does not.
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: /max-width/.test(query),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    resetRailStateForTests()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('is the open layout, shut and inert until the drawer opens, with no pin', () => {
    const [open, setOpen] = createSignal(false)
    const { host, q } = mount({ drawerOpen: open })
    const rail = q('[data-layout]')
    expect(rail.dataset.layout).toBe('open')
    expect(rail.dataset.drawer).toBe('shut')
    expect(rail.inert).toBe(true)
    expect(host.querySelector('button[aria-label="Keep the sidebar open"]')).toBeNull()
    // Groups unfold in place, as in the open layout.
    expect(host.querySelector('ul[id="rail-group-planning"]')).not.toBeNull()
    setOpen(true)
    expect(rail.dataset.drawer).toBe('open')
    expect(rail.inert).toBe(false)
  })

  it('closes the household popover when the drawer shuts', () => {
    const [open, setOpen] = createSignal(true)
    const { q, calls } = mount({ drawerOpen: open })
    click(q('[data-test-id="profile-dropdown-btn"]'), 1)
    expect(document.getElementById('rail-household')).not.toBeNull()
    setOpen(false)
    expect(calls.dismiss).toBe(1)
    expect(document.getElementById('rail-household')).toBeNull()
  })

  it('lets Escape bubble from an open group so one Escape closes the drawer, while Left still folds it', () => {
    const { host, q } = mount({ drawerOpen: () => true })
    const planning = groupButton(host, 'Planning')
    click(planning, 1)
    expect(planning.getAttribute('aria-expanded')).toBe('true')
    const onHeader = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    })
    planning.dispatchEvent(onHeader)
    expect(onHeader.defaultPrevented).toBe(false)
    expect(planning.getAttribute('aria-expanded')).toBe('true')
    const first = q('[data-test-id="nav-link-budgets"]')
    first.focus()
    const onItem = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    first.dispatchEvent(onItem)
    expect(onItem.defaultPrevented).toBe(false)
    expect(planning.getAttribute('aria-expanded')).toBe('true')
    key(first, 'ArrowLeft')
    expect(planning.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(planning)
  })

  it('scrolls a group unfolded behind the sticky foot just enough to show its first page, and leaves visible groups still', () => {
    const { host, q } = mount({ drawerOpen: () => true })
    const scroll = q('nav > div')
    const foot = q(`.${styles.foot}`)
    const rect = (top: number, height: number) => ({
      x: 0,
      y: top,
      left: 0,
      right: 280,
      top,
      bottom: top + height,
      width: 280,
      height,
      toJSON: () => ({}),
    })
    Object.defineProperty(scroll, 'getBoundingClientRect', {
      configurable: true,
      value: () => rect(100, 450),
    })
    Object.defineProperty(foot, 'getBoundingClientRect', {
      configurable: true,
      value: () => rect(450, 100),
    })

    // Planning has room above the foot: unfolding does not scroll.
    const planning = groupButton(host, 'Planning')
    const budgets = q('[data-test-id="nav-link-budgets"]')
    Object.defineProperty(planning, 'getBoundingClientRect', {
      configurable: true,
      value: () => rect(300, 44),
    })
    Object.defineProperty(budgets, 'getBoundingClientRect', {
      configurable: true,
      value: () => rect(346, 44),
    })
    scroll.scrollTop = 0
    click(planning, 1)
    expect(scroll.scrollTop).toBe(0)

    // Tools sits flush on the foot so its first page unfolds behind it: scrolls by the least
    // amount (46 px) to reveal Housing while keeping Tools on screen.
    const tools = groupButton(host, 'Tools')
    const firstToolLink = q('[data-test-id="nav-link-housing"]')
    Object.defineProperty(tools, 'getBoundingClientRect', {
      configurable: true,
      value: () => rect(406, 44),
    })
    Object.defineProperty(firstToolLink, 'getBoundingClientRect', {
      configurable: true,
      value: () => rect(452, 44),
    })
    scroll.scrollTop = 10
    click(tools, 1)
    expect(scroll.scrollTop).toBe(56)
  })

  it('takes no drawer marks on a wider window', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    resetRailStateForTests()
    const { q } = mount({ drawerOpen: () => true })
    const rail = q('[data-layout]')
    expect(rail.dataset.layout).toBe('rail')
    expect(rail.hasAttribute('data-drawer')).toBe(false)
    expect(rail.inert).toBeFalsy()
  })
})
