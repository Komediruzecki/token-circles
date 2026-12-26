/**
 * The ground beside a sheet shuts it when it is pressed:
 *
 *   <div class={styles.overlay} {...pressBeside(() => props.onClose())}>
 *
 * A press that began in the sheet or ended there doesn't. The browser clicks the ground for both: a name
 * selected with the mouse, dragged past the edge of the form it was typed in, or from there into it. Nor does
 * one that began before the sheet was there: a second tap on the button that opened it.
 */
import type { JSX } from 'solid-js'

export function pressBeside(
  shut: () => void
): Pick<JSX.HTMLAttributes<HTMLDivElement>, 'onPointerDown' | 'onPointerUp' | 'onClick'> {
  /** Did the press begin and end on the ground? Undefined while none was seen to begin here. */
  let beside: boolean | undefined
  return {
    onPointerDown: (event) => {
      beside = event.target === event.currentTarget
    },
    onPointerUp: (event) => {
      beside = beside === true && event.target === event.currentTarget
    },
    onClick: (event) => {
      // A click without a press, a script's or a screen reader's, counts none.
      const meant = beside ?? event.detail === 0
      beside = undefined
      if (event.target === event.currentTarget && meant) shut()
    },
  }
}
