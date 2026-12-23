/**
 * Prototype only: the hover light on a card's edge follows the pointer. One listener for the page;
 * it writes the pointer's place on the card under it as --mx and --my (look-surfaces.css), at most
 * once a frame, and only for a mouse.
 */
const SURFACE = [
  '_card_',
  '_kpiStrip_',
  '_kpiWrap_',
  '_ledgerCard_',
  '_recurringCard_',
  '_strip_',
  '_banner_',
  '_tagBanner_',
]
  .map((c) => `[class*='${c}']`)
  .join(',')

/**
 * How near each card in view stands to the look's light, as --lk-near (0 to 1): the light is at the
 * top under the eclipse and the coin, at the bottom under Dusk. Measured once when the scrolling
 * stops, never while it moves, and eased by the card's own transition.
 */
function measureNear() {
  const root = document.documentElement
  const look = root.getAttribute('data-look')
  if (!look) return
  const fromBottom = look === 'dusk'
  const vh = window.innerHeight
  for (const el of document.querySelectorAll<HTMLElement>(SURFACE)) {
    const r = el.getBoundingClientRect()
    if (r.bottom < 0 || r.top > vh || !r.width) continue
    const mid = (r.top + r.bottom) / 2 / vh
    const near = Math.min(1, Math.max(0, fromBottom ? mid : 1 - mid))
    el.style.setProperty('--lk-near', near.toFixed(2))
  }
}

export function installSurfaceLight(): () => void {
  let card: HTMLElement | null = null
  let raf = 0
  let x = 0
  let y = 0
  const apply = () => {
    raf = 0
    if (!card) return
    const r = card.getBoundingClientRect()
    card.style.setProperty('--mx', `${(x - r.left).toFixed(1)}px`)
    card.style.setProperty('--my', `${(y - r.top).toFixed(1)}px`)
  }
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || !document.documentElement.hasAttribute('data-look')) return
    const target = e.target instanceof Element ? e.target : null
    card = target?.closest<HTMLElement>(SURFACE) ?? null
    x = e.clientX
    y = e.clientY
    if (card && !raf) raf = requestAnimationFrame(apply)
  }
  let settle = 0
  const later = () => {
    window.clearTimeout(settle)
    settle = window.setTimeout(measureNear, 160)
  }
  document.addEventListener('pointermove', onMove, { passive: true })
  window.addEventListener('scroll', later, { passive: true })
  window.addEventListener('resize', later)
  // A look change measures at once, inside the switch, before the new look's circle opens.
  window.addEventListener('tc:look', measureNear)
  // Cards arrive with the page: measure once they have settled.
  const first = window.setTimeout(measureNear, 1600)
  const pages = new MutationObserver(later)
  const main = document.querySelector('main')
  if (main) pages.observe(main, { childList: true })
  return () => {
    document.removeEventListener('pointermove', onMove)
    window.removeEventListener('scroll', later)
    window.removeEventListener('resize', later)
    window.removeEventListener('tc:look', measureNear)
    pages.disconnect()
    window.clearTimeout(settle)
    window.clearTimeout(first)
    if (raf) cancelAnimationFrame(raf)
  }
}
