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
 * In the app's entry, as RailFailed is: the drawer works while the rail's chunk loads and after it
 * failed. A production build with the gate closed has none of it, since App draws it only where the
 * gate can open (REDESIGN_CAN_OPEN), and only railState, the store and the scroll lock come in with
 * it, nothing of the rail's chunk.
 */
import { createEffect, on, onCleanup, onMount } from 'solid-js'
import { getIsQuickAddOpen, getSidebarCollapsed, setSidebarCollapsed } from '../../core/appStore'
import { lockDocumentScroll } from '../../core/scrollLock'
import layoutStyles from '../Layout.module.css'
import styles from './RailDrawer.module.css'
import { railMode } from './railState'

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
  const toggle = () =>
    shell()?.querySelector<HTMLElement>(':scope > button[aria-label="Toggle sidebar"]') ?? null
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

    // Open: the rest of the shell inert, the page still, focus in the drawer.
    createEffect(
      on(drawerState, (state) => {
        if (state !== 'open') return
        const keep = new Set<Element | null>([scrim, column(), toggle()])
        const made: Element[] = []
        for (const el of shell()?.children ?? []) {
          if (keep.has(el) || el.hasAttribute('inert')) continue
          el.setAttribute('inert', '')
          made.push(el)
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
    // in the drawer has used, a group folding or the household popover closing, is left alone.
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
