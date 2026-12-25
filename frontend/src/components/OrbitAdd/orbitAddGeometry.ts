/**
 * The numbers the add button's menu is drawn from (OrbitAdd.tsx). Pressed, the button's disc grows into
 * a round menu centred on the button, and its choices stand round the plus on a quarter of an orbit:
 * the page's adds first, from the top, "Add transaction" last, on the left. Everything is measured from
 * the button's centre, in px to the right and down.
 */

/** Touch layouts show no keys. */
export type FanInput = 'mouse' | 'touch'

export const ORBIT_ADD = {
  /** From the button's centre to the middle of a choice. */
  reach: 156,
  /** Where the first choice and the last stand, in degrees from the right: -90 is straight up. */
  from: -97,
  to: -173,
  /** Two of them stand this much closer to the middle of the quarter. */
  inset: 14,
  /** A choice: its least width, its height and its corners. */
  choice: { width: 84, height: 76, corner: 24 },
  /** From the farthest choice to the menu's rim. */
  margin: 8,
  /** A finger this far from where it came down has left the button, and means the choice within this
      many degrees of it. */
  slide: { from: 26, within: 38 },
  /** The button as a 390 px phone draws it (Layout.module.css: --fab-size and --fab-offset). */
  phone: { width: 390, buttonSize: 52, buttonOffset: 16 },
} as const

export interface Place {
  x: number
  y: number
}

/** The choices' directions, first to last. */
function directions(count: number): number[] {
  const inset = count === 2 ? ORBIT_ADD.inset : 0
  const first = ORBIT_ADD.from - inset
  const step = count > 1 ? (ORBIT_ADD.to + inset - first) / (count - 1) : 0
  return Array.from({ length: count }, (_, i) => first + step * i)
}

/** Where the middle of each choice is. */
export function places(count: number): Place[] {
  return directions(count).map((deg) => {
    const rad = (deg * Math.PI) / 180
    return {
      x: Math.round(Math.cos(rad) * ORBIT_ADD.reach * 10) / 10,
      y: Math.round(Math.sin(rad) * ORBIT_ADD.reach * 10) / 10,
    }
  })
}

/**
 * The round menu's radius: the smallest that holds every choice, its rounded corners included, with the
 * margin to spare. `sizes` are the choices as drawn, first to last.
 */
export function menuRadius(
  sizes: readonly { width: number; height: number }[],
  buttonSize: number
): number {
  const { corner } = ORBIT_ADD.choice
  const at = places(sizes.length)
  const far = sizes.map(({ width, height }, i) => {
    const right = Math.max(0, Math.abs(at[i].x) + width / 2 - corner)
    const down = Math.max(0, Math.abs(at[i].y) + height / 2 - corner)
    return Math.hypot(right, down) + corner
  })
  return Math.ceil(Math.max(buttonSize / 2, ...far) + ORBIT_ADD.margin)
}

/** The choice a finger that has moved by `x` and `y` since it came down means, or -1. */
export function choiceAt(x: number, y: number, count: number): number {
  if (Math.hypot(x, y) < ORBIT_ADD.slide.from) return -1
  const to = (Math.atan2(y, x) * 180) / Math.PI
  const off = directions(count).map((deg) => Math.abs(((to - deg + 540) % 360) - 180))
  const least = Math.min(...off)
  return least <= ORBIT_ADD.slide.within ? off.indexOf(least) : -1
}
