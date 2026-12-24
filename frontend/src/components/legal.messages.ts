/** The links to the legal pages. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  legal: 'Legal',
  privacy: 'Privacy',
  terms: 'Terms',
} as const

export type LegalMessages = typeof EN
export const LEGAL = /* @__PURE__ */ defineCopy('i18n:legal', EN)
