/**
 * One loan row, in a person's history (PersonPanel.tsx) and under "Not named yet" (PeoplePage.tsx): what
 * it is called and how much, and under that which way the money went (ledgerWords.ts), the day, the
 * category and the account.
 *
 * GIVEN a row in Loans or Borrowed, the categories the app makes for loans
 * THEN the category is left out: "You lent" has said it, and "Repaid to you, Borrowed" reads as neither
 * GIVEN a category somebody named, or a forgiven loan's spending category
 * THEN it is there
 */
import { For } from 'solid-js'
import { formatDate } from '../../../../shared/dateFormat'
import { DEFAULT_LOAN_CATEGORY_NAMES } from '../../../../shared/peopleLedger'
import { formatCurrency } from '../../core/api'
import { whatHappened } from './ledgerWords'
import styles from './PeoplePage.module.css'
import type { JSX } from 'solid-js'
import type { PersonLedgerRow } from '../../../../shared/peopleLedger'

const MADE_FOR_LOANS: ReadonlySet<string> = new Set(DEFAULT_LOAN_CATEGORY_NAMES)

export default function LedgerRow(props: {
  row: PersonLedgerRow
  name: string
  testId: string
  /** Before the two lines: the box that marks the row. */
  mark?: JSX.Element
  /** After the account: what can be done with the row. */
  act?: JSX.Element
  /** At the end of the second line, under the amount. */
  end: JSX.Element
  /** Under the two lines: a note to check. */
  children?: JSX.Element
}) {
  const rest = () => {
    const { date, category_name: category, account_name: account } = props.row
    const said = !category || category === props.name || MADE_FOR_LOANS.has(category)
    return [formatDate(date), said ? null : category, account].filter((part) => Boolean(part))
  }
  return (
    <li class={styles.ledgerRow} data-test-id={props.testId} data-row-id={props.row.id}>
      {props.mark}
      <div class={styles.ledgerLines}>
        <div class={styles.ledgerLine}>
          <span class={styles.ledgerDesc}>{props.name}</span>
          <span class={styles.ledgerAmount} data-test-id="ledger-amount">
            {formatCurrency(Math.abs(props.row.amount), props.row.currency)}
          </span>
        </div>
        <div class={styles.ledgerLine}>
          <p class={styles.ledgerMeta}>
            <span
              class={styles.ledgerWhat}
              data-test-id={
                props.row.source === 'forgiven' ? 'ledger-forgiven-badge' : 'ledger-what-happened'
              }
            >
              {whatHappened(props.row)}
            </span>
            <For each={rest()}>
              {(part) => (
                <>
                  {' · '}
                  <span class={styles.ledgerPart}>{part}</span>
                </>
              )}
            </For>
            {props.act}
          </p>
          {props.end}
        </div>
        {props.children}
      </div>
    </li>
  )
}
