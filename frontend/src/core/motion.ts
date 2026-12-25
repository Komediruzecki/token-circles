/**
 * How things move in Token Circles: the one set, for what code animates (Element.animate). The
 * stylesheets have the same values as --ease-* and --move-* (styles/themes/shared.css), and
 * oneSet.test.ts holds the two together. DESIGN.md says which kind of movement takes which.
 */

/** Curves for a duration of the caller's own. */
export const EASE = {
  /** Comes in, or settles where it belongs. */
  standard: 'cubic-bezier(0.2, 0, 0, 1)',
  /** Leaves. */
  exit: 'cubic-bezier(0.3, 0, 1, 1)',
  /** Crosses the screen from one place to another, and is watched on its way. */
  travel: 'cubic-bezier(0.55, 0, 0.25, 1)',
} as const

/** A spring of stiffness 190 and damping 22: 1.5 % past its place, then back. */
const OPEN =
  'linear(0, 0.048, 0.159, 0.298, 0.441, 0.573, 0.687, 0.781, 0.855, 0.911, 0.951, 0.979, 0.997, 1.008, 1.013, 1.015, 1.015, 1.014, 1.012, 1.01, 1.007, 1.006, 1.004, 1.003, 1)'
/** A spring of stiffness 120 and damping 19: heavier, and it arrives without going past. */
const TURN =
  'linear(0, 0.046, 0.151, 0.281, 0.414, 0.538, 0.646, 0.736, 0.809, 0.865, 0.908, 0.94, 0.963, 0.979, 0.99, 0.997, 1.001, 1.003, 1.004, 1.004, 1.004, 1.004, 1.003, 1.002, 1)'

/** A browser without linear() throws on it, so there the movement settles on the standard curve. */
const spring = (curve: string) =>
  typeof CSS !== 'undefined' && CSS.supports?.('transition-timing-function', curve)
    ? curve
    : EASE.standard

/** Movements whose duration belongs to their curve. */
export const MOVE = {
  /** The choice moves to what was tapped: a switcher's plate, a switch, the pane beside it. */
  slide: { duration: 420, easing: 'cubic-bezier(0.3, 0.9, 0.3, 1)' },
  /** Something comes out of its place: a menu, the circles inside a circle, a tick. */
  open: {
    duration: 590,
    get easing() {
      return spring(OPEN)
    },
  },
  /** Something goes round: the wheel, a ring that fills or closes. */
  turn: {
    duration: 730,
    get easing() {
      return spring(TURN)
    },
  },
} as const

/** The springs as written, for the test that compares them with the stylesheet. */
export const SPRINGS = { open: OPEN, turn: TURN } as const

export const reducedMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches
