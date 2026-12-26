/**
 * The pin on the Orbit rail's edge: it keeps the rail open at 248 px with its labels beside the
 * tokens, or folds it back to the 76 px rail. The choice is kept (railState.ts). Its name says what
 * a press does next, so it changes with the state, and the button carries no pressed state beside
 * it. Not drawn on tablet widths, where the captioned rail has no open layout.
 */
import { CONTROL_ICONS, RailIcon } from './icons'
import styles from './OrbitRail.module.css'
import { RAIL } from './rail.messages'

export function RailPin(props: { readonly pinned: boolean; readonly onToggle: () => void }) {
  const name = () => (props.pinned ? RAIL.collapse : RAIL.keepOpen)
  return (
    <button
      type="button"
      class={styles.pin}
      data-pinned={props.pinned ? '' : undefined}
      aria-label={name()}
      title={name()}
      onClick={() => {
        props.onToggle()
      }}
    >
      <RailIcon glyph={CONTROL_ICONS.chevRight} size={16} />
    </button>
  )
}
