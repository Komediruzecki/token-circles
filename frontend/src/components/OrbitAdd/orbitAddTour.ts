/**
 * The guided tours with the add button drawn (brand redesign, behind core/redesignGate.ts). Seven
 * steps point at the add button in a page header, and with the gate open no header has one: the
 * page's adds are in the add button at the bottom right. While it is drawn, OrbitAdd has the tours
 * read those steps through `addButtonStep` (core/spotlightStore.ts, provideRestep): each points at
 * the button and says what to press there.
 *
 * In the fan's chunk, so a build whose gate stays closed carries none of it in its entry.
 */
import { pageAddSpecs } from '../../core/pageAdds'
import type { SpotlightStep } from '../../core/spotlightStore'
import type { PageName } from '../../types/models'

/** The anchors of the header add buttons a tour step points at. */
export const HEADER_ADD_ANCHORS: readonly string[] = [
  'transactions-add',
  'accounts-add',
  'goals-add',
  'loans-add',
  'bills-add',
  'categories-add',
  'retirement-add',
]

/** The add button's anchor (OrbitAdd.tsx). */
export const ADD_BUTTON_TARGET = '[data-tour="orbit-add"]'

const ANCHOR = /^\[data-tour="([a-z0-9-]+)"\]$/

/**
 * What to press for `page`'s main add: the button, then the page's first chip. A page without
 * adds of its own has no fan, and the button opens the quick entry.
 */
export function addButtonHint(page: PageName): string {
  const main = pageAddSpecs(page)[0]
  if (!main) return 'Press the add button at the bottom right. It opens the quick entry.'
  return `Press the add button at the bottom right, then ${main.label}.`
}

/** `step` as it reads with the add button drawn. Any step but the seven is returned as it is. */
export function addButtonStep(step: SpotlightStep): SpotlightStep {
  const anchor = ANCHOR.exec(step.targetSelector)?.[1]
  if (!anchor || !HEADER_ADD_ANCHORS.includes(anchor) || !step.requiredPage) return step
  return {
    ...step,
    targetSelector: ADD_BUTTON_TARGET,
    // The button sits at the bottom right: the tip goes above it.
    placement: 'top',
    description: addButtonHint(step.requiredPage as PageName),
  }
}
