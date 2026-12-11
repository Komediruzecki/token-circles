/**
 * The frame every Orbit rail glyph is drawn in (the set itself is icons.tsx), and the one glyph
 * drawn outside the rail's chunk: the reload control that stands in for the rail when that chunk
 * fails to load (RailFailed.tsx). They sit apart from the set so the app's entry can draw that
 * control without carrying every glyph; scripts/check-production-entry.mjs fails a build whose
 * entry holds the set.
 */
import type { JSX } from 'solid-js'

/** The inside of one 24x24 svg. */
export type Glyph = () => JSX.Element

/** Two arrows chasing round a circle: load the page again. */
export const RELOAD: Glyph = () => (
  <>
    <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" />
    <path d="M17.5 3v4h-4" />
  </>
)

/**
 * The stroke for a glyph drawn at `size` px: the set's 1.6, which is 1.33 px at the rail's 20 px
 * (1.47 px at the captioned rail's 22), and thicker below 20 px so that a small control glyph keeps
 * the same 1.33 px on screen instead of thinning out.
 */
export const strokeFor = (size: number) => Math.max(1.6, Math.round((32 / size) * 1000) / 1000)

/** One glyph in the set's frame. Sized by `size` (px) or by the class; 20 px by default. */
export function RailIcon(props: { glyph: Glyph; size?: number; class?: string }) {
  return (
    <svg
      class={props.class}
      width={props.size ?? 20}
      height={props.size ?? 20}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width={strokeFor(props.size ?? 20)}
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {props.glyph()}
    </svg>
  )
}
