/**
 * The end of the example month: a month of one's own, free or Basic. Two cards, one of them chosen,
 * and under them the one button that does it (OfferFoot). A line of Basic opens to show what it is.
 * The prices and limits are the Plans page's (prices.ts).
 */
import { createSignal, createUniqueId, For, Show } from 'solid-js'
import { formatDate } from '../../../../shared/dateFormat'
import { formatNumber } from '../../../../shared/i18n/format'
import { PLANS } from '../../components/plans.messages'
import { FIRST_MONTH as M } from './firstMonth.messages'
import { price } from './format'
import { AskClaude, BootsAndReceipt, ReminderMail } from './MonthPanels'
import styles from './Offer.module.css'
import type { JSX } from 'solid-js'
import type { BasicPlan } from './prices'

export type Interval = 'monthly' | 'annual'
export type Choice = { plan: 'free' | 'basic'; interval: Interval }

const MAIL = 'M5.5 5.5h13a2 2 0 012 2v9a2 2 0 01-2 2h-13a2 2 0 01-2-2v-9a2 2 0 012-2zM4 7l8 6 8-6'
const CHAT = 'M4 5.5h16v11h-9.5L6 20.5v-4H4z'
const RECEIPT = 'M6 3h12v18l-2.4-1.6-2.4 1.6-2.4-1.6L8.4 21 6 19.4zM9 8h6M9 12h6'
const MORE = 'M6 9.5l6 6 6-6'
const Drawn = (props: { path: string }) => (
  <svg
    viewBox="0 0 24 24"
    width="21"
    height="21"
    fill="none"
    stroke="currentColor"
    stroke-width="var(--line-mark)"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <path d={props.path} />
  </svg>
)

interface OfferProps {
  choice: Choice
  onChoose: (choice: Choice) => void
  basic: BasicPlan
}

export default function Offer(props: OfferProps) {
  const id = createUniqueId()
  const [open, setOpen] = createSignal<string | null>(null)
  const choose = (change: Partial<Choice>) => {
    props.onChoose({ ...props.choice, ...change })
  }
  const dated = () => {
    const { reference } = props.basic
    if (!reference) return null
    return PLANS.priceOn({
      date: formatDate(reference.date, 'dayLong'),
      price: price(reference[props.choice.interval]),
    })
  }

  const lines: {
    key: string
    icon: () => JSX.Element
    name: () => string
    limit: () => string
    /** The limit alone, for a screen too narrow for the sentence. */
    short: () => string
    shows: () => JSX.Element
  }[] = [
    {
      key: 'mail',
      icon: () => <Drawn path={MAIL} />,
      name: () => M.mailLine,
      limit: () => M.mailLimit({ count: formatNumber(props.basic.reminders) }),
      short: () => M.mailLimit({ count: formatNumber(props.basic.reminders) }),
      shows: () => <ReminderMail />,
    },
    {
      key: 'receipts',
      icon: () => <Drawn path={RECEIPT} />,
      name: () => M.receiptLine,
      limit: () => M.receiptLimit({ count: formatNumber(props.basic.receipts) }),
      short: () => M.receiptLimitShort({ count: formatNumber(props.basic.receipts) }),
      shows: () => <BootsAndReceipt />,
    },
    {
      key: 'claude',
      icon: () => <Drawn path={CHAT} />,
      name: () => M.claudeLine,
      limit: () => M.claudeLimit(props.basic.connections),
      short: () => M.claudeLimitShort(props.basic.connections),
      shows: () => <AskClaude />,
    },
  ]

  /** The card's name and price, which are its radio button, and the rest of the card beside them. */
  const Card = (card: {
    plan: Choice['plan']
    name: string
    price: string
    children: JSX.Element
  }) => (
    <section
      class={styles.card}
      data-chosen={props.choice.plan === card.plan ? '' : undefined}
      onClick={(e) => {
        // Anywhere on the card chooses it, apart from what does something of its own.
        if (!(e.target as Element).closest('button, label')) choose({ plan: card.plan })
      }}
    >
      <label class={styles.head}>
        <input
          type="radio"
          name={`${id}-plan`}
          checked={props.choice.plan === card.plan}
          onChange={() => {
            choose({ plan: card.plan })
          }}
          data-test-id={`first-month-${card.plan}`}
        />
        <b>{card.name}</b>
        <span>{card.price}</span>
      </label>
      {card.children}
    </section>
  )

  return (
    <div class={styles.cards} role="radiogroup" aria-label={M.plan}>
      <Card plan="free" name={M.free} price={price(0)}>
        <ul class={styles.free}>
          <li>{M.freeStatements}</li>
          <li>{M.freeBills}</li>
          <li>{M.freeLeft}</li>
          <li>{M.freeCar}</li>
        </ul>
      </Card>
      <Card
        plan="basic"
        name={M.basic}
        price={
          props.choice.interval === 'annual'
            ? M.aYearPrice({ price: price(props.basic.annual) })
            : M.aMonth({ price: price(props.basic.monthly) })
        }
      >
        <Show when={dated()}>
          <p class={styles.dated} data-test-id="first-month-dated-price">
            {dated()}
          </p>
        </Show>
        <ul class={styles.paid}>
          <For each={lines}>
            {(line) => (
              <li>
                <button
                  type="button"
                  aria-expanded={open() === line.key}
                  aria-controls={`${id}-${line.key}`}
                  onClick={(e) => {
                    const button = e.currentTarget
                    setOpen(open() === line.key ? null : line.key)
                    if (open() !== null)
                      button
                        .closest('li')
                        ?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
                  }}
                  data-test-id={`first-month-line-${line.key}`}
                >
                  <i aria-hidden="true">{line.icon()}</i>
                  <span>
                    {line.name()}
                    <small class={styles.limit}>{line.limit()}</small>
                    <small class={styles.short}>{line.short()}</small>
                  </span>
                  <i class={styles.turn} aria-hidden="true">
                    <Drawn path={MORE} />
                  </i>
                </button>
                <div id={`${id}-${line.key}`} class={styles.shown} hidden={open() !== line.key}>
                  <Show when={open() === line.key}>{line.shows()}</Show>
                </div>
              </li>
            )}
          </For>
        </ul>
        <div class={`tc-track ${styles.pay}`} role="radiogroup" aria-label={M.pay}>
          <For each={['monthly', 'annual'] as const}>
            {(interval) => (
              <label class="tc-segment tc-choice">
                <input
                  type="radio"
                  name={`${id}-pay`}
                  checked={props.choice.interval === interval}
                  onChange={() => {
                    choose({ plan: 'basic', interval })
                  }}
                  data-test-id={`first-month-${interval}`}
                />
                {interval === 'annual' ? M.yearly : M.monthly}
              </label>
            )}
          </For>
        </div>
      </Card>
    </div>
  )
}

/** What the choice means, and its button. */
export function OfferFoot(props: {
  choice: Choice
  basic: BasicPlan
  busy: boolean
  failed: boolean
  onStart: () => void
  onBasic: (interval: Interval) => void
}) {
  const paid = () => props.choice.plan === 'basic'
  const yearly = () => props.choice.interval === 'annual'
  return (
    <>
      <p class={styles.note}>
        <span>{paid() ? (yearly() ? M.renewsYearly : M.renewsMonthly) : M.noAccount}</span>{' '}
        <span>{paid() ? M.freeIsIn : M.staysHere}</span>
      </p>
      <Show when={props.failed}>
        <p class={styles.failed} role="alert">
          {M.notStarted}
        </p>
      </Show>
      <button
        type="button"
        class={`tc-primary ${styles.go}`}
        disabled={props.busy}
        onClick={() => {
          if (paid()) props.onBasic(props.choice.interval)
          else props.onStart()
        }}
        data-test-id="first-month-go"
      >
        {props.busy
          ? M.starting
          : !paid()
            ? M.start
            : yearly()
              ? M.getYearly({ price: price(props.basic.annual) })
              : M.getMonthly({ price: price(props.basic.monthly) })}
      </button>
    </>
  )
}
