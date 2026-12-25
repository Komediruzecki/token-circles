/**
 * What shared/peopleLedger.ts says, word for word and in the test language: why a person or a loan row
 * is refused, what a row says of its loan, and what is open. peopleLedger.test.ts holds the rules.
 */
import { describe, expect, it } from 'vitest'
import { withLanguage } from '../../../../../shared/i18n/testing'
import {
  checkPersonCreate,
  computePeopleSummary,
  computePersonRowLedger,
  formatPersonBalancePhrase,
  householdTransferLegsForProfile,
  LOAN_ROLES,
  loanRoleDisagreementFlag,
  PERSON_MESSAGES,
  PERSON_NAME_MAX,
  PERSON_NOTE_MAX,
  personNameTaken,
  readLoanRole,
  validateTransactionLoanFields,
} from '../../../../../shared/peopleLedger'
import { TRANSACTION_MESSAGES } from '../../../../../shared/transactionSchema'
import type { LoanRole } from '../../../../../shared/peopleLedger'

const refused = (body: object) => {
  const checked = checkPersonCreate({ name: 'Pia', ...body })
  return checked.ok ? [] : Object.values(checked.fields)
}
const rowRefused = (type: string, loanRole: LoanRole, holds = true) =>
  Object.values(
    validateTransactionLoanFields({ type, categoryHoldsLoans: holds, personId: null, loanRole })
  )
const flag = (type: string, loanRole: LoanRole, openBefore: number, personName = 'Pia') => [
  loanRoleDisagreementFlag({ type, loanRole, openBefore, personName, date: '2026-12-03' }),
]

/** Money lent between two profiles, as each of them has it, with no name known for the other. */
const legs = (profile: number) => {
  const leg = { amount: 20, currency: 'EUR', date: '2026-12-03', description: 'Tickets' }
  const pair = { ...leg, transfer_group_id: 'g', transfer_role: 'borrowed' }
  return householdTransferLegsForProfile(
    profile,
    [
      { ...pair, id: 1, profile_id: 4, type: 'expense' },
      { ...pair, id: 2, profile_id: 5, type: 'income' },
    ],
    new Map()
  )
}

const SAYS: readonly (readonly [string, () => unknown[], string[]])[] = [
  ['no name', () => refused({ name: ' ' }), ['Give the person a name.']],
  [
    'a long name',
    () => refused({ name: 'x'.repeat(PERSON_NAME_MAX + 1) }),
    [`Keep the name to ${PERSON_NAME_MAX} characters or fewer.`],
  ],
  [
    'a long note',
    () => refused({ note: 'x'.repeat(PERSON_NOTE_MAX + 1) }),
    [`Keep the note to ${PERSON_NOTE_MAX} characters or fewer.`],
  ],
  [
    'a note that is no text',
    () => refused({ note: 5 }),
    [`Keep the note to ${PERSON_NOTE_MAX} characters or fewer.`],
  ],
  [
    'no such profile',
    () => refused({ linked_profile_id: 'x' }),
    ['Choose a profile you can access, or leave it blank.'],
  ],
  [
    'a name that is taken',
    () => Object.values(personNameTaken(' Pia ')),
    ['You already have someone called "Pia". Choose another name.'],
  ],
  [
    'what only the storage can tell',
    () => [
      PERSON_MESSAGES.linkedProfileTaken,
      PERSON_MESSAGES.inUse,
      PERSON_MESSAGES.mergeTarget,
      PERSON_MESSAGES.mergeSame,
      TRANSACTION_MESSAGES.person,
    ],
    [
      'Another person is already linked to that profile.',
      'This person still has loan rows. Move, merge, or delete those rows first.',
      'Choose another person to merge into.',
      'Choose a different person to merge into.',
      'Choose a person from the list, or leave it blank.',
    ],
  ],
  [
    'no such role',
    () => [Object.values(readLoanRole('gave'))[0], TRANSACTION_MESSAGES.loanRole],
    [
      'Choose Lent, Borrowed, or Repaid, or leave it blank.',
      'Choose Lent, Borrowed, or Repaid, or leave it blank.',
    ],
  ],
  [
    'a row outside a loan category',
    () =>
      Object.values(
        validateTransactionLoanFields({
          type: 'expense',
          categoryHoldsLoans: false,
          personId: 1,
          loanRole: 'lent',
        })
      ),
    [
      'Only rows in a loan category can name a person.',
      'Only rows in a loan category can carry a loan role.',
    ],
  ],
  [
    'a role the money does not fit',
    () => [
      ...rowRefused('income', 'lent'),
      ...rowRefused('expense', 'borrowed'),
      ...rowRefused('transfer', 'repaid'),
    ],
    [
      'Lent can only be used on money out (an expense).',
      'Borrowed can only be used on money in (income).',
      'Repaid can only be used on money out or money in.',
    ],
  ],
  [
    'a role that what was open does not fit',
    () => [
      ...flag('income', 'repaid', 0),
      ...flag('income', 'repaid', -10),
      ...flag('expense', 'repaid', 10),
      ...flag('income', 'lent', 0),
      ...flag('expense', 'lent', -10),
      ...flag('expense', 'borrowed', 0),
      ...flag('income', 'borrowed', 10),
      ...flag('income', 'borrowed', 10, ' '),
    ],
    [
      'Repaid, but nothing was open with Pia on 3 Dec.',
      'Repaid, but you owed Pia on 3 Dec.',
      'Repaid, but Pia owed you on 3 Dec.',
      'Lent is for money out, not money in.',
      'Lent, but you owed Pia on 3 Dec.',
      'Borrowed is for money in, not money out.',
      'Borrowed, but Pia owed you on 3 Dec.',
      'Borrowed, but this person owed you on 3 Dec.',
    ],
  ],
  [
    'what is open',
    () => [
      formatPersonBalancePhrase('Pia', 5, '€5.00'),
      formatPersonBalancePhrase('Pia', -5, '€5.00'),
      formatPersonBalancePhrase('Pia', 0, '€0.00'),
    ],
    ['Pia owes you €5.00', 'You owe Pia €5.00', 'Settled with Pia'],
  ],
  [
    'the roles',
    () => LOAN_ROLES.map((role) => PERSON_MESSAGES.role(role)),
    ['Lent', 'Borrowed', 'Repaid'],
  ],
  [
    'the place of a name',
    () => [PERSON_MESSAGES.notNamed, PERSON_MESSAGES.profileNumber({ id: 4 })],
    ['Not named yet', 'Profile #4'],
  ],
  [
    'a profile whose name is not known',
    () => [
      ...[...legs(4), ...legs(5)].map((leg) => leg.counterpart_profile_name),
      ...computePeopleSummary({
        ...{ people: [], loanRows: [], householdLegs: legs(4), profileNames: new Map() },
      }).household_members.map((member) => member.name),
    ],
    ['Profile #5', 'Profile #4', 'Profile #5'],
  ],
]

describe('what the people ledger says', () => {
  it.each(SAYS)('%s', (_name, says, english) => {
    expect(says()).toEqual(english)
  })

  it.each(SAYS)('%s, in the test language', (_name, says) => {
    for (const sentence of withLanguage('en-XA', says)) expect(sentence).toMatch(/^⟦.*⟧$/)
  })

  it('says a note under a row in the language it is read in', () => {
    const row = {
      id: 1,
      date: '2026-12-03',
      type: 'income',
      amount: 5,
      currency: 'EUR',
      loan_role: 'lent',
    }
    const read = () => computePersonRowLedger([row as never], 'Pia', 'EUR').rows[0].flag
    expect(read()).toBe('Lent is for money out, not money in.')
    expect(withLanguage('en-XA', read)).toMatch(/^⟦/)
  })
})
