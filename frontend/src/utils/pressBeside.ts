/**
 * The ground beside a sheet shuts it when it is pressed:
 *
 *   <div class={styles.overlay} {...pressBeside(() => props.onClose())}>
 *
 * A press that began in the sheet or ended there doesn't. The browser clicks the ground for both: a name
 * selected with the mouse, dragged past the edge of the form it was typed in, or from there into it.
 */
import type { JSX } from 'solid-js'

export function pressBeside(
  shut: () => void
): Pick<JSX.HTMLAttributes<HTMLDivElement>, 'onPointerDown' | 'onPointerUp' | 'onClick'> {
  let within = false
  return {
    onPointerDown: (event) => {
      within = event.target !== event.currentTarget
    },
    onPointerUp: (event) => {
      within ||= event.target !== event.currentTarget
    },
    onClick: (event) => {
      const touched = within
      within = false
      if (event.target === event.currentTarget && !touched) shut()
    },
  }
}
