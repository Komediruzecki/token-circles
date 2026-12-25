/**
 * The light on the cards (.tc-card, styles/materials.css). Under a mouse, the light on a card's edge
 * follows the pointer: its place on that card is written as --light-x and --light-y, at most once a
 * frame. And each card in view is told how near it stands to the theme's light, as --card-near (0 to
 * 1), once the page has come to rest; the card's own transition eases it.
 */
const CARD = '.tc-card'
/** How long nothing has scrolled before the cards are measured. */
const REST_MS = 160

/** The light stands at the top of every place but Dusk's, whose last light lies at the horizon. */
const lightFromBelow = () => document.documentElement.getAttribute('data-theme') === 'dusk'

function measureCards(): void {
  const below = lightFromBelow()
  const height = window.innerHeight
  const near: [HTMLElement, string][] = []
  for (const card of document.querySelectorAll<HTMLElement>(CARD)) {
    const r = card.getBoundingClientRect()
    if (r.bottom < 0 || r.top > height || !r.width) continue
    const middle = Math.min(1, Math.max(0, (r.top + r.bottom) / 2 / height))
    near.push([card, (below ? middle : 1 - middle).toFixed(2)])
  }
  // Written after every card is measured, so the page is laid out once.
  for (const [card, value] of near) card.style.setProperty('--card-near', value)
}

export function watchCards(): () => void {
  let card: HTMLElement | null = null
  let frame = 0
  let x = 0
  let y = 0
  const place = () => {
    frame = 0
    if (!card) return
    const r = card.getBoundingClientRect()
    card.style.setProperty('--light-x', `${(x - r.left).toFixed(1)}px`)
    card.style.setProperty('--light-y', `${(y - r.top).toFixed(1)}px`)
  }
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    card = e.target instanceof Element ? e.target.closest<HTMLElement>(CARD) : null
    x = e.clientX
    y = e.clientY
    if (card && !frame) frame = requestAnimationFrame(place)
  }
  let rest = window.setTimeout(measureCards, REST_MS)
  const atRest = () => {
    window.clearTimeout(rest)
    rest = window.setTimeout(measureCards, REST_MS)
  }
  // A theme change measures at once, before the new theme's circle opens.
  const themes = new MutationObserver(measureCards)
  themes.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  // Another page, or figures that came in, change the height of the page.
  const pages = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(atRest)
  pages?.observe(document.body)
  document.addEventListener('pointermove', onMove, { passive: true })
  window.addEventListener('scroll', atRest, { passive: true })
  window.addEventListener('resize', atRest)
  return () => {
    document.removeEventListener('pointermove', onMove)
    window.removeEventListener('scroll', atRest)
    window.removeEventListener('resize', atRest)
    themes.disconnect()
    pages?.disconnect()
    window.clearTimeout(rest)
    if (frame) cancelAnimationFrame(frame)
  }
}
