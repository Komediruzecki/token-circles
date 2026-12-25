/**
 * The app's loading mark, the logo in motion: one satellite going round one disc. It stands still under
 * reduced motion. `late` shows it only once the wait has lasted a moment, so a page that comes at once
 * follows the boot screen's mark without a second one between them.
 */
import styles from './LoadingOrbit.module.css'

export default function LoadingOrbit(props: { size: number; label?: string; late?: boolean }) {
  return (
    <span
      class={styles.mark}
      data-late={props.late ? '' : undefined}
      style={{ '--s': `${props.size}px` }}
      role={props.label ? 'status' : undefined}
      aria-label={props.label}
      aria-hidden={props.label ? undefined : 'true'}
    >
      <span class={styles.turn} data-turning="" />
    </span>
  )
}
