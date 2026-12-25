/**
 * A theme change that opens over the page as a circle from what was tapped (styles/ground.css
 * .theme-opening).
 *
 * The new theme's ground is drawn first, behind the one on screen. The transition then holds the old
 * page as one picture, and the new ground is swapped in inside the circle, so no frame shows the old
 * cards on the new ground.
 */
import { holdGround, prepareGround, swapGround } from '../../core/ground'
import { EASE } from '../../core/motion'
import type { ThemeId } from '../../core/themes'

const OPEN_MS = 620

type TransitionDocument = Document & {
  startViewTransition?: (update: () => void) => { ready: Promise<void>; finished: Promise<void> }
}

let latest = 0

/**
 * Runs `apply`, which puts `theme` on the page, inside the circle; at once from the keyboard
 * (`pressed` is false), for the theme that is there already, and where nothing may move.
 */
export async function openTheme(
  theme: ThemeId,
  from: HTMLElement,
  apply: () => void,
  pressed: boolean
): Promise<void> {
  const page = document as TransitionDocument
  // Every choice takes its turn here, so one that still waits for its ground gives way to it.
  const turn = ++latest
  if (
    !pressed ||
    theme === document.documentElement.getAttribute('data-theme') ||
    typeof page.startViewTransition !== 'function' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    apply()
    return
  }
  const r = from.getBoundingClientRect()
  const x = r.left + r.width / 2
  const y = r.top + r.height / 2
  const reach = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y))
  await prepareGround(theme)
  // Another theme was chosen meanwhile.
  if (turn !== latest) return
  const root = document.documentElement
  root.style.setProperty('--from-x', `${x}px`)
  root.style.setProperty('--from-y', `${y}px`)
  root.classList.add('theme-opening')
  const release = holdGround()
  try {
    const transition = page.startViewTransition(apply)
    await transition.ready
    // A frame after the circle has started, while it is a few pixels wide: swapped inside the
    // update, two frames showed the new ground beside the old cards.
    requestAnimationFrame(swapGround)
    root.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${reach}px at ${x}px ${y}px)`] },
      {
        duration: OPEN_MS,
        easing: EASE.travel,
        fill: 'both',
        pseudoElement: '::view-transition-new(root)',
      }
    )
    await transition.finished
  } catch {
    // Cut short by another transition: the theme is on the page all the same.
  } finally {
    swapGround()
    release()
    root.classList.remove('theme-opening')
    root.style.removeProperty('--from-x')
    root.style.removeProperty('--from-y')
  }
}
