/**
 * What a switch looks like, for every switch in the app (Toggle.tsx): off, an empty ring at its left;
 * on, the ring has crossed, turned and opened, and has the core and the satellite of the logo in it.
 * Drawn once, in one size.
 */
import { MARK } from './Logo'
import styles from './SwitchFace.module.css'

/** The ring of the logo's mark, as wide as a knob in a track 32 high. */
const RING = 9.5
const SCALE = RING / MARK.ring.r
/** So small, the mark's outer orbit would be a blur. Its satellite keeps its direction and moves onto
    the ring, drawn larger than to scale, and the ring opens round it. */
const AT = Math.atan2(MARK.satellite.y, MARK.satellite.x)
const SATELLITE = {
  cx: (RING * 1.04 * Math.cos(AT)).toFixed(2),
  cy: (RING * 1.04 * Math.sin(AT)).toFixed(2),
  r: (MARK.satellite.r * SCALE * 1.5).toFixed(2),
}
const GAP_DEG = 56
const LENGTH = 2 * Math.PI * RING
const GAP = (LENGTH * GAP_DEG) / 360

export default function SwitchFace(props: { on: boolean }) {
  return (
    <span class={styles.track} classList={{ [styles.on]: props.on }} data-switch aria-hidden="true">
      <svg viewBox="0 0 62 32">
        <g class={styles.mark}>
          <circle
            class={styles.ring}
            r={RING}
            style={{
              '--open': `${(LENGTH - GAP).toFixed(2)} ${GAP.toFixed(2)}`,
              '--whole': `${LENGTH.toFixed(2)} 0`,
              // The gap's far end, one turn on from where the ring starts.
              '--turned': `${(360 + (AT * 180) / Math.PI + GAP_DEG / 2).toFixed(1)}deg`,
            }}
          />
          <circle class={styles.core} r={(MARK.core * SCALE * 1.07).toFixed(2)} />
          <circle class={styles.satellite} {...SATELLITE} />
        </g>
      </svg>
    </span>
  )
}
