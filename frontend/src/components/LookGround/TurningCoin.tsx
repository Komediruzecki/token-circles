/**
 * Prototype only: one coin of the look's metal turning, for the boot screen and a page that is
 * still loading. The frames are the baked coin's spin (assets/coins), stepped by transform.
 */
export default function TurningCoin(props: { size: number; label?: string }) {
  return (
    <span
      class="tc-spin"
      style={{ '--s': `${props.size}px` }}
      role={props.label ? 'status' : undefined}
      aria-label={props.label}
      aria-hidden={props.label ? undefined : 'true'}
    >
      <span class="tc-spin-strip" />
    </span>
  )
}

/** Whether a look is in use: the boot screen and the page loader draw the look's coin then. */
export const inLook = () =>
  typeof document !== 'undefined' && document.documentElement.hasAttribute('data-look')
