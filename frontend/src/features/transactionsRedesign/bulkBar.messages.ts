/** The bar under the list while entries are selected (BulkBar.tsx), its menu and its dialogs. */
import { defineCopy, plural, select } from '../../../../shared/i18n/copy'

const EN = {
  region: 'Selected transactions',
  selected: plural({ one: '{n} selected', other: '{n} selected' }),
  clear: 'Clear the selection',
  category: 'Category',
  tag: 'Tag',
  /** The three dots, for a screen reader. */
  more: 'More for the selected transactions',
  type: 'Change type',
  loanPayment: 'This is a loan payment',
  /** Between people, in Who owes whom: not a payment to a bank. */
  lent: 'Lent or borrowed',
  reconcile: 'Mark as reconciled',
  delete: 'Delete',

  // Its dialogs. `{count}` is the number in bold.
  applyTo: plural({
    one: 'Apply to {count} selected entry.',
    other: 'Apply to {count} selected entries.',
  }),
  apply: 'Apply',

  changeCategory: 'Change category',
  newCategory: 'New category',
  loadingCategories: 'Loading categories...',
  categoriesNotLoaded: "Your categories didn't load.",
  selectCategory: 'Select category...',
  /** A pick of its own: it takes the category off. */
  noCategory: 'No category',

  newType: 'New type',
  selectType: 'Select type...',
  kind: select({ income: 'Income', expense: 'Expense' }),

  tagTitle: 'Tag transactions',
  tagsTo: plural({
    one: 'Add tags to {count} selected entry.',
    other: 'Add tags to {count} selected entries.',
  }),
  tagsFrom: plural({
    one: 'Remove tags from {count} selected entry.',
    other: 'Remove tags from {count} selected entries.',
  }),
  tagAction: 'Tag action',
  add: 'Add',
  remove: 'Remove',
  tags: 'Tags',
  noTags: 'No tags yet. Create one below.',
  loadingTags: 'Loading tags...',
  tagsNotLoaded: "Your tags didn't load.",
  createTag: 'Create a new tag...',
  newTagName: 'New tag name',
  create: 'Create',
  applying: 'Applying...',
  addTags: 'Add tags',
  removeTags: 'Remove tags',

  lentAbout: plural({
    one: 'Move {count} selected entry into your loan category, keep it out of totals and charts, and track it in Who owes whom.',
    other:
      'Move {count} selected entries into your loan category, keep them out of totals and charts, and track them in Who owes whom.',
  }),
  person: 'Person',
  notNamed: 'Not named yet',
  newPerson: '+ New person...',
  newPersonName: 'New person name',
  typePerson: 'Or type a person name',
  personExample: 'e.g. Ana',
  role: 'Role',
  roleByDate: 'Assign automatically by date',
  roleOf: select({ lent: 'Lent', borrowed: 'Borrowed', repaid: 'Repaid' }),
  saving: 'Saving...',
  markAsLoan: 'Mark as a loan',
} as const

export type BulkBarMessages = typeof EN
export const BULK = /* @__PURE__ */ defineCopy('i18n:bulk-bar', EN)
