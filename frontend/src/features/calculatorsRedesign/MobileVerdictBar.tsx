/**
 * Compact sticky 2-metric summary bar shown only on <= 768px phones once the top KPI strip
 * scrolls above the fold, giving live feedback while dragging sliders further down the page. With
 * `away` it also shows while the strip is still below it.
 */
import { createEffect, createSignal, onCleanup, onMount } from 'solid-js'
import styles from './CalculatorsRedesign.module.css'

export interface MobileVerdictBarProps {
  /** Ref getter for the top KPI strip element to observe. */
  target: () => HTMLElement | undefined
  leftLabel: string
  leftValue: string
  leftPositive?: boolean
  rightLabel: string
  rightValue: string
  rightPositive?: boolean
  /**
   * Show the bar whenever the strip is off the screen, below it as well as above: for a page that
   * opens on its questions, with the figures further down.
   */
  away?: boolean
  /** A row under the phone's top bar, as wide as the screen: for a page that has no cards. */
  strip?: boolean
  testId?: string
}

export default function MobileVerdictBar(props: MobileVerdictBarProps) {
  const [visible, setVisible] = createSignal(false)
  const [mounted, setMounted] = createSignal(false)

  onMount(() => {
    setMounted(true)
  })

  createEffect(() => {
    if (!mounted()) return
    const el = props.target()
    if (!el || typeof window === 'undefined') return

    const syncFromRect = () => {
      if (window.innerWidth > 768) {
        setVisible(false)
        return
      }
      const rect = el.getBoundingClientRect()
      const stripBottom =
        document.querySelector<HTMLElement>('[data-rail-strip]')?.getBoundingClientRect().bottom ??
        44
      const title = el.closest('[data-page-container], main')?.querySelector<HTMLElement>('h1')
      // Keep the page's h1 uncovered before the user scrolls past it under the phone top strip.
      const titleGone = !title || title.getBoundingClientRect().bottom <= stripBottom
      const below = props.away === true && titleGone && rect.top > window.innerHeight
      setVisible((rect.bottom < Math.max(54, stripBottom + 10) || below) && rect.height > 0)
    }

    syncFromRect()

    let observer: IntersectionObserver | null = null
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        () => {
          syncFromRect()
        },
        { threshold: [0, 0.2, 1], rootMargin: '-54px 0px 0px 0px' }
      )
      observer.observe(el)
    }

    window.addEventListener('scroll', syncFromRect, { passive: true })
    window.addEventListener('resize', syncFromRect, { passive: true })
    onCleanup(() => {
      observer?.disconnect()
      window.removeEventListener('scroll', syncFromRect)
      window.removeEventListener('resize', syncFromRect)
    })
  })

  return (
    <div class={styles.mobileMiniStickySlot}>
      <div
        class={styles.mobileMiniVerdict}
        classList={{
          [styles.mobileMiniVerdictVisible]: visible(),
          [styles.mobileMiniVerdictStrip]: props.strip,
        }}
        aria-live="polite"
        aria-hidden={!visible()}
        data-test-id={props.testId}
      >
        <div class={styles.miniPair}>
          <span class={styles.miniLabel}>{props.leftLabel}</span>
          <span class={styles.miniValue} classList={{ [styles.miniValuePos]: props.leftPositive }}>
            {props.leftValue}
          </span>
        </div>
        <div class={styles.miniPairRight}>
          <span class={styles.miniLabel}>{props.rightLabel}</span>
          <span class={styles.miniValue} classList={{ [styles.miniValuePos]: props.rightPositive }}>
            {props.rightValue}
          </span>
        </div>
      </div>
    </div>
  )
}
