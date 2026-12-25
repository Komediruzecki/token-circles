/**
 * Why a goal, a budget, a tag, a category, a holding, a housing payment, a bill, an account, a recurring
 * rule, a transaction, a forgiven loan or a remembered payee is refused: each sentence in English, and
 * none kept in the language it was first read in. Both runtimes run these rules. Which bodies they take
 * is held by the test of each (goalSchema.test.ts and so on).
 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  ACCOUNT_MESSAGES,
  checkAccountCreate,
  checkAccountEdit,
  importedAccountTypeError,
} from '../../../../shared/accountSchema'
import { BILL_MESSAGES, checkBillCreate, checkBillEdit } from '../../../../shared/billSchema'
import {
  BUDGET_MESSAGES,
  checkAllocation,
  checkBudgetCreate,
  checkBudgetMonth,
  checkRollover,
} from '../../../../shared/budgetSchema'
import {
  CATEGORY_MAPPING_MESSAGES,
  checkApplyMappings,
  checkAutoMap,
  checkCategoryMapping,
  foreignMappingCategory,
} from '../../../../shared/categoryMappingSchema'
import {
  CATEGORY_MESSAGES,
  categoryNameTaken,
  checkCategoryCreate,
} from '../../../../shared/categorySchema'
import { checkContribution, checkGoalCreate, GOAL_MESSAGES } from '../../../../shared/goalSchema'
import { checkHoldingCreate, HOLDING_MESSAGES } from '../../../../shared/holdingSchema'
import {
  checkHousingCreate,
  HOUSING_MESSAGES,
  housingDayMissing,
} from '../../../../shared/housingSchema'
import {
  checkForgive,
  FORGIVE_MESSAGES,
  forgiveRowEditProblems,
} from '../../../../shared/peopleForgive'
import {
  checkRecurringCreate,
  checkRecurringEdit,
  RECURRING_MESSAGES,
} from '../../../../shared/recurringSchema'
import {
  checkRememberedCreate,
  checkRememberedEdit,
  checkRememberedPreview,
  checkTeachBody,
  REMEMBERED_MESSAGES,
} from '../../../../shared/rememberedSchema'
import {
  checkTagCreate,
  readTagIds,
  TAG_MESSAGES,
  tagNameTaken,
} from '../../../../shared/tagSchema'
import {
  checkTransactionCreate,
  checkTransactionEdit,
  TRANSACTION_MESSAGES,
} from '../../../../shared/transactionSchema'
import { unmovedTexts } from '../../__tests__/unmovedTexts'
import { openLanguage } from '../language'
import type { Checked } from '../../../../shared/refusal'

type Values = Readonly<Record<string, readonly unknown[]>>
/** The first word on each value of each field, sent with the rest of a body that passes. */
const each = (check: (body: object) => Checked<unknown>, values: Values): string[] =>
  Object.entries(values).flatMap(([field, sent]) =>
    sent.map((value) => {
      const checked = check({ [field]: value })
      return checked.ok
        ? `${field}: not refused`
        : `${field}: ${checked.fields[field] ?? 'no word'}`
    })
  )
const words = (fields: object): string[] =>
  Object.entries(fields).map(([field, text]) => `${field}: ${String(text)}`)
const refused = (checked: Checked<unknown>): string[] => (checked.ok ? [] : words(checked.fields))

const LONG = 'x'.repeat(200)
const TODAY = { today: '2026-12-15' }
/** What is wrong with an amount: none, no number, too little, too many decimals, too much. */
const AMOUNTS = ['', 'much', -1, 1.005, 1e12]

const goal = () => [
  ...each((body) => checkGoalCreate({ name: 'Bike', target_amount: 500, ...body }, TODAY), {
    name: ['', LONG],
    target_amount: AMOUNTS,
    current_amount: AMOUNTS.slice(1),
    monthly_contribution: AMOUNTS.slice(1),
    deadline: ['2026-02-30'],
    category_id: ['x'],
    tracking_start_date: ['soon'],
    notes: [5],
  }),
  ...each(checkContribution, { amount: AMOUNTS }),
]
const budget = () => [
  ...each(
    (body) =>
      checkBudgetCreate({ category_id: 1, amount: 50, ...body }, { monthStart: '2026-12-01' }),
    {
      category_id: [''],
      amount: AMOUNTS,
      period: ['daily'],
      start_date: ['2026-02-30'],
      end_date: ['2026-02-30', '2026-11-01'],
      rollover_enabled: ['perhaps'],
    }
  ),
  ...each((body) => checkAllocation({ category_id: 1, amount: 50, ...body }), { amount: AMOUNTS }),
  ...refused(checkBudgetMonth('12/2026', '2026-12')),
  ...each(checkRollover, {
    rollover_enabled: ['perhaps', undefined],
    rollover_amount: ['much'],
    rollover_used: ['much'],
  }),
]
const tag = () => [
  ...each((body) => checkTagCreate({ name: 'Trip', ...body }, '#112233'), {
    name: ['', LONG],
    color: ['red'],
  }),
  ...words(tagNameTaken(' Trip ')),
  ...refused(readTagIds('all')),
  ...refused(readTagIds(['x'])),
  ...words({ notFound: TAG_MESSAGES.notFound }),
]
const category = () => [
  ...each((body) => checkCategoryCreate({ name: 'Books', ...body }), {
    name: ['', LONG],
    type: ['other'],
    icon: [5],
    color: ['red'],
    parent_id: ['x'],
    tax_deductible: ['perhaps'],
    exclude_from_totals: ['perhaps'],
    holds_loans: ['perhaps'],
    kind: ['nothing'],
    essential: ['perhaps'],
  }),
  ...refused(checkCategoryCreate({ name: 'Pay', type: 'income', kind: 'housing', essential: 1 })),
  ...refused(checkCategoryCreate({ name: 'Moved', type: 'transfer', holds_loans: true })),
  ...refused(checkCategoryCreate({ name: 'Lent', holds_loans: true, exclude_from_totals: false })),
  ...words(categoryNameTaken(' Gym ')),
]
const holding = () => [
  ...each(
    (body) =>
      checkHoldingCreate({
        ...{ ticker: 'TEST', shares: 2, purchase_price: 10, purchase_date: '2026-02-10' },
        ...body,
      }),
    {
      ticker: ['', LONG],
      shares: ['', 'many', 0, 1e12],
      purchase_price: ['', 'much', 0, 1e12],
      purchase_date: ['', '2026-02-30'],
      notes: [5],
    }
  ),
  ...words({ notFound: HOLDING_MESSAGES.notFound }),
]
const housing = () => [
  ...each(
    (body) =>
      checkHousingCreate({ property_name: 'Flat', monthly_amount: 800, ...body }, { month: 4 }),
    {
      property_name: ['', LONG],
      type: ['castle'],
      monthly_amount: AMOUNTS,
      due_month: [13],
      due_day: [32, 31],
      autopay: ['perhaps'],
      notes: [5],
    }
  ),
  ...[30, 31].map((day) => `february: ${String(housingDayMissing(2, day))}`),
  ...words({ notFound: HOUSING_MESSAGES.notFound }),
]
const bill = () => [
  ...each(
    (body) => checkBillCreate({ name: 'Power', amount: 40, due_date: '2026-12-20', ...body }),
    {
      name: ['', LONG],
      amount: AMOUNTS,
      due_date: ['', '2026-02-30'],
      frequency: ['daily'],
      day_of_month: ['x', 32],
      category_id: ['x'],
      account_id: ['x'],
      type: ['other'],
      autopay: ['perhaps'],
      notes: [5],
      payee_pattern: [5, LONG],
      amount_min: ['much', 1.005, 1e12],
      amount_max: ['much', 1.005, 1e12],
      loan_id: ['x'],
    }
  ),
  ...refused(checkBillEdit({ is_active: 'perhaps' }, { name: 'Power' })),
  ...refused(checkBillEdit({ amount_min: 40 }, { name: 'Power' })),
  ...refused(checkBillEdit({ amount_min: 60, amount_max: 40 }, { name: 'Power' })),
  ...words({ loanTaken: BILL_MESSAGES.loanTaken }),
]
const account = () => [
  ...each((body) => checkAccountCreate({ name: 'Main', ...body }), {
    name: ['', LONG],
    type: ['other'],
    bank_name: [5],
    balance: ['much'],
    starting_balance: ['much'],
    starting_date: ['2026-02-30'],
    currency: ['euros'],
    notes: [5],
    credit_limit: [-1],
    credit_rate: [101],
    in_net_worth: ['perhaps'],
  }),
  ...refused(
    checkAccountCreate({ name: 'Jar', type: 'savings', credit_limit: 100, credit_rate: 5 })
  ),
  ...refused(checkAccountCreate({ name: 'Flat', type: 'property' })),
  ...refused(checkAccountEdit({ type: 'savings', credit_limit: 100 }, { name: 'M', type: 'giro' })),
  importedAccountTypeError('Vault'),
  ...words({ inUse: ACCOUNT_MESSAGES.inUse }),
]
const RULE = { description: 'Rent', amount: 800, next_date: '2026-12-20' }
const recurring = () => [
  ...each((body) => checkRecurringCreate({ ...RULE, ...body }), {
    description: [''],
    amount: AMOUNTS,
    type: ['other'],
    frequency: ['often'],
    day_of_month: ['x', 32],
    next_date: ['', '2026-02-30'],
    category_id: ['x'],
    account_id: ['x'],
    transfer_account_id: ['x'],
    notes: [5],
  }),
  ...refused(checkRecurringEdit({ active: 'perhaps' }, RULE)),
  ...refused(checkRecurringCreate({ ...RULE, type: 'transfer' })),
  ...refused(
    checkRecurringCreate({ ...RULE, type: 'transfer', account_id: 3, transfer_account_id: 3 })
  ),
  ...words({
    notFound: RECURRING_MESSAGES.notFound,
    populated: RECURRING_MESSAGES.populated,
    unreadableNextDate: RECURRING_MESSAGES.unreadableNextDate,
  }),
]
const DEFAULTS = { ...TODAY, currency: 'EUR' }
const transaction = () => [
  ...each((body) => checkTransactionCreate({ type: 'expense', amount: 5, ...body }, DEFAULTS), {
    type: ['other'],
    amount: AMOUNTS,
    amount_local: [0],
    exchange_rate: [0],
    date: ['2026-02-30'],
    currency: ['euros'],
    category_id: ['x'],
    account_id: ['x'],
    transfer_account_id: ['x'],
    description: [5],
    beneficiary: [5],
    payor: [5],
    notes: [5],
    means_of_payment: [5],
    person_id: ['x'],
    loan_role: ['gave'],
  }),
  ...refused(
    checkTransactionEdit({ reconciled: 'perhaps' }, { type: 'expense', amount: 5 }, DEFAULTS)
  ),
  ...refused(checkTransactionCreate({ type: 'transfer', amount: 5 }, DEFAULTS)),
  ...refused(
    checkTransactionCreate(
      { type: 'transfer', amount: 5, account_id: 3, transfer_account_id: 3 },
      DEFAULTS
    )
  ),
]
const forgiveCtx = {
  ...TODAY,
  balances: [],
  categoryOf: () => null,
}
const forgive = () => [
  ...refused(checkForgive({ date: '2026-02-30' }, forgiveCtx)),
  ...refused(checkForgive({ currency: 'chf' }, forgiveCtx)),
  ...words(
    forgiveRowEditProblems({
      ...{ forgivesPersonId: 1, type: 'income', categoryHoldsLoans: true, accountId: 2 },
    })
  ),
]
const remembered = () => [
  ...refused(checkRememberedCreate({})),
  ...refused(checkRememberedCreate({ match: 'word', text: '', direction: 'out', category_id: 1 })),
  ...refused(checkRememberedCreate({ match: 'payee', text: '', direction: 'out', category_id: 1 })),
  ...refused(
    checkRememberedCreate({ match: 'word', text: 'bakery', direction: 'out', action: 'ask' })
  ),
  ...refused(
    checkRememberedCreate({ match: 'payee', text: 'Bakery', direction: 'out', action: 'guess' })
  ),
  ...refused(
    checkRememberedCreate({
      ...{ match: 'word', text: 'bakery', direction: 'out', category_id: 1, stopped: 5 },
    })
  ),
  ...refused(checkRememberedEdit({})),
  ...refused(checkRememberedPreview({})),
  ...refused(checkTeachBody({})),
]
const mapping = () => [
  ...refused(checkCategoryMapping({ confidence: 2 })),
  ...refused(checkApplyMappings({})),
  ...refused(checkApplyMappings({ mappings: [{ pattern: true }] })),
  ...words(foreignMappingCategory(1)),
  ...refused(checkAutoMap({ transaction_ids: 'all', description: 5 })),
]

const CHECKS = {
  goal: [goal, GOAL_MESSAGES],
  budget: [budget, BUDGET_MESSAGES],
  tag: [tag, TAG_MESSAGES],
  category: [category, CATEGORY_MESSAGES],
  holding: [holding, HOLDING_MESSAGES],
  housing: [housing, HOUSING_MESSAGES],
  bill: [bill, BILL_MESSAGES],
  account: [account, ACCOUNT_MESSAGES],
  recurring: [recurring, RECURRING_MESSAGES],
  transaction: [transaction, TRANSACTION_MESSAGES],
  forgive: [forgive, FORGIVE_MESSAGES],
  remembered: [remembered, REMEMBERED_MESSAGES],
  mapping: [mapping, CATEGORY_MAPPING_MESSAGES],
} as const

afterEach(() => openLanguage('en'))

describe('why a form or the API is refused', () => {
  it('a goal', () => {
    expect(goal()).toMatchInlineSnapshot(`
      [
        "name: Give the goal a name.",
        "name: Keep the name to 100 characters or fewer.",
        "target_amount: Enter the amount you want to save.",
        "target_amount: Enter the target as a number, like 5000.",
        "target_amount: Enter a target more than zero.",
        "target_amount: Use at most two decimal places, like 250.50.",
        "target_amount: Enter an amount below one trillion.",
        "current_amount: Enter what you have saved as a number of zero or more, like 250.00.",
        "current_amount: Enter what you have saved as a number of zero or more, like 250.00.",
        "current_amount: Use at most two decimal places, like 250.50.",
        "current_amount: Enter an amount below one trillion.",
        "monthly_contribution: Enter the monthly amount as a number of zero or more, like 200, or leave it blank.",
        "monthly_contribution: Enter the monthly amount as a number of zero or more, like 200, or leave it blank.",
        "monthly_contribution: Use at most two decimal places, like 250.50.",
        "monthly_contribution: Enter an amount below one trillion.",
        "deadline: Enter a real date, written like 2026-12-31, or leave it blank.",
        "category_id: Choose a category from the list, or leave it blank.",
        "tracking_start_date: Enter a real date, written like 2026-03-01, or leave it blank.",
        "notes: Write the notes as text.",
        "amount: Enter the amount to add.",
        "amount: Enter the amount as a number, like 50.00.",
        "amount: Enter an amount more than zero.",
        "amount: Use at most two decimal places, like 250.50.",
        "amount: Enter an amount below one trillion.",
      ]
    `)
  })
  it('a budget', () => {
    expect(budget()).toMatchInlineSnapshot(`
      [
        "category_id: Choose the category this budget is for.",
        "amount: Enter the budget amount.",
        "amount: Enter the amount as a number, like 250.00.",
        "amount: Enter an amount of zero or more.",
        "amount: Use at most two decimal places, like 250.50.",
        "amount: Enter an amount below one trillion.",
        "period: Choose Monthly, Weekly or Yearly.",
        "start_date: Enter a real date, written like 2026-03-01.",
        "end_date: Enter an end date on or after the start date, or leave it blank.",
        "end_date: Enter an end date on or after the start date, or leave it blank.",
        "rollover_enabled: Turn rollover on or off.",
        "amount: Enter the budget amount.",
        "amount: Enter the amount as a number, like 250.00.",
        "amount: Enter an amount of zero or more.",
        "amount: Use at most two decimal places, like 250.50.",
        "amount: Enter an amount below one trillion.",
        "month: Choose a month, written like 2026-03.",
        "rollover_enabled: Turn rollover on or off.",
        "rollover_enabled: Turn rollover on or off, or give its amount.",
        "rollover_amount: Enter the rollover amount as a number, like 25.00.",
        "rollover_used: Enter the rollover used as a number of zero or more, like 25.00.",
      ]
    `)
  })
  it('a tag', () => {
    expect(tag()).toMatchInlineSnapshot(`
      [
        "name: Give the tag a name.",
        "name: Keep the name to 50 characters or fewer.",
        "color: That color can't be used. Pick another one.",
        "name: You already have a tag called "Trip". Choose another name.",
        "tagIds: Choose tags from this profile's list.",
        "tagIds: Choose tags from this profile's list.",
        "notFound: Tag not found",
      ]
    `)
  })
  it('a category', () => {
    expect(category()).toMatchInlineSnapshot(`
      [
        "name: Give the category a name.",
        "name: Keep the name to 100 characters or fewer.",
        "type: Choose Expense or Income.",
        "icon: Type an icon name, like utensils, or leave it blank.",
        "color: That color can't be used. Pick another one.",
        "parent_id: Choose a parent category from the list, or leave it empty.",
        "tax_deductible: Set tax deductible to true or false.",
        "exclude_from_totals: Set exclude from totals to true or false.",
        "holds_loans: Set holds loans to true or false.",
        "kind: Choose a kind from the list, or leave it empty.",
        "essential: Set needed every month to true or false, or leave it empty for the kind to decide.",
        "kind: Only an expense category takes a kind.",
        "essential: Only an expense category can be needed every month.",
        "holds_loans: Only an expense or income category can hold loans.",
        "exclude_from_totals: A loan category must stay excluded from totals and charts.",
        "name: You already have a category called "Gym". Choose another name.",
      ]
    `)
  })
  it('a holding', () => {
    expect(holding()).toMatchInlineSnapshot(`
      [
        "ticker: Enter the ticker symbol.",
        "ticker: Keep the ticker to 20 characters or fewer.",
        "shares: Enter the number of shares.",
        "shares: Enter the shares as a number, like 10 or 2.5.",
        "shares: Enter more than zero shares.",
        "shares: Enter fewer than one trillion shares.",
        "purchase_price: Enter the price you paid per share.",
        "purchase_price: Enter the price as a number, like 101.25.",
        "purchase_price: Enter a price more than zero.",
        "purchase_price: Enter a price below one trillion.",
        "purchase_date: Choose the date you bought the shares.",
        "purchase_date: Enter a real date, written like 2026-02-10.",
        "notes: Write the notes as text.",
        "notFound: Holding not found",
      ]
    `)
  })
  it('a housing payment', () => {
    expect(housing()).toMatchInlineSnapshot(`
      [
        "property_name: Name the property or the payment.",
        "property_name: Keep the name to 100 characters or fewer.",
        "type: Choose Rent, Mortgage, HOA Fees, Property Tax, Insurance or Other.",
        "monthly_amount: Enter the monthly amount.",
        "monthly_amount: Enter the amount as a number, like 1200.50.",
        "monthly_amount: Enter an amount more than zero.",
        "monthly_amount: Use at most two decimal places, like 1200.50.",
        "monthly_amount: Enter an amount below one trillion.",
        "due_month: Choose the month it is due.",
        "due_day: Enter a day of the month from 1 to 31.",
        "due_day: April has no 31st. Enter a day from 1 to 30.",
        "autopay: Turn autopay on or off.",
        "notes: Write the notes as text.",
        "february: February has no 30th. Enter a day from 1 to 29.",
        "february: February has no 31st. Enter a day from 1 to 29.",
        "notFound: Housing expense not found",
      ]
    `)
  })
  it('a bill', () => {
    expect(bill()).toMatchInlineSnapshot(`
      [
        "name: Give the bill a name.",
        "name: Keep the name to 100 characters or fewer.",
        "amount: Enter the amount.",
        "amount: Enter the amount as a number, like 12.50.",
        "amount: Enter an amount more than zero.",
        "amount: Use at most two decimal places, like 12.50.",
        "amount: Enter an amount below one trillion.",
        "due_date: Choose the date it is due.",
        "due_date: Enter a real date, written like 2026-03-31.",
        "frequency: Choose Monthly, Weekly, Biweekly or Yearly.",
        "day_of_month: Enter a day of the month from 1 to 31, or leave it blank.",
        "day_of_month: Enter a day of the month from 1 to 31, or leave it blank.",
        "category_id: Choose a category from the list, or leave it blank.",
        "account_id: Choose one of your accounts from the list, or leave it blank.",
        "type: Choose Regular Bill or Subscription.",
        "autopay: Turn autopay on or off.",
        "notes: Write the notes as text.",
        "payee_pattern: Write the payee as text, like the name on your bank statement.",
        "payee_pattern: Keep the payee to 60 characters or fewer.",
        "amount_min: Enter the lowest amount as a number, like 40.00.",
        "amount_min: Use at most two decimal places, like 12.50.",
        "amount_min: Enter an amount below one trillion.",
        "amount_max: Enter the highest amount as a number, like 60.00.",
        "amount_max: Use at most two decimal places, like 12.50.",
        "amount_max: Enter an amount below one trillion.",
        "loan_id: Choose one of your loans from the list, or leave it blank.",
        "is_active: Set the bill to active or paused.",
        "amount_max: Enter both the lowest and the highest amount, or neither.",
        "amount_max: Make the highest amount at least the lowest.",
        "loanTaken: That loan has its payment bill already. Link the charges to that bill instead.",
      ]
    `)
  })
  it('an account', () => {
    expect(account()).toMatchInlineSnapshot(`
      [
        "name: Give the account a name.",
        "name: Keep the name to 100 characters or fewer.",
        "type: Choose Giro, Savings, Investment, Cash, Credit card or Property.",
        "bank_name: Write the bank name as text.",
        "balance: Enter the balance as a number, like 1250.50.",
        "starting_balance: Enter the starting balance as a number, like 1250.50.",
        "starting_date: Enter a real date, written like 2026-03-31, or leave it blank.",
        "currency: Use a three-letter currency code, like EUR.",
        "notes: Write the notes as text.",
        "credit_limit: Enter the limit as an amount of 0 or more, like 2000, or leave it blank.",
        "credit_rate: Enter the rate as a percentage from 0 to 100, like 15.9, or leave it blank.",
        "in_net_worth: Say yes or no to counting it in net worth.",
        "credit_limit: Only a credit card or a Giro account has a limit.",
        "credit_rate: Only a credit card or a Giro account has an interest rate.",
        "starting_balance: Enter what it's worth, like 230000.",
        "credit_limit: Only a credit card or a Giro account has a limit.",
        ""Vault" has an account type the app does not have. Choose Giro, Savings, Investment, Cash, Credit card or Property.",
        "inUse: This account has transactions. Move them to another account or delete them first.",
      ]
    `)
  })
  it('a recurring rule', () => {
    expect(recurring()).toMatchInlineSnapshot(`
      [
        "description: Describe the payment, like Rent or Salary.",
        "amount: Enter the amount.",
        "amount: Enter the amount as a number, like 12.50.",
        "amount: Enter an amount more than zero.",
        "amount: Use at most two decimal places, like 12.50.",
        "amount: Enter an amount below one trillion.",
        "type: Choose Expense, Income or Transfer.",
        "frequency: Choose Daily, Weekly, Monthly or Yearly.",
        "day_of_month: Enter a day of the month from 1 to 31, or leave it blank.",
        "day_of_month: Enter a day of the month from 1 to 31, or leave it blank.",
        "next_date: Choose the date it is next due.",
        "next_date: Enter a real date, written like 2026-03-31.",
        "category_id: Choose a category from the list, or leave it blank.",
        "account_id: Choose one of your accounts from the list, or leave it blank.",
        "transfer_account_id: Choose one of your accounts from the list.",
        "notes: Write the notes as text.",
        "active: Set the rule to active or paused.",
        "account_id: Choose the account the money comes from.",
        "transfer_account_id: Choose the account the money goes to.",
        "transfer_account_id: Choose a different account from the one the money comes from.",
        "notFound: Recurring transaction not found",
        "populated: This period is already in your transactions.",
        "unreadableNextDate: This rule's next date can't be read. Edit the rule and set its date again.",
      ]
    `)
  })
  it('a transaction', () => {
    expect(transaction()).toMatchInlineSnapshot(`
      [
        "type: Choose Expense, Income or Transfer.",
        "amount: Enter the amount.",
        "amount: Enter the amount as a number, like 12.50.",
        "amount: Enter an amount more than zero.",
        "amount: Use at most two decimal places, like 12.50.",
        "amount: Enter an amount below one trillion.",
        "amount_local: Enter the local amount as a number more than zero, or leave it blank.",
        "exchange_rate: Enter the exchange rate as a number more than zero, or leave it blank.",
        "date: Enter a real date, written like 2026-03-31.",
        "currency: Choose a currency from the list.",
        "category_id: Choose a category from the list, or leave it uncategorized.",
        "account_id: Choose one of your accounts from the list.",
        "transfer_account_id: Choose one of your accounts from the list.",
        "description: Write the description as text.",
        "beneficiary: Write the beneficiary as text.",
        "payor: Write the payor as text.",
        "notes: Write the notes as text.",
        "means_of_payment: Write the means of payment as text.",
        "person_id: Choose a person from the list, or leave it blank.",
        "loan_role: Choose Lent, Borrowed, or Repaid, or leave it blank.",
        "reconciled: Set reconciled to true or false.",
        "account_id: Choose the account the money comes from.",
        "transfer_account_id: Choose the account the money goes to.",
        "transfer_account_id: Choose a different account from the one the money comes from.",
      ]
    `)
  })
  it('forgiving a loan', () => {
    expect(forgive()).toMatchInlineSnapshot(`
      [
        "currency: Choose the currency to forgive.",
        "category_id: Pick a spending category, not a loan category.",
        "date: Enter a real date, written like 2026-03-31.",
        "currency: Nothing is owed to you in CHF.",
        "category_id: Pick a spending category, not a loan category.",
        "category_id: This row forgives a loan. Delete it to open the loan again.",
        "type: This row forgives a loan. Delete it to open the loan again.",
        "account_id: A forgive row stays off your accounts: the money left one when you lent it.",
      ]
    `)
  })
  it('a remembered word or payee', () => {
    expect(remembered()).toMatchInlineSnapshot(`
      [
        "match: Say whether to remember a word or a payee.",
        "category_id: Choose a category from the list.",
        "text: Type a word from the payee’s name, like “bakery”.",
        "direction: Choose money out or money in.",
        "text: Name the payee, as its rows write it.",
        "direction: Choose money out or money in.",
        "action: Ask me is for a payee. A word always names a category.",
        "direction: Choose money out or money in.",
        "action: Choose a category, or Ask me for a payee.",
        "category_id: Choose a category from the list.",
        "direction: Choose money out or money in.",
        "direction: Choose money out or money in.",
        "stopped: Send the stop as it was listed, or leave it out.",
        "category_id: Send a category, Ask me or Use again.",
        "text: Type a word from the payee’s name, like “bakery”.",
        "entries: Send what the import answered, as it answered it.",
      ]
    `)
  })
  it('a mapping of a text to a category', () => {
    expect(mapping()).toMatchInlineSnapshot(`
      [
        "pattern: Give the text to match, like "netflix".",
        "category_id: Choose a category from the list.",
        "confidence: Use a confidence above 0 and up to 1, like 0.9.",
        "mappings: Send the transactions to file as a list, like [{"transaction_id": 12, "category_id": 3}].",
        "mappings.0.transaction_id: Name the transaction by its id, like 12.",
        "mappings.0.category_id: Choose a category from the list.",
        "mappings.0.pattern: Send the pattern as text, like "netflix", or leave it out.",
        "mappings.1.category_id: Choose a category from the list.",
        "transaction_ids: Send the transactions as a list of ids, like [12, 13], or leave it out.",
        "description: Send the description as text, or leave it out.",
      ]
    `)
  })

  it.each(Object.entries(CHECKS))('leaves out no text of a %s', (_, [said, messages]) => {
    const all = said().join('\n')
    const plain = Object.values(messages).filter((text): text is string => typeof text === 'string')
    expect(plain.filter((text) => !all.includes(text))).toEqual([])
  })

  it('is said in the language of the moment', async () => {
    const now = () => Object.values(CHECKS).flatMap(([said]) => said())
    now()
    await openLanguage('en-XA')
    const page = document.createElement('div')
    page.replaceChildren(
      ...now().map((line) =>
        // Without the name of the field in front. The words after it are a person's own, and a currency.
        Object.assign(document.createElement('p'), { textContent: line.replace(/^[\w.]+: /, '') })
      )
    )
    expect(unmovedTexts(page, ['Trip', 'Gym', 'Vault', 'CHF'])).toEqual([])
  })
})
