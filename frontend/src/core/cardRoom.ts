/**
 * The room a Dashboard card took last time, kept in this browser.
 *
 * Two cards only know their height once they have their figures. Your next step is worked out from
 * every entry and arrives a second or more after the page (components/guidance/DashboardNextStep.tsx).
 * The Summary's grows with a line of parts under net worth and with larger text (SummaryCard.tsx).
 * Held at the height kept here while they load, they don't push the page down.
 */
export type CardWithRoom = 'next_step' | 'summary'

const keyOf = (card: CardWithRoom) => `dashboard_${card}_room`

/**
 * Your next step open, as most steps draw it, measured at 1440, 834 and 390 px: its parts stand in
 * more columns the wider the window is.
 */
export const usualNextStep = (): number =>
  window.innerWidth >= 1024 ? 163 : window.innerWidth > 640 ? 215 : 259

/**
 * The height in px, 0 where no card stood, or null when nothing kept fits: no card was drawn in this
 * browser yet, or the window was wider or narrower then and the words wrapped differently.
 */
export function keptRoom(card: CardWithRoom): number | null {
  try {
    const kept = JSON.parse(localStorage.getItem(keyOf(card)) ?? 'null') as {
      width?: unknown
      height?: unknown
    } | null
    const height = kept?.height
    if (typeof height !== 'number' || !Number.isFinite(height) || height < 0) return null
    return height === 0 || kept?.width === window.innerWidth ? height : null
  } catch {
    return null
  }
}

/** Keep the height the card stands at now, or 0 when there is none to show. */
export function keepRoom(card: CardWithRoom, height: number): void {
  try {
    localStorage.setItem(keyOf(card), JSON.stringify({ width: window.innerWidth, height }))
  } catch {
    // The next visit holds the usual height instead.
  }
}

/** Keep an element's height from now on, through a fold, a longer line or a turned tablet. */
export function watchRoom(card: CardWithRoom, el: HTMLElement): () => void {
  if (typeof ResizeObserver === 'undefined') return () => undefined
  const sizes = new ResizeObserver(() => {
    // 0 while the page is off screen: that is not the card's height.
    if (el.offsetHeight > 0) keepRoom(card, el.offsetHeight)
  })
  sizes.observe(el)
  return () => {
    sizes.disconnect()
  }
}
