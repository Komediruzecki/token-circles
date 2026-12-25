/**
 * The Dashboard's entrance, one connected move: the cards in view rise a little toward their places,
 * nearest the top first, in under a second, as the ground's first light and the section lines start.
 * The text can be read from the first frame: only transform moves, never opacity, and nothing waits.
 * The example data notice is not among them: it stands from the boot screen on, before the page.
 */
import { reducedMotion } from '../../components/dividerMotion'
import { EASE } from '../../core/motion'

const CARD = 'main .tc-card'

/** The outermost cards in the window, top to bottom and left to right. */
function cardsInView(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(CARD)]
    .filter((card) => typeof card.animate === 'function' && !card.parentElement?.closest(CARD))
    .map((card) => ({ card, r: card.getBoundingClientRect() }))
    .filter(({ r }) => r.width > 0 && r.top < window.innerHeight && r.bottom > 0)
    .sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left)
    .map(({ card }) => card)
}

export function playEntrance(): void {
  if (reducedMotion()) return
  const cards = cardsInView()
  // Each card has a layer of its own for the whole move, so the staggered starts and ends do not
  // rebuild the page's layers on every frame.
  for (const card of cards) card.style.willChange = 'transform'
  const moves = cards.map((card, i) =>
    card.animate([{ transform: 'translateY(12px)' }, { transform: 'translateY(0)' }], {
      duration: 640,
      // Short, uneven steps: the first cards go together, the later ones a little apart.
      delay: 80 + Math.round(70 * Math.sqrt(i)),
      easing: EASE.standard,
      // It holds its start through the delay, so it rises once and never drops from a place it was
      // seen in.
      fill: 'backwards',
    })
  )
  void Promise.allSettled(moves.map((move) => move.finished)).then(() => {
    for (const card of cards) card.style.willChange = ''
  })
}
