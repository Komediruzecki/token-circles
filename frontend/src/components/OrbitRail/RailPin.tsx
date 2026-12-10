/**
 * The pin on the Orbit rail's edge: pressed, the rail stays open at 248 px with its labels beside
 * the tokens; released, it folds back to the 76 px rail. The choice is kept (railState.ts). Not
 * drawn on tablet widths, where the captioned rail has no open layout.
 */
import { CONTROL_ICONS, RailIcon } from './icons'
import styles from './OrbitRail.module.css'

export function RailPin(props: { readonly pinned: boolean; readonly onToggle: () => void }) {
  return (
    <button
      type="button"
      class={styles.pin}
      aria-pressed={props.pinned}
      aria-label="Keep the sidebar open"
      title="Keep the sidebar open"
      onClick={() => {
        props.onToggle()
      }}
    >
      <RailIcon glyph={CONTROL_ICONS.chevRight} size={14} />
    </button>
  )
}
