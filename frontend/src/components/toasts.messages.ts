/** The corner where notices come up. What a notice says belongs to the screen that says it. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  region: 'Notifications',
  dismiss: 'Dismiss notification',
} as const

export type ToastsMessages = typeof EN
export const TOASTS = /* @__PURE__ */ defineCopy('i18n:toasts', EN)
