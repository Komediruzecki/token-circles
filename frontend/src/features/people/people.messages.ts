/** Who owes whom (PeoplePage.tsx): the list, "Not named yet", and the dialogs. An open person's row is in personPanel.messages.ts. */
import { defineCopy, plural } from '../../../../shared/i18n/copy'

const EN = {
  title: 'Who owes whom',
  didNotLoad: "Couldn't load Who owes whom. Try again.",
  retry: 'Retry',

  // With nobody on the list.
  empty: 'Nobody owes anybody yet',
  emptyLead:
    'Add the people you lend money to or borrow from. Each loan and repayment stays out of your spending and budgets.',
  reviewCategories: 'Review categories',

  // The lists.
  openBalances: 'Open balances',
  open: 'Open',
  openCount: plural({
    one: '{n} person with an open balance',
    other: '{n} people with an open balance',
  }),
  settledCount: 'Settled ({n})',
  show: 'Show',
  hide: 'Hide',

  // A person's row. {date} is a day: 3 Dec, or 1 Dec 2026 for the household.
  rowHint: 'Shows the balance over time and every row',
  household: 'Household',
  householdNamed: 'Household: {name}',
  notes: plural({ one: '{n} note to check', other: '{n} notes to check' }),
  noRows: 'No rows yet',
  last: 'Last {date}',
  settled: 'Settled',
  owesYou: 'Owes you {amount}',
  youOwe: 'You owe {amount}',
  editNamed: 'Edit {name}',
  lend: 'Lend',
  lendTo: 'Lend to {name}',
  borrow: 'Borrow',
  borrowFrom: 'Borrow from {name}',
  accountFirst: 'Add an account first',

  // Other profiles of the household.
  householdProfiles: 'Household profiles',
  householdTransfers: 'Household transfers',
  householdAbout: 'About household transfers',
  householdInfo:
    'Cross-profile transfers with other profiles in your household. Link one to a person to combine them with one-sided loan rows.',
  manageInSettings: 'Manage in Settings',
  householdProfile: 'Household profile',
  transfers: plural({ one: '{n} transfer', other: '{n} transfers' }),
  linkToPerson: 'Link to a person',

  // "Not named yet": the loan rows that name nobody.
  unnamedHint: 'Shows the loan rows that name nobody, to assign each to a person',
  unnamedRows: 'Loan rows that name nobody',
  unnamedLead: 'Loan rows with no person named.',
  loanRows: plural({ one: '{n} loan row', other: '{n} loan rows' }),
  // In the place of a row's description. In its button's name too: "Select {row}".
  loanRow: 'Loan row',
  owedToYou: 'Owed to you {amount}',
  loadingUnnamed: 'Loading the loan rows',
  unnamedDidNotLoad: 'These rows did not load. Try again in a moment.',
  selected: plural({ one: '{n} selected', other: '{n} selected' }),
  selectAll: 'Select all',
  select: 'Select {row}',
  assignSelected: 'Assign selected',
  assignPerson: 'Assign a person',
  assignRow: 'Assign {row} to a person',
  newPerson: 'New person',
  newPersonFor: 'Add a new person for {row}',

  // The dialog that assigns rows.
  assignTo: plural({
    one: 'Assign {n} loan row to a person.',
    other: 'Assign {n} loan rows to a person.',
  }),
  assignToNew: plural({
    one: 'Add a person and assign this loan row to them.',
    other: 'Add a person and assign these {n} loan rows to them.',
  }),
  person: 'Person',
  newPersonChoice: '+ New person...',
  theirName: 'Their name',
  theirNameNeeded: "Enter the person's name.",
  personNeeded: "Choose a person, or enter a new person's name.",
  assign: 'Assign',
  addAndAssign: 'Add and assign',
  assigning: 'Assigning...',
  assigned: plural({
    one: 'Assigned {n} loan row to {name}.',
    other: 'Assigned {n} loan rows to {name}.',
  }),
  updated: plural({ one: 'Updated {n} loan row.', other: 'Updated {n} loan rows.' }),
  notAssigned: "Couldn't assign these rows. Try again.",

  // The dialog of a person.
  addPerson: 'Add person',
  editPerson: 'Edit person',
  name: 'Name',
  nameExample: 'e.g. Ana',
  note: 'Note (optional)',
  noteExample: 'Optional reminder or context',
  linkedProfile: 'Link to household profile (optional)',
  linkedProfileInfo: 'Linking combines cross-profile transfers with this profile into one balance.',
  notLinked: 'Not linked',
  saveChanges: 'Save changes',
  saving: 'Saving...',
  personChanged: 'Saved changes to {name}.',
  personAdded: 'Added {name}.',
  personNotSaved: "Couldn't save this person. Try again.",

  // Deleting one.
  deleteTitle: 'Delete {name}?',
  deleteQuestion:
    'Remove {name} from Who owes whom? People who still have loan rows cannot be deleted until those rows are moved or merged.',
  delete: 'Delete',
  deleted: 'Removed {name}.',
  notDeleted: 'This person still has loan rows. Move or merge those rows first.',

  // Merging one into another.
  mergeTitle: 'Merge {name} into...',
  mergeLead: 'All loan rows for {name} will move to the chosen person, and {name} will be removed.',
  mergeKeep: 'Keep this person',
  merge: 'Merge',
  merging: 'Merging...',
  merged: 'Merged {name} into {other}.',
  mergedChosen: 'Merged {name} into the chosen person.',
  notMerged: "Couldn't merge these people. Try again.",

  // Recording money lent, borrowed or repaid.
  recordLoan: 'Record money with {name}',
  recordRepayment: 'Record a repayment with {name}',
  direction: 'Direction',
  youLent: 'You lent money',
  youBorrowed: 'You borrowed money',
  youRepaid: 'You repaid them',
  theyRepaid: 'They repaid you',
  amount: 'Amount',
  currency: 'Currency',
  date: 'Date',
  account: 'Account',
  description: 'Description',
  // What the description says until it is typed over. It is saved with the entry.
  loanTo: 'Loan to {name}',
  borrowedFrom: 'Borrowed from {name}',
  repaymentTo: 'Repayment to {name}',
  repaymentFrom: 'Repayment from {name}',
  amountNeeded: 'Enter an amount greater than 0.',
  accountNeeded: 'Choose an account.',
  dateNeeded: 'Enter a date.',
  loanRecorded: 'Recorded loan row with {name}.',
  repaymentRecorded: 'Recorded repayment with {name}.',
  notRecorded: "Couldn't save this entry. Try again.",
} as const

export type PeopleMessages = typeof EN
export const PEOPLE = /* @__PURE__ */ defineCopy('i18n:people', EN)
