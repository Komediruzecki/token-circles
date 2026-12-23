/**
 * The bank summary's line counts the rows the import adds, as the button under it does since #829:
 * what the dry run of exactly the rows it sends says it inserts. It counted the rows picked less
 * those the first dry run found here already, so a statement whose rows the import skips for
 * another reason read "7 entries" over a button that said "Import 2 new rows".
 * Every name, date and amount is invented.
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCategoryReview } from '../../categoryReview/review'
import { BankImportSummary } from '../BankImportSummary'
import { bankSummary } from '../bankSummary'
import { NO_FACTS } from '../filingRows'
import type { BankFileRow, ImportFlow } from '../importFlow'

const file: BankFileRow = {
  file: new File(['x'], 'revolut.csv'),
  bytes: new Uint8Array(),
  bankId: 'revolut',
  confidence: 1,
  meta: {},
  targetAccount: 'Main',
}
const DATES = ['2026-04-14', '2026-05-14', '2026-06-14', '2026-07-01']
const rows = DATES.map((d, i) => [d, `Sample Entry ${i}`, '-1.00'])
const all = new Set([0, 1, 2, 3])

describe('bankSummary with the New count', () => {
  const base = {
    files: [file],
    rows,
    dateColumn: 0,
    selected: all,
    alreadyHere: [] as number[],
    invalid: 0,
    newCategories: [] as string[],
  }

  it('counts the rows the import inserts, with their dates', () => {
    expect(bankSummary({ ...base, newRows: [1, 2] }, 2026).line).toBe(
      'Revolut file recognised: 2 entries, 14 May to 14 Jun.'
    )
  })

  it('says every entry is here already when the import inserts none of them', () => {
    expect(bankSummary({ ...base, newRows: [] }, 2026).line).toBe(
      'Revolut file recognised: every entry in it is here already.'
    )
  })

  it('counts the rows picked, less those here already, until the count is in', () => {
    expect(bankSummary({ ...base, alreadyHere: [0], newRows: null }, 2026).line).toBe(
      'Revolut file recognised: 3 entries, 14 May to 1 Jul.'
    )
  })
})

describe('the summary on the Import page', () => {
  let dispose: (() => void) | undefined
  beforeEach(() => {
    // In the statement's own year: a date of any other names its year.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 6, 2, 12) })
  })
  afterEach(() => {
    dispose?.()
    document.body.innerHTML = ''
    vi.useRealTimers()
  })

  it('reads the same count as its button', () => {
    const [count] = createSignal<number | null>(2)
    const flow = {
      bankFiles: () => [file],
      currentRows: () => rows,
      columnMapping: () => ({ date: 0 }),
      selectedRows: () => all,
      existingDuplicateIndices: () => [],
      invalidRowSet: () => new Set<number>(),
      newCategories: () => [],
      newRowCount: count,
      newRowIndices: () => [1, 2],
      importAction: () => ({ label: 'Import 2 new rows', disabled: false }),
      rowsThatWait: () => null,
      otherAccount: () => null,
      joinPairs: () => [],
      joiningRows: () => new Map(),
      joinsAsOne: () => false,
      loading: () => false,
      handleImport: async () => undefined,
      error: () => null,
      resultMessage: () => null,
      review: createCategoryReview(() => []),
      pickable: () => [],
      pickedCategories: () => [],
      filingFacts: () => NO_FACTS,
    } as unknown as ImportFlow
    const host = document.createElement('div')
    document.body.append(host)
    dispose = render(
      () => (
        <BankImportSummary
          flow={flow}
          imported={() => false}
          onOtherAccount={() => undefined}
          onCheckColumns={() => undefined}
          onCancel={() => undefined}
        />
      ),
      host
    )
    expect(host.querySelector('[data-test-id="import-summary-line"]')?.textContent).toBe(
      'Revolut file recognised: 2 entries, 14 May to 14 Jun.'
    )
    expect(host.querySelector('[data-test-id="import-summary-import"]')?.textContent).toBe(
      'Import 2 new rows'
    )
  })
})
