/**
 * Prototype only: the page's entrance, one connected move. The ground's first light (LookGround)
 * and the section lines (dividerMotion) run on their own clocks from the same moment; this settles
 * the cards in view toward their places, nearest the top first, in under a second. Text is readable
 * from the first frame and nothing waits: only transform moves, never opacity, never input.
 * The example-data banner is not among them: it stands from the boot screen on, before the page.
 */
import { reducedMotion } from '../dividerMotion'

const CARDS = ['_card_', '_kpiStrip_', '_kpiWrap_', '_ledgerCard_', '_recurringCard_', '_strip_']
  .map((c) => `main [class*='${c}']`)
  .join(',')

export function playEntrance(): void {
  if (reducedMotion() || !document.documentElement.hasAttribute('data-look')) return
  const vh = window.innerHeight
  const cards = [...document.querySelectorAll<HTMLElement>(CARDS)].filter((el) => {
    if (typeof el.animate !== 'function') return false
    if (el.parentElement?.closest(CARDS)) return false
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.top < vh && r.bottom > 0
  })
  cards.sort((a, b) => {
    const ra = a.getBoundingClientRect()
    const rb = b.getBoundingClientRect()
    return ra.top - rb.top || ra.left - rb.left
  })
  // Each card gets its own layer once for the whole move, so the staggered starts and ends do
  // not rebuild the layer tree on every frame.
  for (const el of cards) el.style.willChange = 'transform'
  let last: Animation | null = null
  cards.forEach((el, i) => {
    // Short, uneven steps: the first cards go together, the later ones a little apart.
    const delay = 80 + Math.round(70 * Math.sqrt(i))
    // It holds its start through the delay: its first painted frame is already the low one, so
    // it rises once as it appears and never drops from a place it was seen in.
    last = el.animate([{ transform: 'translateY(12px)' }, { transform: 'translateY(0)' }], {
      duration: 640,
      delay,
      easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
      fill: 'backwards',
    })
  })
  const release = () => {
    for (const el of cards) el.style.willChange = ''
  }
  if (last) (last as Animation).finished.then(release, release)
}

let hooked = false
/** Plays the entrance now, and again on every replay from the switcher. */
export function entranceOnReplay(): void {
  playEntrance()
  if (hooked) return
  hooked = true
  window.addEventListener('tc:replay', () => {
    playEntrance()
  })
}
