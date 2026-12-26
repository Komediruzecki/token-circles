/**
 * The add button at the bottom right and the menu it opens into. A chunk of its own: see
 * lazyOrbitAdd.ts.
 *
 * On a page with adds of its own (core/pageAdds.ts) the button is "Add". A press opens the menu, "the
 * fan" in the code: the page dims, the button's disc grows into a round menu, the button becomes the
 * close, and the choices stand round it, the page's adds first from the top and "Add transaction"
 * always last, on the left. The press can also be held: it opens the menu as it comes down, slides to a
 * choice and picks it by letting go there.
 * Escape, a press on the dimmed page, the close or Tab shut it, and focus goes back
 * to the button. Escape does so wherever focus is. A press on anything above the dimming (a toast's
 * action) does what it does and shuts the menu too. Picking a row shuts it, then runs the add, so a
 * dialog it opens returns focus to the button. The menu and the quick entries are never open together:
 * App shuts the menu when one opens (closeOrbitAdd).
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
import { ADD_TRANSACTION, runs } from '../../core/pageAdds'
import { pageAdds } from '../../core/pageAddsRegistry'
import { lockDocumentScroll } from '../../core/scrollLock'
import { singleKey } from '../../core/singleKeys'
import { singleKeyShortcuts } from '../../core/singleKeySwitch'
import { provideRestep } from '../../core/spotlightStore'
import { WORDS } from '../../core/words.messages'
import { PAGE_ICONS, RailIcon } from '../OrbitRail/icons'
import { ADD_BUTTON } from './orbitAdd.messages'
import styles from './OrbitAdd.module.css'
import { choiceAt, menuRadius, ORBIT_ADD, places } from './orbitAddGeometry'
import { fanKey } from './orbitAddKeys'
import { addButtonStep } from './orbitAddTour'
import type { Accessor } from 'solid-js'
import type { PageAdd, PageAddIcon } from '../../core/pageAdds'
import type { PageName } from '../../types/models'
import type { Glyph } from '../OrbitRail/icons'
import type { FanInput } from './orbitAddGeometry'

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

/** How long the menu takes to go back into the button: --motion-fast. */
const CLOSE_MS = 120

const GLYPHS: Record<PageAddIcon, Glyph> = {
  transactions: PAGE_ICONS.transactions,
  accounts: PAGE_ICONS.accounts,
  bills: PAGE_ICONS.bills,
  // As the wheel of bills and the lists draw it (CategoryIcon.tsx).
  subscription: () => (
    <path d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
  ),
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
      stroke-width="1.5"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path stroke-linecap="round" d="M12 4.5v15M4.5 12h15" />
    </svg>
  )
}

export function OrbitAdd(props: OrbitAddProps) {
  const touch = useTouch()
  const input = (): FanInput => (touch() ? 'touch' : 'mouse')

  /** The fan's chips: the page's adds, then Add transaction. None on a page without adds. */
  const chips = createMemo<readonly PageAdd[]>(() => {
    const own = pageAdds(props.page())
    if (own.length === 0) return []
    return [...own, runs(ADD_TRANSACTION, props.onAddTransaction)]
  })
  const hasFan = () => chips().length > 0

  const [state, setState] = createSignal<FanState>('closed')
  const isOpen = () => state() === 'open'
  const [buttonSize, setButtonSize] = createSignal<number>(ORBIT_ADD.phone.buttonSize)
  const at = createMemo(() => places(chips().length))
  /** The round menu's radius, from its choices as drawn. */
  const [radius, setRadius] = createSignal<number>(ORBIT_ADD.phone.buttonSize)
  /** The choice a held finger has slid to, or -1. */
  const [near, setNear] = createSignal(-1)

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

  /** Size the round menu to its choices as laid out (a transform does not change that). */
  const measure = () => {
    const size = button.offsetWidth || ORBIT_ADD.phone.buttonSize
    setButtonSize(size)
    setRadius(
      menuRadius(
        chipEls().map((chip) => ({ width: chip.offsetWidth, height: chip.offsetHeight })),
        size
      )
    )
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

  /** The finger or mouse button that is down on the button, and where it came down. */
  let held: { id: number; x: number; y: number } | null = null
  /** This press has opened the menu or picked from it already: its click does nothing more. */
  let done = false
  const onDown = (e: PointerEvent) => {
    if (!hasFan() || e.button !== 0) return
    held = { id: e.pointerId, x: e.clientX, y: e.clientY }
    done = !isOpen()
    if (!isOpen()) open()
    try {
      button.setPointerCapture(e.pointerId)
    } catch {
      // The finger is off the screen again already.
    }
  }
  const onMove = (e: PointerEvent) => {
    if (held?.id !== e.pointerId || !isOpen()) return
    setNear(choiceAt(e.clientX - held.x, e.clientY - held.y, chips().length))
  }
  const onUp = (e: PointerEvent) => {
    if (held?.id !== e.pointerId) return
    held = null
    const chip = chips()[near()]
    setNear(-1)
    if (!chip || !isOpen()) return
    done = true
    pick(chip)
  }
  const onCancel = () => {
    held = null
    done = false
    setNear(-1)
  }
  const onClick = (e: MouseEvent) => {
    // A key's click, which no pointer came before.
    if (e.detail === 0 || !done) {
      press()
      return
    }
    done = false
    // The press itself put focus on the button.
    if (isOpen()) chipEls()[0]?.focus()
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

  /** Add transaction has a key of its own, T, while the single-key shortcuts are on. */
  const hasKey = (chip: PageAdd) => chip.testId === ADD_TRANSACTION.testId && singleKeyShortcuts()

  return (
    <div class={styles.root} on:keydown={onKeyDown}>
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
        aria-label={hasFan() ? ADD_BUTTON.add : ADD_TRANSACTION.label}
        aria-haspopup={hasFan() ? 'menu' : undefined}
        aria-expanded={hasFan() ? isOpen() : undefined}
        aria-controls={hasFan() ? ORBIT_ADD_MENU_ID : undefined}
        aria-keyshortcuts={singleKeyShortcuts() ? 'N' : undefined}
        title={hasFan() ? (isOpen() ? WORDS.close : ADD_BUTTON.add) : ADD_TRANSACTION.label}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onCancel}
        onClick={onClick}
      >
        <PlusGlyph />
      </button>

      <Show when={hasFan()}>
        <div
          ref={fan}
          class={styles.fan}
          data-state={state()}
          data-input={input()}
          data-test-id="orbit-add-fan"
          style={{
            '--r': `${radius()}px`,
            '--w': `${ORBIT_ADD.choice.width}px`,
            '--h': `${ORBIT_ADD.choice.height}px`,
            '--corner': `${ORBIT_ADD.choice.corner}px`,
            '--s0': (buttonSize() / (2 * radius())).toFixed(4),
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
          <div class={styles.disc} data-test-id="orbit-add-disc" aria-hidden="true" />
          <ul
            ref={menu}
            class={styles.menu}
            id={ORBIT_ADD_MENU_ID}
            role={isOpen() ? 'menu' : undefined}
            aria-label={ADD_BUTTON.add}
            aria-hidden={isOpen() ? undefined : 'true'}
            data-test-id="orbit-add-menu"
          >
            <For each={chips()}>
              {(chip, i) => (
                <li
                  role="none"
                  class={styles.slot}
                  style={{
                    '--x': `${at()[i()]?.x ?? 0}px`,
                    '--y': `${at()[i()]?.y ?? 0}px`,
                    '--n': String(i()),
                  }}
                >
                  <button
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    class={styles.choice}
                    classList={{ [styles.near]: near() === i() }}
                    data-test-id={chip.testId}
                    aria-keyshortcuts={hasKey(chip) ? ADD_TRANSACTION.key : undefined}
                    onClick={() => {
                      pick(chip)
                    }}
                  >
                    <RailIcon glyph={GLYPHS[chip.icon]} size={24} />
                    <span class={styles.said}>{chip.label}</span>
                    <span class={styles.word} data-label="" aria-hidden="true">
                      {chip.thing}
                    </span>
                    <Show when={hasKey(chip) && input() === 'mouse'}>
                      <kbd class={styles.key} aria-hidden="true">
                        {ADD_TRANSACTION.key}
                      </kbd>
                    </Show>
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
