import { describe, expect, it } from 'vitest'
import { mappingByHeader, rememberedMapping } from '../../../../shared/importChoices'
import { FIELD_NAMES } from '../../../../shared/importMapping'

// The columns the next import of a sheet starts from: Map columns, a saved sheet's Sync and the
// Worker's daily sync all take them from here.

// One column for each field, so a field that is found again where it was left out would show.
const HEADERS = [
  'Date',
  'Description',
  'Amount',
  'Category',
  'Currency',
  'Beneficiary',
  'Payor',
  'Payment method',
  'Exchange rate',
  'Notes',
  'Type',
  'Amount local',
]
const EVERY = Object.fromEntries(FIELD_NAMES.map(({ key }, index) => [key, index]))

describe('the columns a remembered sheet starts from', () => {
  it.each(FIELD_NAMES.map(({ key }, index) => ({ key, index })))(
    'are the remembered one and no other when the memory names only $key',
    ({ key, index }) => {
      const remembered = mappingByHeader({ [key]: index }, HEADERS)
      expect(rememberedMapping(remembered, HEADERS)).toEqual({ [key]: index })
    }
  )

  it('match a name without case, and an exact one first', () => {
    expect(rememberedMapping({ amount: 'paid' }, ['Date', 'Paid', 'Total'])).toMatchObject({
      amount: 1,
    })
    expect(rememberedMapping({ amount: 'paid' }, ['Paid', 'paid'])).toEqual({ amount: 1 })
  })

  it('are found by name for one the sheet no longer has, but never one already taken', () => {
    const remembered = { ...mappingByHeader({}, []), amount: 'Paid', description: 'Memo' }
    expect(rememberedMapping(remembered, ['Date', 'Amount', 'Note'])).toEqual({
      amount: 1,
      description: 2,
    })
    expect(rememberedMapping({ ...remembered, notes: 'Note' }, ['Date', 'Amount', 'Note'])).toEqual(
      { amount: 1, notes: 2 }
    )
  })

  // So Sync opens Map columns for such a sheet (features/import/importFlow.ts remembersNoColumn),
  // and the Worker's daily sync leaves it alone.
  it('are none when the sheet had no names to remember, whatever its columns are called now', () => {
    const nameless = HEADERS.map(() => '')
    expect(rememberedMapping(mappingByHeader(EVERY, nameless), HEADERS)).toEqual({})
  })
})
