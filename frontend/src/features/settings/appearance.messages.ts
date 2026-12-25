/** Settings, General, Appearance. */
import { defineCopy } from '../../../../shared/i18n/copy'

const EN = {
  title: 'Appearance',
  theme: 'Theme',
  dark: 'Dark',
  dusk: 'Dusk',
  patina: 'Patina',
  light: 'Patina light',
  device: 'Match device',
  periodBar: 'Keep the period bar in view',
  periodBarInfo:
    'Pins the month control to the top while a page scrolls, so you can change period without scrolling back up.',
  aboutPeriodBar: 'About Keep the period bar in view',
  singleKeys: 'Single-key shortcuts',
  singleKeysInfo:
    'N presses the add button, T adds a transaction and ? lists the shortcuts. Turn them off if you use speech input or keys get pressed by accident.',
  aboutSingleKeys: 'About Single-key shortcuts',
} as const

export type AppearanceMessages = typeof EN
export const APPEARANCE = /* @__PURE__ */ defineCopy('i18n:settings-appearance', EN)
