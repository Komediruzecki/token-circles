/**
 * Which profiles the person may change (core/profileAccess.ts), from the fields the Worker's
 * profile list sends (`visibility`, and `is_owner` as 1 or 0). A local-first profile carries
 * neither, and is always its person's own: the write gate never engages there.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { TOTALS_ONLY_WRITE_REFUSAL, VIEW_ONLY_REFUSAL } from '../../../../shared/householdAccess'
import { setCurrentProfile } from '../appStore'
import {
  activeIsReadOnly,
  isReadOnly,
  isTotalsOnly,
  isViewOnly,
  readOnlyReason,
} from '../profileAccess'
import type { Profile } from '../../types/models'

const CREATED_AT = '2026-01-01T00:00:00.000Z'
const row = (fields: Partial<Record<'visibility' | 'is_owner', unknown>>) =>
  ({ id: 7, name: 'Sample Profile', created_at: CREATED_AT, ...fields }) as unknown as Profile

afterEach(() => {
  setCurrentProfile(null)
})

describe('who may change a profile', () => {
  it.each([
    // [what, row, view only, totals only, reason]
    ['a local-first profile', row({}), false, false, null],
    [
      'the person own private profile',
      row({ visibility: 'private', is_owner: 1 }),
      false,
      false,
      null,
    ],
    [
      'their own profile shared as View only',
      row({ visibility: 'household_view', is_owner: 1 }),
      false,
      false,
      null,
    ],
    [
      'their own profile shared as Totals only',
      row({ visibility: 'household_summary', is_owner: 1 }),
      false,
      false,
      null,
    ],
    [
      'a member profile shared as View and edit',
      row({ visibility: 'household_shared', is_owner: 0 }),
      false,
      false,
      null,
    ],
    [
      'a member profile shared as View only',
      row({ visibility: 'household_view', is_owner: 0 }),
      true,
      false,
      VIEW_ONLY_REFUSAL,
    ],
    [
      'a member profile shared as Totals only',
      row({ visibility: 'household_summary', is_owner: 0 }),
      false,
      true,
      TOTALS_ONLY_WRITE_REFUSAL,
    ],
  ] as const)('%s', (_what, profile, viewOnly, totalsOnly, reason) => {
    expect(isViewOnly(profile)).toBe(viewOnly)
    expect(isTotalsOnly(profile)).toBe(totalsOnly)
    expect(isReadOnly(profile)).toBe(viewOnly || totalsOnly)

    setCurrentProfile(profile)
    expect(activeIsReadOnly()).toBe(viewOnly || totalsOnly)
    expect(readOnlyReason()).toBe(reason)
  })

  it('takes no profile at all as one the person may change', () => {
    expect(isReadOnly(null)).toBe(false)
    expect(activeIsReadOnly()).toBe(false)
    expect(readOnlyReason()).toBeNull()
  })
})
