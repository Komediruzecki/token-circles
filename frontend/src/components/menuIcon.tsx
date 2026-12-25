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

/** The icons of what most menus hold, so that the same thing looks the same in each. */
export const MENU_ICONS = {
  delete: menuIcon(
    <path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
  ),
  duplicate: menuIcon(
    <path d="M9 9h9a2 2 0 012 2v9a2 2 0 01-2 2H9a2 2 0 01-2-2v-9a2 2 0 012-2zM4 15a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2" />
  ),
  edit: menuIcon(<path d="M12 20h9M16.5 3.5a2.12 2.12 0 013 3L7 19l-4 1 1-4z" />),
  pause: menuIcon(<path d="M9 5v14M15 5v14" />),
  resume: menuIcon(<path d="M7 4.5v15l12-7.5z" />),
}
