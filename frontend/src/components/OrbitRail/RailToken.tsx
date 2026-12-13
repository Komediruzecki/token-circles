/**
 * One token on the Orbit rail: a disc with the page's or control's glyph, and its label. The
 * label is one element in every layout, so it is always the token's accessible name: a pill that
 * opens beside the disc on hover or focus ('rail'), a caption under it ('captioned'), or the text
 * beside it ('open'). A page token is a link; a control (Tours, Login) is a button.
 */
import { Show } from 'solid-js'
import { RailIcon } from './icons'
import styles from './OrbitRail.module.css'
import type { Glyph } from './icons'

/**
 * Put a token's pill where its disc is. The pill is fixed to the window, so it shows over the
 * page and is never cut off by the rail's scrolling list; its row moves when the list scrolls, so
 * this runs again then.
 */
export function placePill(token: HTMLElement): void {
  const disc = token.querySelector(`.${styles.disc}`)
  if (!disc) return
  token.style.setProperty('--pill-y', `${disc.getBoundingClientRect().top - 4}px`)
}

export interface RailTokenProps {
  readonly glyph: Glyph
  readonly label: string
  /** A page token links here; without it the token is a button. */
  readonly href?: string
  /** The page token for the page on screen. */
  readonly current?: boolean
  /** The page, for the moon to find this token's disc. */
  readonly page?: string
  readonly testId?: string
  readonly title?: string
  readonly onPreload?: () => void
  readonly onClick?: (e: MouseEvent) => void
}

export function RailToken(props: RailTokenProps) {
  let el!: HTMLElement
  const place = () => {
    placePill(el)
  }
  const inside = () => (
    <>
      <span class={styles.disc} data-disc={props.page}>
        <RailIcon glyph={props.glyph} />
        {/* A page's lit state, revealed over the resting one while the page is on screen. */}
        <Show when={props.href}>
          <span class={styles.lit} aria-hidden="true">
            <RailIcon glyph={props.glyph} />
          </span>
        </Show>
      </span>
      <span class={styles.pill}>{props.label}</span>
    </>
  )
  return (
    <Show
      when={props.href}
      fallback={
        <button
          ref={(node) => (el = node)}
          type="button"
          class={styles.token}
          data-test-id={props.testId}
          title={props.title}
          onPointerEnter={place}
          onFocus={place}
          onClick={(e) => props.onClick?.(e)}
        >
          {inside()}
        </button>
      }
    >
      {(href) => (
        <a
          ref={(node) => (el = node)}
          class={styles.token}
          href={href()}
          aria-current={props.current ? 'page' : undefined}
          data-test-id={props.testId}
          onPointerEnter={place}
          onPointerDown={() => {
            props.onPreload?.()
          }}
          onFocus={() => {
            place()
            props.onPreload?.()
          }}
          onClick={(e) => props.onClick?.(e)}
        >
          {inside()}
        </a>
      )}
    </Show>
  )
}
