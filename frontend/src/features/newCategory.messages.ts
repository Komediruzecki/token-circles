/** Making a category from another form's list of them. */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  notMade: "Couldn't add the category. Try again.",
} as const

export type NewCategoryMessages = typeof EN
export const CATEGORY = /* @__PURE__ */ defineCopy('i18n:newCategory', EN)
