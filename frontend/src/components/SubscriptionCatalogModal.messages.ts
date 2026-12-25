/** What the subscription catalog is called (SubscriptionCatalogModal.tsx). */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  title: 'Subscription catalog',
} as const

export type CatalogMessages = typeof EN
export const CATALOG = /* @__PURE__ */ defineCopy('i18n:subscription-catalog', EN)
