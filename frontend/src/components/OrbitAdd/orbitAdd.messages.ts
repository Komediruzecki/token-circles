/** The add button at the bottom right, and what a tour says about it (OrbitAdd.tsx, orbitAddTour.ts). */
import { defineCopy } from '../../../../shared/i18n/copy'

const EN = {
  add: 'Add',
  /** {add} is what the add is called in the menu: "Add bill". */
  tourMenu: 'Press the add button at the bottom right, then {add}.',
  tourAlone: 'Press the add button at the bottom right. It opens the quick entry.',
} as const

export type OrbitAddMessages = typeof EN
export const ADD_BUTTON = /* @__PURE__ */ defineCopy('i18n:orbitAdd', EN)
