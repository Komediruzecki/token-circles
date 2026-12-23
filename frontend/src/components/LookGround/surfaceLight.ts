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
  document.addEventListener('pointermove', onMove, { passive: true })
  return () => {
    document.removeEventListener('pointermove', onMove)
    if (raf) cancelAnimationFrame(raf)
  }
}
