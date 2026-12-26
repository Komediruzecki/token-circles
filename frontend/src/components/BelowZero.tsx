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

/** The word for a balance below zero on an account of this type. None on cash, unless it is below zero. */
export function belowWord(type: string | null | undefined, balance: string): string | undefined {
  if (isCard(type)) return BELOW_ZERO.owed
  return isCash(type) && !belowZero(balance) ? undefined : BELOW_ZERO.overdrawn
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
    if (!readAmount(turned) || belowWord(props.type, turned) === undefined) {
      props.field()?.focus({ preventScroll: true })
    }
  }
  return (
    <Show when={belowWord(props.type, props.value)}>
      {(word) => (
        <button
          type="button"
          class={`${styles.button} tc-choice`}
          aria-pressed={belowZero(props.value)}
          data-test-id={props.testId}
          onClick={turn}
        >
          {word()}
        </button>
      )}
    </Show>
  )
}
