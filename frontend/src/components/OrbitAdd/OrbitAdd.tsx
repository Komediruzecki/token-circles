/**
 * The add button at the bottom right and its fan (brand redesign), in
 * place of the floating quick-add button. A chunk of its own: see lazyOrbitAdd.ts.
 *
 * On a page with adds of its own (core/pageAdds.ts) the button is "Add". A press opens the fan:
 * the page dims, the button becomes the close, and chips sit on a quarter orbit from straight above
 * the button round to its left, the page's adds first and "Add transaction" always last. Escape, a
 * press on the dimmed page, the close or Tab shut it, and focus goes back to the button. Escape
 * does so wherever focus is. A press on anything above the dimming (a toast's action) does what it
 * does and shuts the fan too. Picking a chip shuts the fan, then runs the add, so a dialog it opens
 * returns focus to the button. The fan and the quick entries are never open together: App shuts
 * the fan when one opens (closeOrbitAdd).
 *
 * Everywhere else the button is "Add transaction" and opens the quick entry straight away.
 *
 * The N key is a press on the button and T picks "Add transaction" (core/singleKeys.ts): App hears
 * them while the fan is shut, and the open fan hears them first, wherever focus is. With the single-key shortcuts on,
 * "Add transaction" shows its key, on mouse layouts.
 *
 * Geometry and the numbers it is drawn from: orbitAddGeometry.ts. Keys: orbitAddKeys.ts.
 */
import { createEffect, createMemo, createSignal, For, on, onCleanup, Show } from 'solid-js'
import { isEditableTarget } from '../../core/domFocus'
import {
  ORBIT_ADD_BUTTON_ID,
  provideOrbitAddClose,
  provideOrbitAddPress,
  setOrbitAddOpen,
} from '../../core/orbitAdd'
import { ADD_TRANSACTION } from '../../core/pageAdds'
import { pageAdds } from '../../core/pageAddsRegistry'
import { pagePalette } from '../../core/palette'
import { lockDocumentScroll } from '../../core/scrollLock'
import { singleKey } from '../../core/singleKeys'
import { singleKeyShortcuts } from '../../core/singleKeySwitch'
import { provideRestep } from '../../core/spotlightStore'
import { CONTROL_ICONS, PAGE_ICONS, RailIcon } from '../OrbitRail/icons'
import styles from './OrbitAdd.module.css'
import {
  chipAngles,
  chipTrig,
  columnChips,
  columnDistances,
  fanBox,
  fanChips,
  fanLayout,
  fanRadius,
  ORBIT_ADD,
  softFocusAxes,
  softFocusStops,
} from './orbitAddGeometry'
import { fanKey } from './orbitAddKeys'
import { addButtonStep } from './orbitAddTour'
import type { Accessor } from 'solid-js'
import type { PageAdd, PageAddIcon } from '../../core/pageAdds'
import type { PageName } from '../../types/models'
import type { Glyph } from '../OrbitRail/icons'
import type { FanLayout } from './orbitAddGeometry'
import type { FanInput } from './orbitAddGeometry'

/** The soft focus's mask: its strength at the places orbitAddGeometry.ts sets. */
const SOFT_FOCUS_STOPS = softFocusStops()
  .map(({ at, strength }) => `rgba(0, 0, 0, ${strength.toFixed(4)}) ${(at * 100).toFixed(2)}%`)
  .join(', ')

export interface OrbitAddProps {
  /** The page on screen: its adds are the fan's. */
  page: Accessor<PageName>
  /** Open the quick entry (the Guided Orbit): "Add transaction". */
  onAddTransaction: () => void
}

/** The id of the fan's menu, which the button controls. */
export const ORBIT_ADD_MENU_ID = 'orbit-add-menu'

/** Touch sizes: a coarse pointer, or a screen as narrow as a phone's. */
const TOUCH_QUERY = '(pointer: coarse), (max-width: 768px)'

/** How long the fan takes to fade out once shut: --motion-fast. */
const CLOSE_MS = 120

const GLYPHS: Record<PageAddIcon, Glyph> = {
  transactions: PAGE_ICONS.transactions,
  accounts: PAGE_ICONS.accounts,
  bills: PAGE_ICONS.bills,
  subscription: CONTROL_ICONS.refresh,
  categories: PAGE_ICONS.categories,
  goals: PAGE_ICONS.goals,
  loans: PAGE_ICONS.loans,
  housing: PAGE_ICONS.housing,
  portfolio: PAGE_ICONS.portfolio,
  retirement: PAGE_ICONS.retirement,
  tags: PAGE_ICONS.tags,
  budgets: PAGE_ICONS.budgets,
  people: PAGE_ICONS.people,
}

type FanState = 'closed' | 'open' | 'closing'

/**
 * Where focus goes as the fan shuts: to the button; to the button only if it was on the fan or the
 * button; or where the press that shut it puts it, and to the button only if that leaves it nowhere.
 */
type CloseFocus = 'button' | 'if-inside' | 'leave'

function useTouch(): Accessor<boolean> {
  if (typeof window.matchMedia !== 'function') return () => false
  const query = window.matchMedia(TOUCH_QUERY)
  const [touch, setTouch] = createSignal(query.matches)
  const update = () => setTouch(query.matches)
  query.addEventListener('change', update)
  onCleanup(() => {
    query.removeEventListener('change', update)
  })
  return touch
}

/** The plus that turns into the close. */
function PlusGlyph() {
  return (
    <svg
      class={styles.plus}
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      stroke-width="2.2"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path stroke-linecap="round" d="M12 5v14M5 12h14" />
    </svg>
  )
}

export function OrbitAdd(props: OrbitAddProps) {
  const touch = useTouch()
  const input = (): FanInput => (touch() ? 'touch' : 'mouse')
  const radius = createMemo(() => fanRadius(input()))

  /** The fan's chips: the page's adds, then Add transaction. None on a page without adds. */
  const chips = createMemo<readonly PageAdd[]>(() => {
    const own = pageAdds(props.page())
    if (own.length === 0) return []
    return [...own, { ...ADD_TRANSACTION, run: props.onAddTransaction }]
  })
  const hasFan = () => chips().length > 0
  const trig = createMemo(() => (hasFan() ? chipAngles(chips().length).map(chipTrig) : []))

  const [state, setState] = createSignal<FanState>('closed')
  const isOpen = () => state() === 'open'
  /** The orbit, or the column when a label would not fit left of the button (fanLayout). */
  const [layout, setLayout] = createSignal<FanLayout>('orbit')
  const [buttonSize, setButtonSize] = createSignal<number>(ORBIT_ADD.phone.buttonSize)
  /** Each chip's place as --sin and --cos against the radius: on the orbit, or straight above. */
  const slotTrig = createMemo(() => {
    if (layout() === 'orbit') return trig()
    return columnDistances(chips().length, input(), buttonSize()).map((d) => ({
      sin: 0,
      cos: Math.round((d / radius()) * 10000) / 10000,
    }))
  })
  /** The soft focus's half-axes, from the fan's box as drawn. */
  const [focusReach, setFocusReach] = createSignal<{ x: number; y: number } | null>(null)

  let button!: HTMLButtonElement
  let fan: HTMLDivElement | undefined
  let menu: HTMLUListElement | undefined
  let closeTimer: number | undefined
  /** The chips as drawn, top first. */
  const chipEls = () => (menu ? Array.from(menu.querySelectorAll<HTMLButtonElement>('button')) : [])

  createEffect(() => {
    setOrbitAddOpen(isOpen())
  })
  // Hold the page still while the fan is open, on desktop and phone alike (counted scroll lock).
  createEffect(() => {
    if (!isOpen()) return
    const release = lockDocumentScroll()
    onCleanup(release)
  })
  onCleanup(() => {
    window.clearTimeout(closeTimer)
    setOrbitAddOpen(false)
  })

  /**
   * Size the soft focus to the fan's box: the pills as laid out (a transform or a clip does not
   * change that), the discs and the button with its halo (orbitAddGeometry.ts, softFocusAxes).
   */
  const measure = () => {
    // A pill's full width, before its label's ellipsis: what it would need on screen.
    const widths = chipEls().map((chip) => {
      const pill = chip.querySelector<HTMLElement>('[data-pill]')
      const label = pill?.querySelector<HTMLElement>('[data-label]')
      if (!pill) return 0
      return pill.offsetWidth + (label ? label.scrollWidth - label.clientWidth : 0)
    })
    if (widths.length < 2) return
    const size = button.offsetWidth || ORBIT_ADD.phone.buttonSize
    const rect = button.getBoundingClientRect()
    const next = fanLayout(widths, input(), rect.left + rect.width / 2, radius())
    setButtonSize(size)
    setLayout(next)
    const shapes =
      next === 'orbit' ? fanChips(widths, input(), radius()) : columnChips(widths, input(), size)
    setFocusReach(softFocusAxes(fanBox(shapes, size)))
  }

  const open = () => {
    window.clearTimeout(closeTimer)
    setState('open')
    measure()
    chipEls()[0]?.focus()
  }

  /** Shut the fan, with focus where `focus` says (CloseFocus). */
  const close = (focus: CloseFocus = 'button') => {
    if (state() !== 'open') return
    const focusInside =
      fan?.contains(document.activeElement) === true || document.activeElement === button
    setState('closing')
    closeTimer = window.setTimeout(() => {
      setState('closed')
      if (focus !== 'leave') return
      const at = document.activeElement
      if (!at || at === document.body || fan?.contains(at)) button.focus()
    }, CLOSE_MS)
    if (focus === 'button' || (focus === 'if-inside' && focusInside)) button.focus()
  }

  const pick = (chip: PageAdd) => {
    close()
    chip.run()
  }

  const press = () => {
    if (!hasFan()) {
      props.onAddTransaction()
      return
    }
    if (isOpen()) close()
    else open()
  }
  onCleanup(provideOrbitAddPress(press))
  onCleanup(
    provideOrbitAddClose(() => {
      close('leave')
    })
  )
  // The tours' steps on a header add point at this button while it is drawn (orbitAddTour.ts).
  onCleanup(provideRestep(addButtonStep))

  // Another page's fan is another set of chips: a fan open as the page changes shuts.
  createEffect(
    on(
      () => props.page(),
      () => {
        close('if-inside')
      },
      { defer: true }
    )
  )

  // A page that takes its adds back while the fan is open, without a page change, leaves no fan to
  // show: it is shut then, not left open for when the adds come back. Focus that went with the fan
  // goes to the button.
  createEffect(
    on(
      hasFan,
      (has) => {
        if (has || state() === 'closed') return
        window.clearTimeout(closeTimer)
        setState('closed')
        const lost = !document.activeElement || document.activeElement === document.body
        if (lost) button.focus()
      },
      { defer: true }
    )
  )

  // While the fan is open, Escape, N and T are its own wherever focus is: heard on the document
  // before anything else (App's N and T among them), so the quick entry never opens over the fan.
  // A press outside the fan and the button lands on something above the dimming, a toast's action:
  // it does what it does, and then the fan shuts. On the click, not as the finger comes down: the
  // toasts go back to the foot of the screen as the fan shuts (Toast.module.css), and the press
  // would end where the toast no longer is.
  createEffect(() => {
    if (!isOpen()) return
    const onAnyKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        close()
        return
      }
      // N is a press on the button, which shuts the fan; T picks Add transaction, the last chip.
      const shortcut = singleKey(e, singleKeyShortcuts())
      if (shortcut !== 'add' && shortcut !== 'transaction') return
      if (isEditableTarget(document.activeElement)) return
      e.preventDefault()
      e.stopPropagation()
      if (shortcut === 'add') close()
      else pick(chips()[chips().length - 1])
    }
    const onAnyPress = (e: MouseEvent) => {
      const target = e.target as Node | null
      if (!target || fan?.contains(target) || button.contains(target)) return
      close('leave')
    }
    document.addEventListener('keydown', onAnyKey, true)
    document.addEventListener('click', onAnyPress)
    onCleanup(() => {
      document.removeEventListener('keydown', onAnyKey, true)
      document.removeEventListener('click', onAnyPress)
    })
  })

  // A listener on the element itself, not Solid's delegated one on the document: the keys the fan
  // takes stop here, before the document's own listeners (the period's arrows) hear them.
  const onKeyDown = (e: KeyboardEvent) => {
    if (!isOpen() || e.ctrlKey || e.metaKey || e.altKey) return
    const chipList = chipEls()
    // -1 with focus on the button itself: an arrow goes to the top chip first.
    const at = chipList.indexOf(document.activeElement as HTMLButtonElement)
    const action = fanKey(e.key, at, chips().length)
    if (!action) return
    // On the button itself Enter and Space are its own press, the close.
    if (at < 0 && action.kind === 'pick') return
    e.preventDefault()
    e.stopPropagation()
    if (action.kind === 'move') chipList[action.to]?.focus()
    else if (action.kind === 'pick') pick(chips()[at])
    else close()
  }

  const discSize = () => ORBIT_ADD.chip[input()].disc
  /** Add transaction has a key of its own, T, while the single-key shortcuts are on. */
  const hasKey = (chip: PageAdd) => chip.testId === ADD_TRANSACTION.testId && singleKeyShortcuts()

  return (
    <div class={styles.root} data-palette={pagePalette()} on:keydown={onKeyDown}>
      <button
        ref={button}
        id={ORBIT_ADD_BUTTON_ID}
        type="button"
        class={styles.button}
        classList={{ [styles.open]: isOpen() }}
        data-open={isOpen() ? '' : undefined}
        data-raised={state() === 'closed' ? undefined : ''}
        data-test-id="orbit-add-btn"
        data-tour="orbit-add"
        aria-label={hasFan() ? 'Add' : ADD_TRANSACTION.label}
        aria-haspopup={hasFan() ? 'menu' : undefined}
        aria-expanded={hasFan() ? isOpen() : undefined}
        aria-controls={hasFan() ? ORBIT_ADD_MENU_ID : undefined}
        aria-keyshortcuts={singleKeyShortcuts() ? 'N' : undefined}
        title={hasFan() ? (isOpen() ? 'Close' : 'Add') : ADD_TRANSACTION.label}
        onClick={press}
      >
        <Show when={ORBIT_ADD.satellites.show}>
          <For each={trig()}>
            {(t) => (
              <span
                class={styles.sat}
                data-sat=""
                style={{ '--sin': String(t.sin), '--cos': String(t.cos) }}
              />
            )}
          </For>
        </Show>
        <PlusGlyph />
      </button>

      <Show when={hasFan()}>
        <div
          ref={fan}
          class={styles.fan}
          data-state={state()}
          data-input={input()}
          data-layout={layout()}
          data-test-id="orbit-add-fan"
          style={{
            '--r': `${radius()}px`,
            '--d': `${ORBIT_ADD.chip[input()].disc}px`,
            '--p': `${ORBIT_ADD.chip[input()].pill}px`,
            '--s0': String(ORBIT_ADD.satellites.size / ORBIT_ADD.chip[input()].disc),
            '--overshoot': `${ORBIT_ADD.lineOvershoot}deg`,
            '--fx': `${focusReach()?.x ?? 560}px`,
            '--fy': `${focusReach()?.y ?? 340}px`,
            '--oa-focus-stops': SOFT_FOCUS_STOPS,
          }}
        >
          <div
            class={styles.scrim}
            data-test-id="orbit-add-scrim"
            aria-hidden="true"
            onClick={() => {
              close()
            }}
          />
          <Show when={ORBIT_ADD.backdrop === 'soft-focus'}>
            <div class={styles.softFocus} data-test-id="orbit-add-soft-focus" aria-hidden="true" />
          </Show>
          <div class={styles.line} aria-hidden="true" />
          <ul
            ref={menu}
            class={styles.menu}
            id={ORBIT_ADD_MENU_ID}
            role={isOpen() ? 'menu' : undefined}
            aria-label="Add"
            aria-hidden={isOpen() ? undefined : 'true'}
            data-test-id="orbit-add-menu"
          >
            <For each={chips()}>
              {(chip, i) => (
                <li
                  role="none"
                  class={styles.slot}
                  data-lit={i() === 0 ? '' : undefined}
                  style={{
                    '--sin': String(slotTrig()[i()]?.sin ?? 0),
                    '--cos': String(slotTrig()[i()]?.cos ?? 1),
                  }}
                >
                  <button
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    class={styles.chip}
                    data-test-id={chip.testId}
                    aria-keyshortcuts={hasKey(chip) ? ADD_TRANSACTION.key : undefined}
                    onClick={() => {
                      pick(chip)
                    }}
                  >
                    <span class={styles.pill} data-pill="">
                      <span class={styles.label} data-label="">
                        {chip.label}
                      </span>
                      <Show when={hasKey(chip) && input() === 'mouse'}>
                        <kbd class={styles.key} aria-hidden="true">
                          {ADD_TRANSACTION.key}
                        </kbd>
                      </Show>
                    </span>
                    <span class={styles.disc}>
                      <RailIcon glyph={GLYPHS[chip.icon]} size={discSize() / 2} />
                    </span>
                  </button>
                </li>
              )}
            </For>
          </ul>
        </div>
      </Show>
    </div>
  )
}

export default OrbitAdd
