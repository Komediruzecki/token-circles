/**
 * What a badge wears: its glyph, drawn in the current colour in a square of 300 whose middle is the
 * badge's.
 */
import { MARK_SIZE } from '../core/achievements/badgeMarks'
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
  const glyph = () => Math.round(MARK_SIZE[props.size].glyph * (props.room ?? 1) * 100) / 100
  /**
   * The glyph is placed by its measured ink, not by its box: a drawing that fills only part of its
   * 48-unit square would otherwise sit off the badge's middle (badgeGlyphs.ts).
   */
  const offset = () => GLYPH_OFFSET[props.id] ?? [0, 0]
  return (
    <g
      class={styles.glyph}
      stroke-width={MARK_SIZE[props.size].line}
      transform={`translate(150 150) scale(${glyph()}) translate(${offset()[0] - 24} ${offset()[1] - 24})`}
      // The glyphs are the app's own drawings (badgeGlyphs.ts), never a person's.
      innerHTML={BADGE_GLYPHS[props.id]}
    />
  )
}
