/**
 * The button under a typed balance that puts it below zero: "Owed" on a card, "Overdrawn" on any other
 * account. A phone's keys for numbers have no minus. Cash can't be below zero, so there it stands only
 * while the balance typed is.
 */
import { Show } from 'solid-js'
import { storedAccountType } from '../../../shared/accountKinds'
import { belowZero, readAmount, turnedAmount } from '../core/typedNumber'
import { BELOW_ZERO } from './belowZero.messages'
import styles from './BelowZero.module.css'

const isCard = (type: string | null | undefined) => storedAccountType(type) === 'credit'
const isCash = (type: string | null | undefined) => storedAccountType(type) === 'cash'

/** What a card's balance above zero means, for the hint under its field. Nothing for any other. */
export function cardAhead(type: string | null | undefined, balance: string): string | undefined {
  return isCard(type) && (readAmount(balance) ?? 0) > 0
    ? BELOW_ZERO.cardAhead({ button: BELOW_ZERO.owed })
    : undefined
}

export default function BelowZero(props: {
  /** The account's type. */
  type: string | null | undefined
  /** The balance, as typed. */
  value: string
  onInput: (value: string) => void
  /** The balance's field, where the digits after a minus go. */
  field: () => HTMLElement | undefined
  testId: string
}) {
  const turn = () => {
    const turned = turnedAmount(props.value)
    props.onInput(turned)
    // No amount yet, or zero: the digits come next. On cash the button goes with the minus, and would take
    // the focus along.
    if (!readAmount(turned) || (isCash(props.type) && !belowZero(turned))) {
      props.field()?.focus({ preventScroll: true })
    }
  }
  return (
    <Show when={!isCash(props.type) || belowZero(props.value)}>
      <button
        type="button"
        class={`${styles.button} tc-choice`}
        aria-pressed={belowZero(props.value)}
        data-test-id={props.testId}
        onClick={turn}
      >
        {isCard(props.type) ? BELOW_ZERO.owed : BELOW_ZERO.overdrawn}
      </button>
    </Show>
  )
}
