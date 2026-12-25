import type { JSX } from 'solid-js'

/** An OverflowMenu item's icon from its path, in the size and stroke every item's has. */
export const menuIcon = (path: JSX.Element) => () => (
  <svg
    width="16"
    height="16"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    viewBox="0 0 24 24"
    aria-hidden="true"
  >
    {path}
  </svg>
)
