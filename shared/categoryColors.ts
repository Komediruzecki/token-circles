/**
 * The colours of a category.
 *
 * Every category is drawn in the same ink until a person gives it a colour of its own. The row has held a
 * colour from the start, so the app has written ones there that nobody picked: the starter categories, the
 * ones an import makes, the ones that hold money lent or borrowed, and what the form stood on before it
 * offered "No color". Those are listed here and count as none. The ones a person can pick now are not among
 * them, so what is stored says by itself whose colour it is.
 *
 * Except for older picks: the form used to offer some of the same colours (seven of its eight until July
 * 2026, one grey blue after that). A row can't tell such a pick from one the app gave, so it counts as none
 * too. It is only drawn in the ink: what is stored stays.
 */
import { CATEGORY_COLOR } from './categoryColors.messages';
import { DEFAULT_CATEGORY_COLOR } from './categorySchema';

/** Five hues as light and as strong as each other, so any mix of them sits well together. */
export const CATEGORY_COLORS = (
  [
    ['rose', '#eb8d86'],
    ['amber', '#dd9b58'],
    ['sage', '#8bbb70'],
    ['blue', '#70b0f1'],
    ['violet', '#bc98e5'],
  ] as const
).map(([id, color]) => ({
  id,
  color,
  /** As it is called in the page's language. */
  get name() {
    return CATEGORY_COLOR.color(id);
  },
}));

/** Colours the app has given categories by itself (core/__tests__/categoryColour.test.ts reads them all). */
export const GIVEN_CATEGORY_COLORS: ReadonlySet<string> = new Set([
  DEFAULT_CATEGORY_COLOR,
  // The starter categories (worker/src/profileData.ts, frontend/src/core/storage/idb.ts).
  '#22c55e',
  '#16a34a',
  '#15803d',
  '#86efac',
  '#ef4444',
  '#f97316',
  '#84cc16',
  '#eab308',
  '#8b5cf6',
  '#ec4899',
  '#06b6d4',
  '#3b82f6',
  '#d946ef',
  '#14b8a6',
  '#f43f5e',
  // An import's new categories (worker/src/routes/imports.ts, the local import's importFlow.ts).
  '#f59e0b',
  '#0ea5e9',
  '#6366f1',
  '#a855f7',
  '#64748b',
  '#78716c',
  '#10b981',
  '#2563eb',
  '#7c3aed',
  '#c026d3',
  '#e11d48',
  // A budget line of what has no category (worker/src/routes/budgets.ts).
  '#9ca3af',
  // What the category form stood on, on the Categories page and in Bills, before "No color".
  '#6e9bff',
  '#7182a8',
]);
