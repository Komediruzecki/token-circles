/**
 * Flat Patina Token Circles mark (ink rings + warm copper satellite, zero blue gradients).
 * Scoped to the Where It Went page.
 */
export function PatinaMark(props: { size?: number; class?: string }) {
  const size = () => props.size ?? 24
  return (
    <svg
      class={props.class}
      width={size()}
      height={size()}
      viewBox="0 0 96 96"
      fill="none"
      aria-hidden="true"
    >
      <circle
        cx="48"
        cy="48"
        r="37"
        stroke="currentColor"
        stroke-opacity="0.45"
        stroke-width="2.8"
      />
      <circle
        cx="48"
        cy="48"
        r="25"
        stroke="currentColor"
        stroke-opacity="0.8"
        stroke-width="3.6"
        stroke-dasharray="118 28"
        transform="rotate(-24 48 48)"
      />
      <circle cx="48" cy="48" r="10.5" fill="currentColor" />
      <circle cx="74" cy="21" r="4.5" fill="var(--accent-warm)" />
    </svg>
  )
}
