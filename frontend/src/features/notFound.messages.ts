/** An address the app has no page for. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  title: 'Page not found',
  about: "The page you're looking for has drifted out of orbit.",
  toDashboard: 'Back to Dashboard',
  back: 'Go back',
} as const

export type NotFoundMessages = typeof EN
export const NOT_FOUND = /* @__PURE__ */ defineCopy('i18n:notFound', EN)
