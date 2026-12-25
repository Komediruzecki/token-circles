/**
 * The columns a sheet can have, each with a cell as a sheet has it and what a blank one becomes.
 *
 * This table is the import's contract, so it has to tell the truth. Date is marked required because
 * Map columns stars it (decided 4 Nov 2026); only Amount hard-fails a row, so Date's sample says what
 * a blank cell does: it imports as today and is flagged. Description is optional here and in Map
 * columns, because a blank Description imports (bank exports are full of them; a rule that rejected
 * blanks once silently dropped 291 rows). Everything else is optional with the default shown beside
 * the sample, so "optional" never reads as "mysterious".
 */
import { For } from 'solid-js'
import { IMPORT_FIELDS } from '../../../../shared/importMapping.messages'
import { FIELD_NAMES } from '../../core/importMapping'
import styles from '../Import.module.css'
import { IMPORT_ENTRY } from './importDataEntry.messages'

/** The columns in the order of the table, with their samples. A cell of a sheet is data, in any language. */
const SAMPLES: readonly (readonly [column: keyof typeof IMPORT_FIELDS, sample: () => string])[] = [
  ['date', () => IMPORT_ENTRY.dateSample({ sample: '2024-01-15' })],
  ['description', () => IMPORT_ENTRY.descriptionSample],
  ['amount', () => '-45.99'],
  ['type', () => IMPORT_ENTRY.typeSample({ words: 'expense / income / transfer' })],
  ['category', () => IMPORT_ENTRY.categorySample],
  ['currency', () => IMPORT_ENTRY.currencySample({ sample: 'EUR' })],
  ['means_of_payment', () => IMPORT_ENTRY.meansOfPaymentSample],
  ['amount_local', () => IMPORT_ENTRY.amountLocalSample({ sample: '-45.99' })],
  ['exchange_rate', () => '1.0'],
  ['beneficiary', () => IMPORT_ENTRY.beneficiarySample],
  ['payor', () => IMPORT_ENTRY.payorSample],
  ['notes', () => IMPORT_ENTRY.notesSample],
]
const REQUIRED = new Set<string>(
  FIELD_NAMES.filter((field) => field.required).map((field) => field.key)
)

export function ExpectedColumns() {
  return (
    <table
      class={`${styles.previewTable} ${styles.expectedColumns}`}
      data-test-id="import-expected-columns"
    >
      <thead>
        <tr>
          <th>{IMPORT_ENTRY.column}</th>
          <th>{IMPORT_ENTRY.required}</th>
          <th>{IMPORT_ENTRY.sample}</th>
        </tr>
      </thead>
      <tbody>
        <For each={SAMPLES}>
          {([column, sample]) => (
            <tr>
              <td>{IMPORT_FIELDS[column]}</td>
              <td>{REQUIRED.has(column) ? IMPORT_ENTRY.yes : IMPORT_ENTRY.no}</td>
              <td>{sample()}</td>
            </tr>
          )}
        </For>
      </tbody>
    </table>
  )
}
