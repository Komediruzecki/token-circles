/**
 * What a badge wears: the number it stands for, or its glyph where it has none. Drawn in the current
 * colour in a square of 300, whose middle is the badge's.
 */
import { Show } from 'solid-js'
import { MARK, MARK_SIZE } from '../core/achievements/badgeMarks'
import { BADGE_GLYPHS, GLYPH_OFFSET } from './badgeGlyphs'
import styles from './BadgeMark.module.css'
import type { JSX } from 'solid-js'
import type { MarkRoom } from '../core/achievements/badgeMarks'
import type { AchievementId } from '../core/achievements/definitions'

export default function BadgeMark(props: {
  id: AchievementId
  size: MarkRoom
  /** An empty ring leaves its mark more room than a seal does. */
  room?: number
}): JSX.Element {
  const mark = () => (props.size === 'inline' ? undefined : MARK[props.id])
  const room = () => props.room ?? 1
  const number = () => Math.round(MARK_SIZE[props.size].number[mark()?.length ?? 1] * room())
  const glyph = () => Math.round(MARK_SIZE[props.size].glyph * room() * 100) / 100
  /**
   * The glyph is placed by its measured ink, not by its box: a shallow arc with dots under it fills
   * only part of its 48-unit square and would otherwise sit high on the badge (badgeGlyphs.ts).
   */
  const offset = () => GLYPH_OFFSET[props.id] ?? [0, 0]
  return (
    <Show
      when={mark()}
      fallback={
        <g
          class={styles.glyph}
          data-size={props.size}
          transform={`translate(150 150) scale(${glyph()}) translate(${offset()[0] - 24} ${offset()[1] - 24})`}
          // The glyphs are the app's own drawings (badgeGlyphs.ts), never a person's.
          innerHTML={BADGE_GLYPHS[props.id]}
        />
      }
    >
      <text
        class={styles.number}
        x="150"
        y={Math.round((150 + number() * 0.355) * 100) / 100}
        text-anchor="middle"
        font-size={String(number())}
      >
        {mark()}
      </text>
    </Show>
  )
}
