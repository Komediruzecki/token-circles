/**
 * The Orbit rail (brand redesign, phase one): the app's navigation as one column of tokens down
 * the left edge. App renders it at every width: on a phone it is the drawer (RailDrawer.tsx), the
 * open layout at 304 px with 44 px rows, off screen until the toggle opens it.
 *
 * Three layouts (railState.ts), each with main offset by the rail's width (Layout.module.css):
 * - 'rail', 76 px: a token's label opens as a pill on hover or focus; a group opens a flyout on
 *   hover, a click, or Enter, Space or Right.
 * - 'captioned', 96 px, tablet widths and wherever nothing hovers: captions under the tokens; a tap
 *   opens a group. On a touch screen of desktop width it keeps the pin.
 * - 'open', 248 px, pinned: labels beside the tokens; groups unfold in place.
 *
 * The moon, a 6 px dot, marks the page on screen: on the ring of its token, or on its satellite
 * when its group is folded, or on its node when the group is unfolded in place. It travels to the
 * next page in one move and is the only thing that moves when the page changes.
 */
import {
  createComputed,
  createEffect,
  createSignal,
  For,
  on,
  onCleanup,
  onMount,
  Show,
} from 'solid-js'
import { LogoMark } from '../Logo'
import { CONTROL_ICONS, PAGE_ICONS } from './icons'
import { layoutOrbit } from './orbitGeometry'
import styles from './OrbitRail.module.css'
import { RailGroupItem } from './RailGroup'
import { RailHousehold } from './RailHousehold'
import {
  EVERYDAY_PAGES,
  FOOT_PAGES,
  groupOf,
  RAIL_GROUPS,
  readGroupsOpen,
  writeGroupsOpen,
} from './railModel'
import { RailPin } from './RailPin'
import { railMode, railPinOffered, setRailPinned } from './railState'
import { placePill, RailToken } from './RailToken'
import type { RailGroupId, RailPage } from './icons'
import type { OrbitLayout } from './orbitGeometry'
import type { GroupControl, RailLayout } from './RailGroup'
import type { RailHouseholdProps } from './RailHousehold'
import type { RailGroup } from './railModel'

export interface RailNavItem {
  readonly name: string
  readonly label: string
}

export interface OrbitRailProps {
  /** App's navItems: the rail takes each page's label from here. */
  readonly items: readonly RailNavItem[]
  readonly activePage: () => string
  readonly onNavigate: (page: RailPage) => void
  readonly onPreload?: (page: RailPage) => void
  readonly onTours: () => void
  readonly household: RailHouseholdProps
  /** On a phone, whether the drawer is open. Shut, the rail is off screen and inert. */
  readonly drawerOpen?: () => boolean
}

type OpenHow = 'hover' | 'click' | 'key'

/** How long the pointer rests on a group before its flyout opens: less once the rail is warm. */
const DWELL_MS = 120
const WARM_DWELL_MS = 40
/** After the pointer leaves a group and its flyout, the flyout waits this long before closing. */
const GRACE_MS = 250
/** The rail warms once the pointer has been on it this long, and cools this long after it leaves. */
const WARM_MS = 160
const COOL_MS = 400
/** How far the rail must scroll before an open flyout closes: a small slip of the finger stays open. */
const SCROLL_CLOSE_PX = 8

type Point = { readonly x: number; readonly y: number }

/** Inside the triangle a, b, c (either winding). */
function inTriangle(p: Point, a: Point, b: Point, c: Point): boolean {
  const side = (p1: Point, p2: Point) => (p.x - p2.x) * (p1.y - p2.y) - (p1.x - p2.x) * (p.y - p2.y)
  const d1 = side(a, b)
  const d2 = side(b, c)
  const d3 = side(c, a)
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))
}

export function OrbitRail(props: OrbitRailProps) {
  // The drawer is the open layout: everything below sees one of the three.
  const layout = (): RailLayout => {
    const mode = railMode()
    return mode === 'drawer' ? 'open' : mode
  }
  const drawer = (): 'open' | 'shut' | undefined => {
    if (railMode() !== 'drawer') return undefined
    return props.drawerOpen?.() ? 'open' : 'shut'
  }
  const label = (page: string) => props.items.find((item) => item.name === page)?.label ?? page

  let railEl!: HTMLDivElement
  let scrollEl!: HTMLDivElement
  let footEl!: HTMLUListElement

  // --- Warmth: once the pointer has been on the rail a moment, pills and flyouts open at once ---
  const [warm, setWarm] = createSignal(false)
  let warmTimer: ReturnType<typeof setTimeout> | undefined
  const warmIn = (value: boolean, ms: number) => {
    clearTimeout(warmTimer)
    warmTimer = setTimeout(() => setWarm(value), ms)
  }

  // --- Groups: unfolded in place on the open rail (kept), a flyout otherwise (one at a time) ---
  // A group the user has folded or unfolded keeps that choice (GROUPS_OPEN_KEY). One with no
  // choice stored starts folded, unless it holds the page on screen while the rail is open: that
  // one unfolds, so the page's own row shows. Only the user's choices are stored.
  const [groupsOpen, setGroupsOpen] = createSignal(readGroupsOpen())
  const [autoOpen, setAutoOpen] = createSignal<ReadonlySet<string>>(new Set())
  const unfolded = (group: RailGroup) => groupsOpen()[group.label] ?? autoOpen().has(group.label)
  const setUnfolded = (group: RailGroup, open: boolean) => {
    const next = { ...groupsOpen(), [group.label]: open }
    setGroupsOpen(next)
    writeGroupsOpen(next)
  }
  createEffect(
    on([layout, () => props.activePage()], ([now, page]) => {
      const group = groupOf(page)
      if (now !== 'open' || !group || group.label in groupsOpen()) return
      if (!autoOpen().has(group.label)) setAutoOpen(new Set([...autoOpen(), group.label]))
    })
  )

  const [openId, setOpenId] = createSignal<RailGroupId | null>(null)
  let openHow: OpenHow | null = null
  let openScrollTop = 0
  const [orbits, setOrbits] = createSignal<Partial<Record<RailGroupId, OrbitLayout>>>({})
  const parts = new Map<string, HTMLElement>()
  const part = (group: RailGroup, name: 'item' | 'token' | 'list') =>
    parts.get(`${group.id}:${name}`)

  let dwell: ReturnType<typeof setTimeout> | undefined
  let grace: ReturnType<typeof setTimeout> | undefined
  let exit: Point | null = null
  const stopTimers = () => {
    clearTimeout(dwell)
    clearTimeout(grace)
    dwell = undefined
    grace = undefined
  }

  const measure = (group: RailGroup): OrbitLayout => {
    const touch = layout() === 'captioned'
    const disc = part(group, 'token')?.querySelector(`.${styles.disc}`)?.getBoundingClientRect()
    const rail = railEl.getBoundingClientRect()
    return layoutOrbit({
      tokenX: disc ? disc.left + disc.width / 2 : rail.width / 2,
      tokenY: disc ? disc.top + disc.height / 2 : window.innerHeight / 2,
      railRight: rail.right,
      viewportHeight: window.innerHeight,
      count: group.pages.length,
      rowHeight: touch ? 44 : 40,
      touch,
    })
  }
  const remeasure = () => {
    const id = openId()
    const group = RAIL_GROUPS.find((g) => g.id === id)
    if (group) {
      openScrollTop = scrollEl.scrollTop
      setOrbits({ ...orbits(), [group.id]: measure(group) })
    }
  }

  // Focus inside a flyout that closes would drop to the page's body: it goes to the group's token,
  // whatever closed it (the pointer leaving, another group opening, a press elsewhere, or scroll).
  const holdsFocus = (id: RailGroupId) =>
    parts.get(`${id}:list`)?.contains(document.activeElement) === true
  const openFlyout = (group: RailGroup, how: OpenHow) => {
    stopTimers()
    exit = null
    const before = openId()
    const refocus = before !== null && before !== group.id && holdsFocus(before)
    setOrbits({ ...orbits(), [group.id]: measure(group) })
    openHow = how
    openScrollTop = scrollEl.scrollTop
    setOpenId(group.id)
    if (refocus) parts.get(`${before}:token`)?.focus({ preventScroll: true })
  }
  const closeFlyout = (returnFocus = false) => {
    stopTimers()
    exit = null
    const id = openId()
    if (id === null) return
    const refocus = returnFocus || holdsFocus(id)
    openHow = null
    setOpenId(null)
    if (refocus) parts.get(`${id}:token`)?.focus({ preventScroll: true })
  }

  const expanded = (group: RailGroup) =>
    layout() === 'open' ? unfolded(group) : openId() === group.id
  const firstLink = (group: RailGroup) => part(group, 'list')?.querySelector('a')
  const visibleBottom = (foot: HTMLElement) =>
    Math.min(foot.getBoundingClientRect().top, scrollEl.getBoundingClientRect().bottom)
  const revealFirstPage = (group: RailGroup) => {
    const foot = scrollEl.querySelector<HTMLElement>(`.${styles.foot}`)
    const first = firstLink(group)
    const header = part(group, 'token')
    if (!foot || !first || !header) return
    const footTop = visibleBottom(foot)
    const firstBox = first.getBoundingClientRect()
    // Only scroll when none of the newly unfolded pages sit above the visible scroll edge.
    if (firstBox.height === 0 || firstBox.top < footTop - 1) return
    const scrollBox = scrollEl.getBoundingClientRect()
    const headerBox = header.getBoundingClientRect()
    const needed = Math.ceil(firstBox.bottom - footTop)
    const maxShift = Math.max(0, Math.floor(headerBox.top - scrollBox.top))
    const shift = Math.min(needed, maxShift)
    if (shift > 0) {
      scrollEl.scrollTop += shift
      updateMore()
      placeMoon(true)
    }
  }
  const keepHeaderInView = (group: RailGroup) => {
    const foot = scrollEl.querySelector<HTMLElement>(`.${styles.foot}`)
    const header = part(group, 'token')
    if (!foot || !header) return
    const headerBox = header.getBoundingClientRect()
    if (headerBox.height === 0) return
    const scrollBox = scrollEl.getBoundingClientRect()
    const footTop = visibleBottom(foot)
    if (headerBox.top < scrollBox.top) {
      scrollEl.scrollTop = Math.max(
        0,
        scrollEl.scrollTop - Math.ceil(scrollBox.top - headerBox.top)
      )
      updateMore()
      placeMoon(true)
    } else if (headerBox.bottom > footTop) {
      scrollEl.scrollTop += Math.ceil(headerBox.bottom - footTop)
      updateMore()
      placeMoon(true)
    }
  }
  const expand = (group: RailGroup, how: OpenHow) => {
    if (layout() === 'open') {
      setUnfolded(group, true)
      revealFirstPage(group)
    } else openFlyout(group, how)
  }
  const collapse = (group: RailGroup, returnFocus: boolean) => {
    if (layout() === 'open') {
      setUnfolded(group, false)
      keepHeaderInView(group)
      if (returnFocus) part(group, 'token')?.focus()
    } else closeFlyout(returnFocus)
  }

  const fallbackOrbit = (group: RailGroup) =>
    layoutOrbit({
      tokenX: 38,
      tokenY: 360,
      railRight: 76,
      viewportHeight: 720,
      count: group.pages.length,
      rowHeight: 40,
      touch: false,
    })

  const control: GroupControl = {
    layout,
    activePage: () => props.activePage(),
    label,
    expanded,
    orbit: (group) => orbits()[group.id] ?? fallbackOrbit(group),
    register: (group, name, el) => {
      parts.set(`${group.id}:${name}`, el)
      if (name === 'list' && el.tagName === 'UL') watchSize(el)
    },
    tokenClick: (group, e) => {
      // A click from the keyboard (Enter or Space) has no pointer detail. On a flyout it also
      // moves focus in; in the open layout the header is a disclosure and keeps focus, so its
      // new state is announced, and the arrow keys move in.
      const fromKey = e.detail === 0
      clearTimeout(dwell)
      if (expanded(group)) {
        // A flyout the pointer opened stays open when its token is clicked.
        if (openHow === 'hover' && !fromKey) openHow = 'click'
        else collapse(group, false)
        return
      }
      expand(group, fromKey ? 'key' : 'click')
      if (fromKey && layout() !== 'open') firstLink(group)?.focus()
    },
    tokenKey: (group, e) => {
      if (e.key === 'ArrowRight') {
        e.preventDefault()
        if (!expanded(group)) expand(group, 'key')
        firstLink(group)?.focus()
      } else if (
        (e.key === 'ArrowLeft' || (e.key === 'Escape' && drawer() === undefined)) &&
        expanded(group)
      ) {
        e.preventDefault()
        collapse(group, true)
      }
    },
    listKey: (group, e) => {
      const links = [...(part(group, 'list')?.querySelectorAll('a') ?? [])]
      const at = links.indexOf(document.activeElement as HTMLAnchorElement)
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
      if (step !== undefined && links.length > 0) {
        e.preventDefault()
        links[(at + step + links.length) % links.length].focus()
      } else if (e.key === 'Home' || e.key === 'End') {
        e.preventDefault()
        links[e.key === 'Home' ? 0 : links.length - 1]?.focus()
      } else if (e.key === 'ArrowLeft' || (e.key === 'Escape' && drawer() === undefined)) {
        e.preventDefault()
        e.stopPropagation()
        collapse(group, true)
      }
    },
    enter: (group, e) => {
      if (layout() !== 'rail' || e.pointerType !== 'mouse') return
      clearTimeout(grace)
      grace = undefined
      if (openId() === group.id) return
      clearTimeout(dwell)
      const wait = warm() || openId() !== null ? WARM_DWELL_MS : DWELL_MS
      dwell = setTimeout(() => {
        openFlyout(group, 'hover')
      }, wait)
    },
    leave: (group, e) => {
      if (e.pointerType !== 'mouse') return
      clearTimeout(dwell)
      if (openId() !== group.id || openHow !== 'hover') return
      exit = { x: e.clientX, y: e.clientY }
      armGrace()
    },
    focusOut: (group, e) => {
      if (openId() !== group.id) return
      const next = e.relatedTarget as Node | null
      if (next === null || !part(group, 'item')?.contains(next)) closeFlyout()
    },
    navigate: (page, e) => {
      e.preventDefault()
      props.onNavigate(page)
      // From the keyboard, focus goes back to the group's token rather than to the page.
      if (layout() !== 'open') closeFlyout(e.detail === 0)
    },
  }

  const armGrace = () => {
    clearTimeout(grace)
    grace = setTimeout(() => {
      closeFlyout()
    }, GRACE_MS)
  }

  // The safe triangle: on its way from the token to the flyout, the pointer may cross the rows
  // below or above without closing it.
  const onPointerMove = (e: PointerEvent) => {
    const id = openId()
    if (id === null || openHow !== 'hover' || exit === null || grace === undefined) return
    const group = RAIL_GROUPS.find((g) => g.id === id)
    const fly = group && part(group, 'list')?.getBoundingClientRect()
    if (!fly) return
    const p = { x: e.clientX, y: e.clientY }
    if (inTriangle(p, exit, { x: fly.left, y: fly.top }, { x: fly.left, y: fly.bottom })) armGrace()
  }

  // A tap or click anywhere else closes a flyout that a tap, click or key opened.
  const onPointerDown = (e: PointerEvent) => {
    const id = openId()
    if (id === null || openHow === 'hover') return
    const item = parts.get(`${id}:item`)
    if (item && !item.contains(e.target as Node)) closeFlyout()
  }

  // --- The moon ---
  const [moon, setMoon] = createSignal<{ x: number; y: number; still: boolean } | null>(null)
  let placedIn: RailLayout | null = null
  /** Where the page on screen is marked in the list, and whether that is a token's own ring. */
  const currentMark = (): { anchor: Element | null; onRing: boolean } => {
    const page = props.activePage()
    const group = groupOf(page)
    const find = (what: string) => scrollEl.querySelector(what)
    if (!group) return { anchor: find(`[data-disc="${page}"]`), onRing: true }
    if (layout() === 'open' && unfolded(group))
      return { anchor: find(`[data-node="${page}"]`), onRing: false }
    // Folded in the open layout, which draws no satellites: on the group's own ring.
    if (layout() === 'open')
      return { anchor: find(`[data-group-disc="${group.id}"]`), onRing: true }
    return { anchor: find(`[data-sat="${page}"]`), onRing: false }
  }
  const placeMoon = (still: boolean) => {
    const { anchor, onRing } = currentMark()
    if (!anchor) {
      setMoon(null)
      return
    }
    const box = scrollEl.getBoundingClientRect()
    const at = anchor.getBoundingClientRect()
    let x = at.left + at.width / 2 - box.left + scrollEl.scrollLeft
    let y = at.top + at.height / 2 - box.top + scrollEl.scrollTop
    if (onRing) {
      // On the ring's line, at the token's upper right.
      const r = at.width / 2 - 0.75
      x += r * Math.SQRT1_2
      y -= r * Math.SQRT1_2
    }
    setMoon({ x, y, still: still || placedIn !== layout() || moon() === null })
    placedIn = layout()
  }
  /**
   * Scrolls the list until the page on screen has its whole row above the foot: in a window shorter
   * than the list, the foot lay across the current page's name.
   */
  const showCurrent = () => {
    const row = currentMark().anchor?.closest('a, button')
    if (!row) return
    const scrollBox = scrollEl.getBoundingClientRect()
    const { top, bottom } = row.getBoundingClientRect()
    if (footEl.contains(row)) {
      const under = bottom - scrollBox.bottom
      if (under > 0) scrollEl.scrollTop += under
      return
    }
    const under = bottom + 8 - visibleBottom(footEl)
    const over = scrollBox.top + 8 - top
    if (under > 0) scrollEl.scrollTop += under
    else if (over > 0) scrollEl.scrollTop -= over
  }
  /** Where that row stands in the list, however far the list is scrolled. */
  const rowPlace = () =>
    (currentMark().anchor?.getBoundingClientRect().top ?? 0) + scrollEl.scrollTop
  let unfolding: ReturnType<typeof setTimeout> | undefined
  onCleanup(() => {
    clearTimeout(unfolding)
  })
  createEffect(
    on(
      () => props.activePage(),
      () => {
        placeMoon(false)
        showCurrent()
        // Its group unfolds as it comes on, and the row is lower once that is done. A row that has
        // not moved is left alone: by then the list may have been scrolled by hand.
        clearTimeout(unfolding)
        const place = rowPlace()
        unfolding = setTimeout(() => {
          if (Math.abs(rowPlace() - place) > 1) showCurrent()
        }, 260)
      }
    )
  )
  createEffect(
    on(
      [layout, groupsOpen, autoOpen],
      () => {
        placeMoon(true)
        updateMore()
      },
      { defer: true }
    )
  )
  // A layout change closes whatever flyout was open. To or from the open layout, a group's list
  // is swapped for another (RailGroup.tsx), and focus in the old one would drop to the page: it goes
  // to the group's token, the open layout's header. Where focus was is read before the swap reaches
  // the page: a computation runs before any effect that changes the page, and the swapped list is
  // already gone when the effect below runs.
  let listFocus: RailGroupId | null = null
  createComputed(
    on(
      layout,
      () => {
        const at = document.activeElement
        const group = RAIL_GROUPS.find(
          (g) => part(g, 'item')?.contains(at) && part(g, 'token') !== at
        )
        listFocus = group?.id ?? null
      },
      { defer: true }
    )
  )
  createEffect(
    on(
      layout,
      () => {
        const lost = listFocus
        listFocus = null
        closeFlyout()
        const at = document.activeElement
        if (lost !== null && (at === null || at === document.body)) {
          parts.get(`${lost}:token`)?.focus()
        }
      },
      { defer: true }
    )
  )

  // More of the list waits below the foot: a top hairline marks the scrolling edge.
  const [more, setMore] = createSignal(false)
  const updateMore = () => {
    setMore(scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight > 1)
  }

  const onScroll = () => {
    for (const hot of scrollEl.querySelectorAll<HTMLElement>(':hover, :focus-visible')) {
      if (hot.classList.contains(styles.token)) placePill(hot)
    }
    // Like OverflowMenu and MultiSelectDropdown, a scrolling rail shuts an open flyout instead of
    // stretching its arc after a moving token. A small slip stays open without remeasuring.
    if (openId() !== null && Math.abs(scrollEl.scrollTop - openScrollTop) > SCROLL_CLOSE_PX) {
      closeFlyout()
    }
    updateMore()
    // Settings stays put in the foot while the list moves under it: so does its moon.
    if (!groupOf(props.activePage())) placeMoon(true)
  }

  const resize = () => {
    placeMoon(true)
    remeasure()
    updateMore()
  }
  // The lists grow when a group unfolds in place, which the scrolling box alone does not report.
  // A group's list in place is watched from when it mounts, which is when the open layout does.
  const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : undefined
  const watchSize = (el: HTMLElement) => {
    if (!sizes) return
    sizes.observe(el)
    onCleanup(() => {
      sizes.unobserve(el)
    })
  }

  onMount(() => {
    sizes?.observe(scrollEl)
    for (const list of scrollEl.querySelectorAll('ul')) sizes?.observe(list)
    updateMore()
    window.addEventListener('resize', resize)
    window.addEventListener('pointermove', onPointerMove)
    document.addEventListener('pointerdown', onPointerDown)
    onCleanup(() => {
      sizes?.disconnect()
      window.removeEventListener('resize', resize)
      window.removeEventListener('pointermove', onPointerMove)
      document.removeEventListener('pointerdown', onPointerDown)
      stopTimers()
      clearTimeout(warmTimer)
    })
  })

  const go = (page: RailPage) => (e: MouseEvent) => {
    e.preventDefault()
    props.onNavigate(page)
  }

  // The household's popover goes with a drawer that shuts: nothing stays open in an inert column.
  createEffect(
    on(drawer, (now, before) => {
      if (now === 'open') showCurrent()
      if (before === 'open' && now !== 'open' && props.household.open()) {
        props.household.onDismiss()
      }
    })
  )

  return (
    <div
      ref={railEl}
      class={styles.rail}
      data-orbit-rail=""
      data-layout={layout()}
      data-drawer={drawer()}
      inert={drawer() === 'shut'}
      data-warm={warm() ? '' : undefined}
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') warmIn(true, WARM_MS)
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === 'mouse') warmIn(false, COOL_MS)
      }}
    >
      <div class={styles.head}>
        <LogoMark size={28} />
        <span class={styles.wordmark} aria-hidden="true">
          Token Circles
        </span>
      </div>
      <Show when={railPinOffered()}>
        <RailPin
          pinned={layout() === 'open'}
          onToggle={() => {
            closeFlyout()
            setRailPinned(layout() !== 'open')
          }}
        />
      </Show>
      <nav class={styles.nav} aria-label="Main">
        <div
          ref={scrollEl}
          class={styles.scroll}
          data-more={more() ? '' : undefined}
          onScroll={onScroll}
        >
          <ul class={styles.set}>
            <For each={EVERYDAY_PAGES}>
              {(page) => (
                <li>
                  <RailToken
                    glyph={PAGE_ICONS[page]}
                    label={label(page)}
                    page={page}
                    href={`#${page}`}
                    testId={`nav-link-${page}`}
                    current={props.activePage() === page}
                    onPreload={() => {
                      props.onPreload?.(page)
                    }}
                    onClick={go(page)}
                  />
                </li>
              )}
            </For>
          </ul>
          <ul class={styles.set}>
            <For each={RAIL_GROUPS}>
              {(group) => <RailGroupItem group={group} control={control} />}
            </For>
          </ul>
          <span
            class={styles.moon}
            aria-hidden="true"
            hidden={moon() === null}
            data-still={moon()?.still ? '' : undefined}
            style={{ '--moon-x': `${moon()?.x ?? 0}px`, '--moon-y': `${moon()?.y ?? 0}px` }}
          />
          <ul ref={footEl} class={`${styles.set} ${styles.foot}`}>
            <For each={FOOT_PAGES}>
              {(page) => (
                <li>
                  <RailToken
                    glyph={PAGE_ICONS[page]}
                    label={label(page)}
                    page={page}
                    href={`#${page}`}
                    testId={`nav-link-${page}`}
                    current={props.activePage() === page}
                    onPreload={() => {
                      props.onPreload?.(page)
                    }}
                    onClick={go(page)}
                  />
                </li>
              )}
            </For>
            <li>
              <RailToken
                glyph={CONTROL_ICONS.tours}
                label="Tours"
                testId="whats-new-btn"
                onClick={() => {
                  props.onTours()
                }}
              />
            </li>
          </ul>
        </div>
      </nav>
      <RailHousehold {...props.household} />
    </div>
  )
}
