/** The page's icons, one weight of line, on a 24 px grid. */
import type { JSX } from 'solid-js'

const PATHS = {
  arrow: 'M4.5 12h14.5M13 6l6 6-6 6',
  right: 'M9.5 6l6 6-6 6',
  left: 'M14.5 6l-6 6 6 6',
  down: 'M6 9.5l6 6 6-6',
  out: 'M7.5 16.5l9-9M9.5 7.5h7v7',
  close: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  share: 'M12 14.5V3.5M7.8 7.4L12 3.3l4.2 4.1M6.8 10.5H5.5v10h13v-10h-1.3',
  article: 'M6.5 3.5h7.8L18 7.2v13.3H6.5zM14 3.7v3.8h3.8M9.3 12h5.8M9.3 15.6h4',
  reload: 'M5 4.5v4.8h4.8M19 19.5v-4.8h-4.8M5.6 9.3a7 7 0 0 1 13 1M18.4 14.7a7 7 0 0 1-13-1',
} as const

export default function Icon(props: { name: keyof typeof PATHS; size?: number }): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      width={props.size ?? 24}
      height={props.size ?? 24}
      aria-hidden="true"
      style={{ display: 'block', flex: 'none' }}
    >
      <path
        d={PATHS[props.name]}
        fill="none"
        stroke="currentColor"
        stroke-width="1.5"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  )
}
