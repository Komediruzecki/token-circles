/** The two menus a month long past is picked from (MonthMenus.tsx). */
import { defineCopy } from '../../../shared/i18n/copy'

const EN = {
  month: 'Month',
  year: 'Year',
} as const

export type MonthMenusMessages = typeof EN
export const MONTH_MENUS = /* @__PURE__ */ defineCopy('i18n:month-menus', EN)
