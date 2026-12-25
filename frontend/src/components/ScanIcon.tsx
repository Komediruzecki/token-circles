/** The scan for subscriptions: a glass over the lines of a list (Bills, and the scan with no finds). */
export function ScanIcon(props: { size?: number }) {
  return (
    <svg
      width={props.size ?? 18}
      height={props.size ?? 18}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width={(props.size ?? 18) > 24 ? 1.3 : 1.8}
      stroke-linecap="round"
      aria-hidden="true"
    >
      <path d="M4 5.5h15M4 11h5M4 16.5h4" />
      <circle cx="15" cy="14" r="4.2" />
      <path d="M18.2 17.2 21 20" />
    </svg>
  )
}
