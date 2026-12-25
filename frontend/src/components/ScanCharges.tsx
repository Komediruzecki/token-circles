/**
 * What a detected subscription was built from, under its row in the scan: what it cost, how often it
 * came, a drawing of when, and the charges themselves, so a person can judge the find. What every
 * charge has in common (the account, the statement's words) is said once, over the list, and a charge
 * says only what is its own. Each can open the Transactions page on its day and account when the host
 * lets the scan be left (the Bills and Import modal); the setup wizard does not.
 */
import { createMemo, createSignal, For, Show } from 'solid-js'
import { buildTransactionFilterHash } from '../../../shared/transactionFilterUrl'
import { dayText } from '../utils/dayText'
import { SCAN } from './SubscriptionScan.messages'
import styles from './SubscriptionScan.module.css'
import type { DetectedSubscription, EvidenceCharge } from '../features/subscriptionDetection'

/** The charges shown at first, and how many more than that are worth a button. */
const FIRST = 6
const SPARE = 2

/** An amount as money, in the charge's currency. */
type Money = (amount: number, currency?: string | null) => string

/** "Every 30 to 31 days", or how many of the gaps fit where not all do. Null for one charge. */
export function rhythmLine(found: DetectedSubscription): string | null {
  const gaps = found.evidence.gaps
  if (gaps === null) return null
  const { fewest, most, steady, count } = gaps
  // One gap is no rhythm yet.
  if (count === 1) return SCAN.oneGap(fewest)
  if (steady === count) {
    return fewest === most ? SCAN.everyDays(fewest) : SCAN.everyFewDays({ fewest, most })
  }
  const apart = fewest === most ? SCAN.oneGap(fewest) : SCAN.daysApart({ fewest, most })
  if (steady === 0) return SCAN.noPeriod({ apart })
  const fit = {
    weekly: SCAN.fitWeekly,
    biweekly: SCAN.fitBiweekly,
    monthly: SCAN.fitMonthly,
    yearly: SCAN.fitYearly,
  }[found.frequency]
  return fit({ apart, steady, count })
}

/** "€9.95 each time", "€9.95, then €10.95 since 18 Oct" for a price that changed once, or its range. */
export function amountLine(found: DetectedSubscription, money: Money): string {
  const { charges, amounts } = found.evidence
  const written = (amount: number) => money(amount, found.currency)
  if (charges.length === 1) return written(amounts.lowest)
  if (amounts.lowest === amounts.highest) {
    return SCAN.eachTime({ amount: written(amounts.lowest) })
  }
  const steps = charges.filter((c, i) => i > 0 && c.amount !== charges[i - 1].amount)
  const step = steps[0]
  if (steps.length === 1 && step) {
    return SCAN.changed({
      before: written(charges[0].amount),
      after: written(step.amount),
      day: dayText(step.date),
    })
  }
  return SCAN.between({ lowest: written(amounts.lowest), highest: written(amounts.highest) })
}

/** The one value all of them have, or undefined. */
function shared<Value>(values: readonly Value[]): Value | undefined {
  return values.every((value) => value === values[0]) ? values[0] : undefined
}

/** Where a charge stands on the line, in percent: clear of both ends by its own bead. */
const alongLine = (at: number) => 1.5 + at * 97

/** A bead for each charge, as far apart as the days between them, and higher where it cost more. */
function ChargeLine(props: { charges: readonly EvidenceCharge[] }) {
  const beads = createMemo(() => {
    const days = props.charges.map((c) => Date.parse(c.date.slice(0, 10)))
    const from = Math.min(...days)
    const span = Math.max(...days) - from
    const costs = props.charges.map((c) => c.amount)
    const least = Math.min(...costs)
    const spread = Math.max(...costs) - least
    return props.charges.map((c, i) => ({
      x: alongLine(span === 0 ? 0.5 : (days[i] - from) / span),
      y: spread === 0 ? 9 : 14 - (10 * (c.amount - least)) / spread,
    }))
  })
  return (
    <svg class={styles.chargeLine} height="18" aria-hidden="true" data-test-id="sub-scan-line">
      <For each={beads()}>
        {(bead, i) => (
          <>
            <Show when={beads()[i() + 1]}>
              {(next) => <line x1={`${bead.x}%`} y1={bead.y} x2={`${next().x}%`} y2={next().y} />}
            </Show>
            <circle cx={`${bead.x}%`} cy={bead.y} r="3" />
          </>
        )}
      </For>
    </svg>
  )
}

/** "9 charges" beside a find's price and period: opens and shuts what they were. */
export function ChargesToggle(props: {
  found: DetectedSubscription
  open: boolean
  regionId: string
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      class={styles.chargesToggle}
      aria-expanded={props.open ? 'true' : 'false'}
      aria-controls={props.open ? props.regionId : undefined}
      data-test-id="sub-scan-evidence-toggle"
      onClick={() => {
        props.onToggle()
      }}
    >
      {SCAN.charges(props.found.evidence.charges.length)}
      <svg
        class={styles.chevron}
        classList={{ [styles.chevronOpen]: props.open }}
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2.2"
        aria-hidden="true"
      >
        <path stroke-linecap="round" stroke-linejoin="round" d="M6 9l6 6 6-6" />
      </svg>
    </button>
  )
}

export interface ScanChargesProps {
  found: DetectedSubscription
  regionId: string
  money: Money
  /** An account's name by id; undefined when the scan does not know it. */
  accountName: (id: number | undefined) => string | undefined
  /** Given, each charge links to its day on the Transactions page, and this runs as it is followed. */
  onOpenTransaction?: () => void
}

export function ScanCharges(props: ScanChargesProps) {
  const [all, setAll] = createSignal(false)
  const count = () => props.found.evidence.charges.length
  // Newest first, as the Transactions page lists them.
  const newestFirst = createMemo(() => [...props.found.evidence.charges].reverse())
  const drawn = () =>
    all() || count() <= FIRST + SPARE ? newestFirst() : newestFirst().slice(0, FIRST)
  const accountOf = (c: EvidenceCharge) => props.accountName(c.accountId)
  const sameAccount = createMemo(() => shared(newestFirst().map(accountOf)))
  const sameText = createMemo(() => shared(newestFirst().map((c) => c.description)))
  /** What all of them have in common, said once. */
  const common = () => [sameAccount(), sameText()].filter(Boolean).join(' · ')
  /** What is this charge's own. */
  const own = (c: EvidenceCharge) =>
    [
      sameAccount() === undefined ? accountOf(c) : undefined,
      sameText() === undefined ? c.description : undefined,
    ]
      .filter(Boolean)
      .join(' · ')

  const chargeBody = (c: EvidenceCharge) => (
    <>
      <span class={styles.chargeDay}>{dayText(c.date)}</span>
      <span class={styles.chargeText} title={own(c) || undefined}>
        {own(c)}
      </span>
      <span class={styles.chargeAmount}>{props.money(c.amount, c.currency)}</span>
    </>
  )

  return (
    <div id={props.regionId} class={styles.charges} data-test-id="sub-scan-evidence-body">
      <div class={styles.chargesHead}>
        <p class={styles.chargesPrice} data-test-id="sub-scan-evidence-amounts">
          {amountLine(props.found, props.money)}
        </p>
        <Show when={rhythmLine(props.found)}>
          {(line) => (
            <p class={styles.chargesFact} data-test-id="sub-scan-evidence-gaps">
              {line()}
            </p>
          )}
        </Show>
        <Show when={count() > 2}>
          <ChargeLine charges={props.found.evidence.charges} />
        </Show>
        <Show when={common()}>
          <p class={styles.chargesFact} data-test-id="sub-scan-evidence-common">
            {common()}
          </p>
        </Show>
      </div>
      <div class={styles.chargesList}>
        <ol aria-label={SCAN.chargesBehind({ name: props.found.name })}>
          <For each={drawn()}>
            {(c) => (
              <li data-test-id="sub-scan-evidence-charge">
                <Show
                  when={props.onOpenTransaction}
                  fallback={<div class={styles.charge}>{chargeBody(c)}</div>}
                >
                  <a
                    class={styles.charge}
                    href={buildTransactionFilterHash({
                      from: c.date,
                      to: c.date,
                      accountId: c.accountId,
                    })}
                    aria-label={SCAN.openCharge({
                      day: dayText(c.date, true),
                      amount: props.money(c.amount, c.currency),
                      text: c.description,
                    })}
                    onClick={() => props.onOpenTransaction?.()}
                  >
                    {chargeBody(c)}
                  </a>
                </Show>
              </li>
            )}
          </For>
        </ol>
        <Show when={drawn().length < count()}>
          <button
            type="button"
            class={styles.allCharges}
            data-test-id="sub-scan-evidence-all"
            onClick={() => setAll(true)}
          >
            {SCAN.allCharges({ n: count() })}
          </button>
        </Show>
        <Show when={props.found.evidence.leftOut > 0}>
          <p class={styles.chargesFact} data-test-id="sub-scan-evidence-left-out">
            {SCAN.leftOut(props.found.evidence.leftOut)}
          </p>
        </Show>
      </div>
    </div>
  )
}
