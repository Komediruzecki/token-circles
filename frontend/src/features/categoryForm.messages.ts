/** What saving a category says (categoryForm.ts). */
import { defineCopy, plural } from '../../../shared/i18n/copy'

const EN = {
  added: 'Added "{name}" to your categories.',
  saved: 'Saved your changes to "{name}".',
  // One an older version stored with a name of nothing but spaces.
  savedUnnamed: 'Saved your changes.',
  failure: "Couldn't save the category. Try again.",
  // Before a save turns off "Holds money lent or borrowed": {n} rows name a person.
  loansOffCounts: plural({
    one: 'Turning this off clears the person on 1 loan row. It counts in your totals again.',
    other: 'Turning this off clears the person on {n} loan rows. They count in your totals again.',
  }),
  loansOffStays: plural({
    one: 'Turning this off clears the person on 1 loan row. It leaves Who owes whom and stays out of your totals.',
    other:
      'Turning this off clears the person on {n} loan rows. They leave Who owes whom and stay out of your totals.',
  }),
  turnOff: 'Turn off',
} as const

export type CategoryFormMessages = typeof EN
export const CATEGORY_FORM = /* @__PURE__ */ defineCopy('i18n:categoryForm', EN)
