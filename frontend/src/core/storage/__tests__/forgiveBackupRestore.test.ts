import { describe, expect, it } from 'vitest'
import { validateBackupForLocalRestore } from '../backup'

// A forgive row names the person whose loan it closes. A backup that names someone the file does
// not carry, or someone in another profile, is refused before anything is replaced.
function backupWithForgiveRow(forgivesPersonId: unknown) {
  return {
    version: '3.0.0',
    export_date: '2026-03-02T00:00:00.000Z',
    storage_mode: 'serverless' as const,
    profiles: [
      { id: 1, name: 'Main' },
      { id: 2, name: 'Partner' },
    ],
    categories: [
      { id: 11, profile_id: 1, name: 'Gifts', type: 'expense', color: '#0ea5e9', icon: 'gift' },
    ],
    people: [
      { id: 100, profile_id: 1, name: 'Ana', note: '' },
      { id: 200, profile_id: 2, name: 'Rafa', note: '' },
    ],
    accounts: [],
    transactions: [
      {
        id: 30,
        profile_id: 1,
        account_id: null,
        category_id: 11,
        type: 'expense',
        amount: 36.5,
        amount_local: 36.5,
        currency: 'EUR',
        date: '2026-03-01',
        description: "Forgave the rest of Ana's loan",
        person_id: null,
        loan_role: null,
        forgives_person_id: forgivesPersonId,
      },
    ],
    budgets: [],
    goals: [],
    loans: [],
    settings: {},
  }
}

describe('a backup with a forgive row', () => {
  it('passes when the row names a person in its own profile', () => {
    expect(() => {
      validateBackupForLocalRestore(backupWithForgiveRow(100))
    }).not.toThrow()
    expect(() => {
      validateBackupForLocalRestore(backupWithForgiveRow(null))
    }).not.toThrow()
  })

  it('is refused when the row names a person the file does not carry', () => {
    expect(() => {
      validateBackupForLocalRestore(backupWithForgiveRow(999))
    }).toThrow('transactions[0].forgives_person_id references missing person 999')
  })

  it('is refused when the row names a person in another profile', () => {
    expect(() => {
      validateBackupForLocalRestore(backupWithForgiveRow(200))
    }).toThrow('transactions[0].forgives_person_id references person 200 in another profile')
  })
})
