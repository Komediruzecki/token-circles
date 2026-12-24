/** Danger Zone in Settings: what each delete does, the question before it, and what it says after. */
import { defineCopy, plural } from '../../../shared/i18n/copy'

const EN = {
  profilesNotRead: "Couldn't read the profiles in this browser. Try again.",
  selectedProfile: 'Selected Profile',
  nothingToReseed:
    'There are no example profiles to reseed, and none can come back: your own profiles have their names. Nothing changes.',
  // What a reseed would do: a line for each example, and for the ones it leaves.
  example: plural({
    one: '{name}, made {date}, {n} transaction',
    other: '{name}, made {date}, {n} transactions',
  }),
  exampleNoDate: plural({
    one: '{name}, date not recorded, {n} transaction',
    other: '{name}, date not recorded, {n} transactions',
  }),
  refills: plural({
    one: 'Deletes everything in it and fills it with fresh sample data:',
    other: 'Deletes everything in them and fills them with fresh sample data:',
  }),
  secondCopies: plural({
    one: 'Deletes this second copy of an example, with everything in it. Only "All example profiles" does this:',
    other:
      'Deletes these second copies of an example, with everything in them. Only "All example profiles" does this:',
  }),
  bringsBack: 'Brings back {names}.',
  staysOut: plural({
    one: '{names} stays out: one of your profiles has that name.',
    other: '{names} stay out: one of your profiles has that name.',
  }),
  leaves: plural({ one: 'Leaves {names} as it is.', other: 'Leaves {names} as they are.' }),
  keepsOwn: 'Keeps your own profiles as they are: {names}.',
  noneOfYours: 'You have no profiles of your own yet, so nothing of yours is touched.',
  cannotUndo: "This can't be undone.",
  notReseeded: "Couldn't reseed the demo data. Nothing changed. Try again.",
  nothingReseeded: 'There were no example profiles to reseed. Nothing changed.',
  oneReseeded: '{name} has fresh sample data',
  allReseeded: 'The example profiles have fresh sample data',
  failed: 'Failed to complete the operation',
  title: 'Danger Zone',
  profile: 'Profile',
  deleteAllSure: 'Delete all transactions for "{name}"?',
  allDeleted: 'All transactions deleted',
  deleting: 'Deleting...',
  deleteAllYes: 'Yes, Delete Transactions',
  deleteAll: 'Delete All Transactions',
  deleteAllMeans:
    'Permanently delete every transaction in the profile {name}. The next import brings imported rows back. Budgets, categories and accounts stay.',
  deleteTransactions: 'Delete Transactions',
  resetCategoriesSure: 'Reset all categories for "{name}"?',
  resetCategoriesWarning:
    'This will replace all categories with defaults. Custom categories will be lost. Food becomes Groceries and keeps its entries and budgets. A Groceries you already have becomes part of it, and budgets for the same period are added together.',
  categoriesReset: 'Categories reset to defaults',
  resetting: 'Resetting...',
  resetCategoriesYes: 'Yes, Reset Categories',
  resetCategories: 'Reset Categories',
  resetCategoriesMeans:
    'Remove your own categories and bring back the defaults for the profile {name}. Transactions will be preserved.',
  clearSure: 'Clear all data for "{name}"?',
  cleared: 'Profile data cleared',
  clearing: 'Clearing...',
  clearYes: 'Yes, Clear Profile Data',
  clear: 'Clear Profile Data',
  clearMeans:
    'Delete all transactions, budgets, loans, and categories for the profile {name}. The profile itself will be kept.',
  deleteProfileSure: 'Delete profile "{name}"?',
  deleteProfileYes: 'Yes, Delete Profile',
  deleteProfile: 'Delete Profile',
  deleteProfileMeans:
    'Permanently delete the profile {name} and all its data. You will be switched to another profile if one exists.',
  lastProfile: '(Cannot delete the last remaining profile)',
  reseedSure: 'Reseed demo data?',
  reseedKeepsYours:
    '"{name}" is your own profile, so this reseeds the example profiles and keeps yours.',
  whichExamples: 'Which example profiles to reseed',
  onlyThis: 'Only {name}',
  allExamples: 'All example profiles',
  reseeding: 'Reseeding...',
  reseedYes: 'Yes, Reseed Demo Data',
  reseed: 'Reseed Demo Data',
  reseedMeans:
    'Start the example profiles (Example Low, Mid and High Income) over with fresh sample data, one of them or all three. Profiles you made stay as they are.',
  resetAllSure: 'Are you absolutely sure?',
  resetAllYes: 'Yes, Delete Everything',
  resetAll: 'Reset All Data',
  resetAllMeans:
    'Permanently delete all transactions, budgets, goals, loans, bills, housing expenses, and accounts across all profiles. This action cannot be undone.',
} as const

export type DangerMessages = typeof EN
export const DANGER = /* @__PURE__ */ defineCopy('i18n:danger-zone', EN)
