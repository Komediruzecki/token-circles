/**
 * What stands under the ring, a part for each step of the example month: rows, bills, budgets, a car
 * and the months kept. The mail, the receipt and the answer are shown in the offer too (Offer.tsx).
 */
import { createUniqueId, For, Show } from 'solid-js'
import { monthName } from '../../../../shared/dateFormat'
import { formatNumber } from '../../../../shared/i18n/format'
import { iconSvgByKey } from '../../components/CategoryIcon'
import { LogoMark } from '../../components/Logo'
import { slots, withSlots } from '../../core/richText'
import { FIRST_MONTH as M } from './firstMonth.messages'
import { dayName, exact, percent, whole } from './format'
import {
  BILLS,
  budgetsOn,
  CAR_PRICE,
  carCost,
  carShare,
  ICON_OF,
  KEPT,
  paidOn,
  PAY,
  PAYMENTS,
  REMINDED,
} from './month'
import styles from './MonthPanels.module.css'
import { SHOP, STATEMENT } from './statement'

function Row(props: { icon: string; name: string; under?: string; amount: string; in?: boolean }) {
  return (
    <div class={styles.row}>
      <span class={styles.round} aria-hidden="true">
        {iconSvgByKey(props.icon, 17)}
      </span>
      <span class={styles.name}>
        {props.name}
        <Show when={props.under}>
          <small>{props.under}</small>
        </Show>
      </span>
      <span class={styles.amount} data-in={props.in ? '' : undefined}>
        {props.amount}
      </span>
    </div>
  )
}

/** One payment of the month, on its day. */
function PaymentRow(props: { day: number }) {
  const paid = () => paidOn(props.day)!
  return (
    <Row
      icon={ICON_OF[paid().name]}
      name={M.paidFor(paid().name)}
      under={dayName(props.day)}
      amount={exact(-paid().cents)}
    />
  )
}

export function PayAndRent() {
  return (
    <div>
      <Row icon="banknote" name={M.salary} under={dayName(1)} amount={`+${exact(PAY)}`} in />
      <PaymentRow day={1} />
    </div>
  )
}

/** The bank's own lines, which turn into named rows. A screen reader gets the rows. */
export function Statement() {
  return (
    <div>
      <For each={STATEMENT}>
        {(line, index) => {
          const paid = paidOn(line.day)!
          return (
            <div class={styles.line} style={{ '--i': index() }}>
              <span class={styles.raw} aria-hidden="true">
                {line.raw}
              </span>
              <div class={styles.sorted}>
                <Row
                  icon={ICON_OF[paid.name]}
                  name={M.sortedAs(line.as)}
                  amount={exact(-paid.cents)}
                />
              </div>
            </div>
          )
        }}
      </For>
      <p class={styles.source}>{M.exportFile}</p>
    </div>
  )
}

export function Bills(props: { picked: number | null; onPick: (index: number) => void }) {
  return (
    <ul class={styles.bills}>
      <For each={BILLS}>
        {(bill, index) => (
          <li>
            <button
              type="button"
              aria-pressed={props.picked === index()}
              onClick={() => {
                props.onPick(index())
              }}
            >
              <span>{M.paidFor(bill.name)}</span>
              <b>{whole(bill.cents)}</b>
            </button>
          </li>
        )}
      </For>
    </ul>
  )
}

/** The reminder as it arrives: the words of the mail's own first line (worker/src/emailTemplates.ts). */
export function ReminderMail() {
  return (
    <div class={styles.mail}>
      <span aria-hidden="true">
        <LogoMark size={28} />
      </span>
      <div>
        <b>{M.dueTomorrow({ name: M.paidFor(REMINDED.name), amount: exact(REMINDED.cents) })}</b>
        {M.mailFrom({ date: dayName(REMINDED.day - 1) })}
      </div>
    </div>
  )
}

export function MailAndBill() {
  return (
    <div>
      <ReminderMail />
      <PaymentRow day={10} />
    </div>
  )
}

export function Budgets(props: { day: number }) {
  return (
    <ul class={styles.budgets}>
      <For each={budgetsOn(props.day)}>
        {(budget) => (
          <li>
            <p>
              <b>{M.budget(budget.key)}</b>
              <span>{M.spentOf({ spent: whole(budget.spent), limit: whole(budget.limit) })}</span>
            </p>
            <div class={styles.bar} aria-hidden="true">
              <i style={{ transform: `scaleX(${Math.min(1, budget.spent / budget.limit)})` }} />
            </div>
          </li>
        )}
      </For>
    </ul>
  )
}

export function CarQuestion(props: { price: number; onPrice: (price: number) => void }) {
  const id = createUniqueId()
  const share = () => carShare(carCost(props.price))
  /** The strip runs to 30 percent of the pay. */
  const along = () => `${Math.min(100, (share().percent / 30) * 100)}%`
  return (
    <div class={styles.car}>
      <label for={id}>
        {withSlots(M.carFor(slots('price')), {
          price: () => <b>{whole(props.price * 100)}</b>,
        })}
      </label>
      <input
        id={id}
        type="range"
        min={CAR_PRICE.least}
        max={CAR_PRICE.most}
        step={CAR_PRICE.step}
        value={props.price}
        aria-valuetext={whole(props.price * 100)}
        style={{
          '--at': `${((props.price - CAR_PRICE.least) / (CAR_PRICE.most - CAR_PRICE.least)) * 100}%`,
        }}
        onInput={(e) => {
          props.onPrice(e.currentTarget.valueAsNumber)
        }}
        data-test-id="first-month-car"
      />
      <div class={styles.rule} style={{ '--share': along() }} aria-hidden="true">
        <i class={styles.zone} />
        <i class={styles.mark} />
        <b>{percent(share().percent, 1)}</b>
        <small style={{ left: '50%' }}>{percent(15)}</small>
        <small style={{ left: '66.67%' }}>{percent(20)}</small>
      </div>
      <p class={styles.answer} role="status" data-answer={share().answer}>
        <b>{M.carAnswer(share().answer)}</b>{' '}
        {M.carRule({ from: formatNumber(15), to: percent(20) })}
      </p>
      <p class={styles.with}>{M.carWith}</p>
    </div>
  )
}

/** What was left of each month, in the strings the app's charts are drawn with. */
export function KeptMonths() {
  const most = Math.max(...KEPT.map(({ cents }) => cents))
  return (
    <ul class={styles.months}>
      <For each={KEPT}>
        {(kept, index) => (
          <li
            style={{ '--i': index(), '--part': (kept.cents / most).toFixed(3) }}
            data-now={index() === KEPT.length - 1 ? '' : undefined}
          >
            <b>{whole(kept.cents)}</b>
            <i aria-hidden="true" />
            <span>{monthName(kept.month)}</span>
          </li>
        )}
      </For>
    </ul>
  )
}

/** The winter boots, and the receipt that stays with them. */
export function BootsAndReceipt() {
  const boots = PAYMENTS.find(({ name }) => name === 'winterBoots')!
  /** The tax in a price that holds 25 percent of it. */
  const tax = Math.round(boots.cents / 5)
  return (
    <div class={styles.boots}>
      <PaymentRow day={boots.day} />
      <div class={styles.paper} role="group" aria-label={M.receipt}>
        <p>{SHOP}</p>
        <p>
          <span>{M.receiptItem}</span>
          <span>{exact(boots.cents)}</span>
        </p>
        <p>
          <span>{M.receiptTax}</span>
          <span>{exact(tax)}</span>
        </p>
        <p>
          <span>{M.receiptTotal}</span>
          <span>{exact(boots.cents)}</span>
        </p>
      </div>
    </div>
  )
}

/** A question to Claude, answered from the month's own rows. */
export function AskClaude() {
  const out = PAYMENTS.filter(({ budget }) => budget === 'eatingOut')
  const spent = out.reduce((sum, { cents }) => sum + cents, 0)
  return (
    <div class={styles.chat}>
      <p>{M.question}</p>
      <p>
        {M.answer(out.length, { amount: exact(spent) })}
        <small>{M.answerFrom}</small>
      </p>
    </div>
  )
}
