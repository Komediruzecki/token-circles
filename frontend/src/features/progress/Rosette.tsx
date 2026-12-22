/**
 * A badge as an engraving (rosetteLace.ts) round its own mark. A band's small ones share one lace,
 * drawn once by `Laces` and used by each, so an album of all of them stays light. One not earned
 * yet is a plain ring round the same mark.
 */
import { createMemo, For, Show } from 'solid-js'
import { BADGE_GLYPHS, GLYPH_OFFSET } from '../../components/badgeGlyphs'
import { BANDS } from '../../core/achievements/definitions'
import styles from './Rosette.module.css'
import { largeLace, MARK, smallLace } from './rosetteLace'
import type { JSX } from 'solid-js'
import type { AchievementId, Band } from '../../core/achievements/definitions'

const laceId = (band: Band): string => `progress-lace-${band}`

/** The four small laces, once on the page for every badge that uses them. */
export function Laces(): JSX.Element {
  return (
    <svg class={styles.laces} width="0" height="0" aria-hidden="true">
      <defs>
        <For each={Object.keys(BANDS) as Band[]}>
          {(band) => <path id={laceId(band)} d={smallLace(band)} />}
        </For>
      </defs>
    </svg>
  )
}

/** A number's size by how many characters it has, small and large. */
const NUMBER = { small: [0, 92, 88, 74], large: [0, 70, 66, 56] }

function Face(props: { id: AchievementId; small: boolean }): JSX.Element {
  const mark = () => MARK[props.id]
  const size = () => NUMBER[props.small ? 'small' : 'large'][mark()?.length ?? 1]
  const offset = () => GLYPH_OFFSET[props.id] ?? [0, 0]
  return (
    <g class={styles.face}>
      <Show
        when={mark()}
        fallback={
          <g
            transform={`translate(150 150) scale(${props.small ? 2.5 : 1.75}) translate(${offset()[0] - 24} ${offset()[1] - 24})`}
            // The glyphs are the app's own drawings (components/badgeGlyphs.ts), never a person's.
            innerHTML={BADGE_GLYPHS[props.id]}
          />
        }
      >
        <text
          x="150"
          y={Math.round((150 + size() * 0.355) * 100) / 100}
          text-anchor="middle"
          font-size={String(size())}
        >
          {mark()}
        </text>
      </Show>
    </g>
  )
}

export default function Rosette(props: {
  id: AchievementId
  band: Band
  earned: boolean
  small?: boolean
}): JSX.Element {
  const large = createMemo(() => (props.earned && !props.small ? largeLace(props.id) : []))
  return (
    <svg
      class={styles.rosette}
      data-small={props.small ? '' : undefined}
      data-on={props.earned ? 'true' : 'false'}
      viewBox="0 0 300 300"
      aria-hidden="true"
    >
      <Show when={props.earned} fallback={<circle cx="150" cy="150" r="118" />}>
        <Show when={props.small} fallback={null}>
          <use href={`#${laceId(props.band)}`} />
        </Show>
        <For each={large()}>
          {(d, i) => <path class={styles.layer} d={d} style={{ '--n': i() }} />}
        </For>
      </Show>
      <Face id={props.id} small={props.small === true} />
    </svg>
  )
}
