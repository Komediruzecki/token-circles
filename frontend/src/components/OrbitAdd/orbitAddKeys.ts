/**
 * The keys of the open add fan (brand redesign, behind core/redesignGate.ts).
 *
 * The chips run from the top one round to "Add transaction" on the left, so Down and Left move
 * toward "Add transaction" and Up and Right move back; Home and End jump to the ends. There is no
 * wrap: an arrow at an end stays put. Enter and Space pick the chip in focus. Escape and Tab close
 * the fan, and focus goes back to the button.
 */

export type FanKeyAction =
  /** Focus the chip at `to`; `to` is the chip in focus when the key leaves it where it is. */
  | { kind: 'move'; to: number }
  /** Run the chip in focus. */
  | { kind: 'pick' }
  /** Close the fan and put focus back on the button. */
  | { kind: 'close' }

/**
 * What a key does in a fan of `count` chips with the chip at `at` in focus, or with `at` -1 when
 * focus is on the button: there an arrow goes to the top chip first, which sits straight above
 * it, and Home and End to the ends. Null for a key the fan does not take, which goes on to
 * whatever else listens.
 */
export function fanKey(key: string, at: number, count: number): FanKeyAction | null {
  const last = count - 1
  switch (key) {
    case 'ArrowDown':
    case 'ArrowLeft':
      return { kind: 'move', to: Math.min(at + 1, last) }
    case 'ArrowUp':
    case 'ArrowRight':
      return { kind: 'move', to: Math.max(at - 1, 0) }
    case 'Home':
      return { kind: 'move', to: 0 }
    case 'End':
      return { kind: 'move', to: last }
    case 'Enter':
    case ' ':
      return { kind: 'pick' }
    case 'Escape':
    case 'Tab':
      return { kind: 'close' }
    default:
      return null
  }
}
