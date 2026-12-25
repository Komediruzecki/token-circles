/**
 * The colors to pick from for a category or a tag: the five of shared/categoryColors.ts, and before them
 * the one it has, when that is another (picked before these were). Each is shown as the app draws it.
 */
import { CATEGORY_COLORS } from '../../../shared/categoryColors'
import { tagColour } from '../core/categoryColour'
import { COLORS } from './colorChoices.messages'
import type { Choice } from '../components/lineForm'

/** `own` is the color stored for it as it was opened, or null when that is none of its own. */
export function colorChoices(own: string | null): Choice[] {
  const offered = CATEGORY_COLORS.map(({ name, color }) => ({
    value: color as string,
    label: COLORS.color(name),
    dot: tagColour(color),
  }))
  const now = own?.toLowerCase()
  return now === undefined || offered.some(({ value }) => value === now)
    ? offered
    : [{ value: now, label: COLORS.itHas, dot: tagColour(now) }, ...offered]
}
