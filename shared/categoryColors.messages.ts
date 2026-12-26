/** What the colours a category can have are called (categoryColors.ts). */
import { defineCopy, select } from './i18n/copy';

const EN = {
  none: 'No color',
  color: select({ rose: 'Rose', amber: 'Amber', sage: 'Sage', blue: 'Blue', violet: 'Violet' }),
} as const;

export type CategoryColorsMessages = typeof EN;
export const CATEGORY_COLOR = /* @__PURE__ */ defineCopy('i18n:category-colors', EN);
