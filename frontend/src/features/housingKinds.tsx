/** The kinds of housing expense, each with its icon: on the page's cards and in the form that adds one. */
import { HOUSING_TYPES } from '../../../shared/housingSchema'
import { categoryIconDef } from '../components/CategoryIcon'
import { HOUSING_DIALOG } from './housingDialog.messages'
import type { JSX } from 'solid-js'
import type { HousingType } from '../../../shared/housingSchema'

const PATHS: Record<HousingType, string> = {
  rent: 'M21 2l-2 2m-7.6 7.6a5.5 5.5 0 11-7.8 7.8 5.5 5.5 0 017.8-7.8zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4',
  mortgage: categoryIconDef('', 'home').path,
  hoa: 'M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16M3 21h18M9 7h1M14 7h1M9 11h1M14 11h1M10 21v-5a1 1 0 011-1h2a1 1 0 011 1v5',
  property_tax: categoryIconDef('', 'file-text').path,
  insurance: categoryIconDef('', 'shield').path,
  other: categoryIconDef('', 'more-horizontal').path,
}

/** The kind a stored row is: one no version knows reads as "Other". */
const known = (type: string): HousingType =>
  (HOUSING_TYPES as readonly string[]).includes(type) ? (type as HousingType) : 'other'

export const housingKind = (type: string): string => HOUSING_DIALOG.kind(known(type))

export function HousingMark(props: { type: string; size?: number }): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      width={props.size ?? 20}
      height={props.size ?? 20}
      fill="none"
      stroke="currentColor"
      stroke-width="1.75"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[known(props.type)]} />
    </svg>
  )
}
