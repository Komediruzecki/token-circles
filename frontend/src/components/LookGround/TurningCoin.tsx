/**
 * Prototype only: one coin of the look's metal turning, for the boot screen and a page that is
 * still loading. The frames are the baked coin's spin (assets/coins), stepped by transform.
 * `late`: shown only when the wait lasts, so a page that comes at once follows the boot screen's
 * coin without a second one between them.
 */
export default function TurningCoin(props: { size: number; label?: string; late?: boolean }) {
  return (
    <span
      class="tc-spin"
      data-late={props.late ? '' : undefined}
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
