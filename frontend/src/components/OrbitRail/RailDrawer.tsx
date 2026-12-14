/**
 * The Orbit rail on a phone (brand redesign, behind core/redesignGate.ts): at 768 px and under the
 * rail's column is a drawer, the open layout at 304 px, off screen until the shell's
 * `Toggle sidebar` button opens it. Whatever holds the column slides: the rail, the placeholder
 * while its chunk loads (RailHeld), or the failed column. Each says so as `data-drawer` ('open' or
 * 'shut', drawerState) and is inert while shut. The open state is App's `sidebarCollapsed`, the one
 * the old drawer used and the toasts read.
 *
 * RailDrawer draws the scrim under the open drawer and asks of the page what an open drawer needs:
 * everything else in the shell inert, the page held still, focus moved into the drawer and back to
 * the toggle when it shuts. Escape, the scrim, the toggle and a link close it; so does a quick entry
 * opening, which would otherwise open inert behind it.
 *
 * RailStrip is the band at the top of a phone's page that the toggle sits in, so the page scrolls
 * under the band and never under the toggle.
 *
 * In the app's entry, as RailFailed is: the drawer works while the rail's chunk loads and after it
 * failed. A production build with the gate closed has none of it, since App draws it only where the
 * gate can open (REDESIGN_CAN_OPEN), and only railState, the store and the scroll lock come in with
 * it, nothing of the rail's chunk.
 */
import { createEffect, createSignal, on, onCleanup, onMount, Show } from 'solid-js'
import { getIsQuickAddOpen, getSidebarCollapsed, setSidebarCollapsed } from '../../core/appStore'
import { closeOrbitAdd } from '../../core/orbitAdd'
import { lockDocumentScroll } from '../../core/scrollLock'
import layoutStyles from '../Layout.module.css'
import styles from './RailDrawer.module.css'
import { railMode } from './railState'
import type { JSX } from 'solid-js'

/** 'open' or 'shut' while the rail's column is the phone's drawer; undefined on wider windows. */
export function drawerState(): 'open' | 'shut' | undefined {
  if (railMode() !== 'drawer') return undefined
  return getSidebarCollapsed() ? 'shut' : 'open'
}

/**
 * The rail's column while its chunk loads. Beside the page it is an empty column, hidden from
 * assistive technology. In the drawer it can hold focus, so that the drawer takes focus when it
 * opens before the rail is in, and the rail takes it over when it comes (App's ChunkBoundary).
 */
export function RailHeld() {
  const inDrawer = () => drawerState() !== undefined
  return (
    <div
      class={layoutStyles.railPlaceholder}
      data-test-id="rail-placeholder"
      data-drawer={drawerState()}
      inert={drawerState() === 'shut'}
      role={inDrawer() ? 'navigation' : undefined}
      aria-label={inDrawer() ? 'Main' : undefined}
      aria-busy={inDrawer() ? 'true' : undefined}
      aria-hidden={inDrawer() ? undefined : 'true'}
      tabindex={inDrawer() ? -1 : undefined}
    />
  )
}

/**
 * Whether the page on screen has its own title (its h1) out of sight under the strip, or has none.
 * Undefined while the page is still loading: then it may yet have one.
 */
function titleGoneUnder(strip: HTMLElement): boolean | undefined {
  const main = strip.parentElement?.querySelector(':scope > main')
  if (!main) return undefined
  const shown = (el: Element) => el.getClientRects().length > 0
  const title = [...main.querySelectorAll('h1')].find(shown)
  if (title) return title.getBoundingClientRect().bottom <= strip.getBoundingClientRect().bottom
  const loading = [...main.getElementsByClassName(layoutStyles.pageLoader)].some(shown)
  return loading ? undefined : true
}

/**
 * A phone's top strip: the band the toggle sits in, on the page's ground with a hairline under it.
 * Beside the toggle it names the page, once the page's own title has gone under the band, and all
 * the time on a page without one. The name is the page's h1 said again, so it is hidden from
 * assistive technology; optional trailing content (such as the compact local-first example data
 * strip) stays accessible inside the same 44 px row.
 */
export function RailStrip(props: {
  name: () => string | undefined
  page: () => string
  trailing?: (titleShown: () => boolean) => JSX.Element
  trailingActive?: () => boolean
}) {
  let strip!: HTMLDivElement
  const [named, setNamed] = createSignal(false)
  const titleShown = () => named() && Boolean(props.name())

  onMount(() => {
    let frame = 0
    const measure = () => {
      frame = 0
      if (railMode() !== 'drawer') return
      const gone = titleGoneUnder(strip)
      if (gone !== undefined) setNamed(gone)
    }
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(measure)
    }
    // Only watch scroll, resize and DOM changes on phone widths where the strip is active.
    createEffect(() => {
      if (railMode() !== 'drawer') {
        setNamed(false)
        return
      }
      window.addEventListener('scroll', schedule, { passive: true })
      window.addEventListener('resize', schedule)
      const main = strip.parentElement?.querySelector(':scope > main')
      const changes = new MutationObserver(schedule)
      if (main) changes.observe(main, { childList: true, subtree: true })
      schedule()
      onCleanup(() => {
        window.removeEventListener('scroll', schedule)
        window.removeEventListener('resize', schedule)
        changes.disconnect()
        cancelAnimationFrame(frame)
        frame = 0
      })
    })
    // Another page starts unnamed until it is measured: no flash of its name while its code loads.
    createEffect(
      on(
        props.page,
        () => {
          setNamed(false)
          if (railMode() === 'drawer') schedule()
        },
        { defer: true }
      )
    )
  })

  return (
    <div
      ref={strip}
      class={styles.strip}
      data-rail-strip=""
      aria-hidden={props.trailingActive?.() ? undefined : 'true'}
    >
      <span class={styles.stripName} aria-hidden="true" data-shown={titleShown() ? '' : undefined}>
        {props.name()}
      </span>
      <Show when={props.trailing}>
        {(renderTrailing) => <div class={styles.stripTrailing}>{renderTrailing()(titleShown)}</div>}
      </Show>
    </div>
  )
}

/** Where focus goes in a column that opens: its first control, or the column if it has none. */
function firstStop(column: HTMLElement): HTMLElement | null {
  const control = column.querySelector<HTMLElement>('a[href], button:not([disabled])')
  if (control) return control
  return column.hasAttribute('tabindex') ? column : null
}

export function RailDrawer() {
  let scrim!: HTMLDivElement
  const shell = () => scrim.parentElement
  const column = () => shell()?.querySelector<HTMLElement>(':scope > [data-drawer]') ?? null
  const toggle = () => shell()?.querySelector<HTMLElement>(':scope > [data-rail-toggle]') ?? null
  const close = () => {
    setSidebarCollapsed(true)
  }

  onMount(() => {
    // The toggle says whether the drawer is open, while there is one.
    createEffect(() => {
      const button = toggle()
      const state = drawerState()
      if (!button) return
      if (state) button.setAttribute('aria-expanded', String(state === 'open'))
      else button.removeAttribute('aria-expanded')
    })

    // Open: shut any open add fan, make the rest of the shell inert, hold the page still, and move
    // focus into the drawer.
    createEffect(
      on(drawerState, (state) => {
        if (state !== 'open') return
        closeOrbitAdd()
        const keep = new Set<Element | null>([scrim, column(), toggle()])
        const made: Element[] = []
        for (const el of shell()?.children ?? []) {
          if (keep.has(el) || el.hasAttribute('inert')) continue
          el.setAttribute('inert', '')
          made.push(el)
        }
        // Toasts sit outside the shell under the scrim: keep Tab from reaching them while open.
        const toasts = document.querySelector<HTMLElement>('[data-toast-container]')
        if (toasts && !toasts.hasAttribute('inert')) {
          toasts.setAttribute('inert', '')
          made.push(toasts)
        }
        const release = lockDocumentScroll()
        const at = column()
        if (at) firstStop(at)?.focus({ preventScroll: true })
        onCleanup(() => {
          for (const el of made) el.removeAttribute('inert')
          release()
          // Shut: focus left in the drawer, or dropped with it, goes back to the toggle.
          const focused = document.activeElement
          const lost = focused === null || focused === document.body
          if (lost || column()?.contains(focused) === true) {
            toggle()?.focus({ preventScroll: true })
          }
        })
      })
    )

    // A window widened past a phone's leaves no drawer open behind it.
    createEffect(
      on(
        () => railMode() === 'drawer',
        (phone) => {
          if (!phone && !getSidebarCollapsed()) close()
        },
        { defer: true }
      )
    )

    // The quick entry opens over everything; inert behind the drawer it could not be used.
    createEffect(
      on(getIsQuickAddOpen, (quick) => {
        if (quick && drawerState() === 'open') close()
      })
    )

    // Escape closes the drawer from inside it, or from nowhere in particular. A press something
    // inside the drawer has already handled (such as the household popover closing) is left alone.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || drawerState() !== 'open') return
      const at = e.target as Node | null
      const inside =
        at === document.body ||
        at === document.documentElement ||
        column()?.contains(at) === true ||
        toggle()?.contains(at) === true
      if (!inside) return
      e.preventDefault()
      close()
    }
    document.addEventListener('keydown', onKey)
    onCleanup(() => {
      document.removeEventListener('keydown', onKey)
      toggle()?.removeAttribute('aria-expanded')
    })
  })

  // Drawn at every width, so the shell is found from it; only a phone's shell shows it.
  return (
    <div
      ref={scrim}
      class={styles.scrim}
      data-open={drawerState() === 'open' ? '' : undefined}
      aria-hidden="true"
      onClick={close}
    />
  )
}
