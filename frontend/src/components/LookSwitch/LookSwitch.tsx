/**
 * Prototype only: switches between the looks from any page, and replays the page's entrance.
 *
 * At rest it is one disc, the look in use, at the bottom left of the page. Tapped, the four looks
 * open from it as a circle; a look chosen opens over the page as a circle from its own disc (a view
 * transition, like the page change), once the ground has drawn the new place.
 */
import { createEffect, createSignal, For, onCleanup, onMount } from 'solid-js'
import { lookById, LOOKS } from '../../core/looks'
import { theme } from '../../core/theme'
import { railMode } from '../OrbitRail/railState'
import styles from './LookSwitch.module.css'

interface ViewTransitionDoc {
  startViewTransition?: (cb: () => Promise<void> | void) => {
    ready: Promise<void>
    finished: Promise<void>
  }
}

/** Asks the ground to draw a look behind the canvas on screen; resolves when it has, or soon. */
const prepared = (id: string) =>
  new Promise<void>((resolve) => {
    const done = () => {
      window.removeEventListener('tc:look-prepared', done)
      window.clearTimeout(late)
      resolve()
    }
    window.addEventListener('tc:look-prepared', done)
    const late = window.setTimeout(done, 160)
    window.dispatchEvent(new CustomEvent('tc:look-prepare', { detail: id }))
  })

export default function LookSwitch() {
  const [active, setActive] = createSignal(theme.getTheme())
  const [open, setOpen] = createSignal(false)
  let root: HTMLDivElement | undefined

  const apply = (id: string) => {
    theme.setTheme(id)
    setActive(id)
    window.dispatchEvent(new CustomEvent('tc:look', { detail: id }))
  }

  const pick = (id: string, from: HTMLElement) => {
    if (id === active()) {
      setOpen(false)
      return
    }
    const doc = document as Document & ViewTransitionDoc
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (!doc.startViewTransition || reduce) {
      apply(id)
      setOpen(false)
      return
    }
    const r = from.getBoundingClientRect()
    const x = r.left + r.width / 2
    const y = r.top + r.height / 2
    const reach = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    )
    const html = document.documentElement
    // The circle's centre, for the new picture's first frame (look-motion.css): it starts closed
    // there before the animation below has taken hold.
    html.style.setProperty('--lk-x', `${x}px`)
    html.style.setProperty('--lk-y', `${y}px`)
    // The new place is drawn first, behind the one on screen; the transition then holds the old
    // page as one picture and the new place is swapped in inside it, so no frame shows the old
    // cards on the new ground.
    void prepared(id).then(() => {
      // The whole page is one picture for this move: the rail and the add button change with it.
      html.classList.add('lk-switching')
      const vt = doc.startViewTransition!(() => {
        apply(id)
        setOpen(false)
      })
      // The new ground is swapped in once the transition's pictures are on screen, a frame after
      // its circle has started: filmed, a swap inside the update showed two frames of the new
      // ground beside the old cards before the pictures took over. Inside the circle, still a
      // few pixels wide, the swap lands a frame later and cannot be seen.
      const swap = () => {
        window.dispatchEvent(new CustomEvent('tc:look-swap'))
      }
      void vt.ready.then(() => {
        requestAnimationFrame(swap)
      }, swap)
      void vt.ready.then(() => {
        html.animate(
          { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${reach}px at ${x}px ${y}px)`] },
          {
            duration: 620,
            easing: 'cubic-bezier(0.65, 0, 0.35, 1)',
            fill: 'both',
            pseudoElement: '::view-transition-new(root)',
          }
        )
      })
      void vt.finished.finally(() => {
        swap()
        html.classList.remove('lk-switching')
        html.style.removeProperty('--lk-x')
        html.style.removeProperty('--lk-y')
      })
    })
  }

  onMount(() => {
    const away = (e: PointerEvent) => {
      if (open() && root && !root.contains(e.target as Node)) setOpen(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && open()) setOpen(false)
    }
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('keydown', key)
    onCleanup(() => {
      window.removeEventListener('pointerdown', away, true)
      window.removeEventListener('keydown', key)
    })
  })

  // The switch takes a place of its own: a slot first in the rail's foot, which never scrolls, or
  // on a phone first among the top bar's icons (so the page's name and the Example data pill keep
  // clear of it). The switch itself stays fixed over that slot, so the four it opens are never
  // under the page's cards and nothing ever scrolls under it.
  let slot: HTMLElement | null = null
  const place = () => {
    if (!root || !slot?.isConnected) return
    const r = slot.getBoundingClientRect()
    if (slot.localName === 'span') {
      root.style.left = `${r.left}px`
      root.style.top = `${r.top + (r.height - 30) / 2}px`
      return
    }
    // In the rail: on the column its icons stand on.
    const disc = slot.parentElement?.querySelector("[class*='_disc_']")?.getBoundingClientRect()
    const middle = disc ? disc.left + disc.width / 2 : r.left + 38
    root.style.left = `${middle - 23}px`
    root.style.top = `${r.top}px`
  }
  createEffect(() => {
    const phone = railMode() === 'drawer'
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place)
    const dock = () => {
      if (!root || slot?.isConnected) return
      const host = document.querySelector(
        phone ? "[class*='_stripActions_']" : "[data-orbit-rail] [class*='_foot_']"
      )
      if (!host) return
      slot = document.createElement(phone ? 'span' : 'li')
      slot.className = phone ? styles.slot : styles.railSlot
      slot.setAttribute('aria-hidden', 'true')
      host.prepend(slot)
      root.setAttribute('data-docked', '')
      sizes?.disconnect()
      sizes?.observe(host)
      const rail = host.closest('[data-orbit-rail]')
      if (rail) sizes?.observe(rail)
      place()
    }
    // The rail and the bar arrive with their own chunk and may be drawn again: the slot follows.
    const watch = new MutationObserver(dock)
    watch.observe(document.body, { childList: true, subtree: true })
    window.addEventListener('resize', place)
    dock()
    onCleanup(() => {
      watch.disconnect()
      sizes?.disconnect()
      window.removeEventListener('resize', place)
      slot?.remove()
      slot = null
      root?.removeAttribute('data-docked')
      root?.style.removeProperty('left')
      root?.style.removeProperty('top')
    })
  })

  const current = () => lookById(active()) ?? LOOKS[0]!

  return (
    <div
      ref={root}
      class={styles.switch}
      data-open={open() ? '' : undefined}
      data-test-id="look-switch"
    >
      <button
        type="button"
        class={styles.hub}
        aria-expanded={open()}
        aria-label={`Look: ${current().label}`}
        title="Looks"
        onClick={() => setOpen(!open())}
      >
        <span
          class={styles.disc}
          style={{ background: current().disc, '--light': current().light }}
        />
      </button>
      <div class={styles.bar} role="group" aria-label="Look" inert={!open()}>
        <For each={LOOKS}>
          {(l) => (
            <button
              type="button"
              class={styles.look}
              aria-pressed={active() === l.id}
              aria-label={l.label}
              title={l.label}
              data-look-id={l.id}
              onClick={(e) => {
                pick(l.id, e.currentTarget)
              }}
            >
              <span class={styles.disc} style={{ background: l.disc, '--light': l.light }} />
              <span>{l.label}</span>
            </button>
          )}
        </For>
        <button
          type="button"
          class={styles.replay}
          aria-label="Replay the entrance"
          title="Replay the entrance"
          onClick={() => {
            setOpen(false)
            window.dispatchEvent(new CustomEvent('tc:replay'))
          }}
        >
          <svg
            viewBox="0 0 24 24"
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M4 12a8 8 0 1 0 2.6-5.9" />
            <path d="M4 4v4.5h4.5" />
          </svg>
        </button>
      </div>
    </div>
  )
}
