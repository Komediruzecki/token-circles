import { For } from 'solid-js'
import { IN_THE_JAR, WHERE_IT_WENT } from '../../core/hashRoute'
import styles from './PublicCards.module.css'
import type { CardRoute } from '../../core/hashRoute'

const TABS: ReadonlyArray<{ route: CardRoute; label: string; href: string }> = [
  { route: WHERE_IT_WENT, label: 'Where It Went', href: `/${WHERE_IT_WENT}` },
  { route: IN_THE_JAR, label: 'In the Jar', href: `/${IN_THE_JAR}` },
]

/**
 * Two plain links in fixed order ("Where It Went" and "In the Jar").
 * Active is ink inside the page's h1 with aria-current="page"; the other is secondary text.
 * Plain clicks switch views without reloading; modified clicks open the real link.
 */
export function CardSwitch(props: {
  active: CardRoute
  compact?: boolean
  onNavigate: (next: CardRoute) => void
  onPreload?: (next: CardRoute) => void
  onActiveLinkRef?: (el: HTMLAnchorElement) => void
}) {
  const handleClick = (e: MouseEvent, route: CardRoute) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
      return
    }
    e.preventDefault()
    if (route !== props.active) {
      props.onNavigate(route)
    }
  }

  return (
    <nav
      class={styles.switchNav}
      classList={{ [styles.switchNavCompact]: Boolean(props.compact) }}
      aria-label="Public cards"
      data-test-id="public-card-switch"
    >
      <For each={TABS}>
        {(tab) => {
          const isActive = () => props.active === tab.route
          const link = (
            <a
              ref={(el) => {
                if (isActive()) props.onActiveLinkRef?.(el)
              }}
              href={tab.href}
              class={styles.switchLink}
              classList={{
                [styles.switchLinkActive]: isActive(),
                [styles.switchLinkCompact]: Boolean(props.compact),
              }}
              aria-current={isActive() ? 'page' : undefined}
              data-test-id={`card-switch-${tab.route}`}
              onClick={(e) => {
                handleClick(e, tab.route)
              }}
              onMouseEnter={() => {
                if (!isActive()) props.onPreload?.(tab.route)
              }}
              onFocus={() => {
                if (!isActive()) props.onPreload?.(tab.route)
              }}
              onTouchStart={() => {
                if (!isActive()) props.onPreload?.(tab.route)
              }}
            >
              {tab.label}
            </a>
          )
          return isActive() ? <h1 class={styles.switchHeading}>{link}</h1> : link
        }}
      </For>
    </nav>
  )
}
