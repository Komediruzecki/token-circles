/** Dashboard's Getting started card (GettingStarted.tsx). Its steps are in shared/orientation.messages.ts. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  title: 'Getting started',
  hide: 'Hide',
} as const

export type GettingStartedMessages = typeof EN
export const GETTING_STARTED = /* @__PURE__ */ defineCopy('i18n:getting-started', EN)
