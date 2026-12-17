/**
 * ScanEvidence: what a detected subscription was built from, under its row in the scan. A button
 * opens the charges behind the find (date, amount, account and the statement's words) with the
 * days between them and the range of their amounts, so a person can judge the confidence the scan
 * gave it. Each charge can open the Transactions page on its day and account when the host lets
 * the scan be left (the Bills and Import modal); the setup wizard does not.
 */
import { createSignal, createUniqueId, For, Show } from 'solid-js'
import { buildTransactionFilterHash } from '../../../shared/transactionFilterUrl'
import { dayText } from '../utils/dayText'
import styles from './SubscriptionScan.module.css'
import type { DetectedSubscription, EvidenceCharge } from '../features/subscriptionDetection'

export interface ScanEvidenceProps {
  found: DetectedSubscription
  /** An amount as money, in the charge's currency. */
  money: (amount: number, currency?: string | null) => string
  /** An account's name by id; undefined when the scan does not know it. */
  accountName: (id: number | undefined) => string | undefined
  /** Given, each charge links to its day on the Transactions page, and this runs as it is followed. */
  onOpenTransaction?: () => void
}

const PERIOD_WORD: Record<DetectedSubscription['frequency'], string> = {
  weekly: 'weekly',
  biweekly: 'every two weeks',
  monthly: 'monthly',
  yearly: 'yearly',
}

/** "30 to 31 days apart, 2 of 2 gaps monthly": the line a person checks the cadence against. */
export function gapLine(found: DetectedSubscription): string {
  const gaps = found.evidence.gaps
  if (gaps === null) return 'One charge, so no gap to check yet.'
  const days = gaps.fewest === gaps.most ? `${gaps.fewest}` : `${gaps.fewest} to ${gaps.most}`
  const fit =
    gaps.steady === 0
      ? 'no regular period'
      : `${gaps.steady} of ${gaps.count} gap${gaps.count === 1 ? '' : 's'} ${PERIOD_WORD[found.frequency]}`
  return `${days} days apart, ${fit}`
}

/** "21.12 to 21.84 EUR", or "9.99 EUR each time". */
export function amountLine(found: DetectedSubscription, money: ScanEvidenceProps['money']): string {
  const { lowest, highest } = found.evidence.amounts
  const currency = found.currency
  if (found.evidence.charges.length === 1) return money(lowest, currency)
  if (lowest === highest) return `${money(lowest, currency)} each time`
  return `${money(lowest, currency)} to ${money(highest, currency)}`
}

export function ScanEvidence(props: ScanEvidenceProps) {
  const [open, setOpen] = createSignal(false)
  const regionId = `sub-scan-evidence-${createUniqueId()}`
  const count = () => props.found.evidence.charges.length
  // Newest first, as the Transactions page lists them.
  const charges = () => [...props.found.evidence.charges].reverse()
  const leftOut = () => props.found.evidence.leftOut

  const chargeBody = (c: EvidenceCharge) => (
    <>
      <span class={styles.evDate}>{dayText(c.date, true)}</span>
      <span class={styles.evAmount}>{props.money(c.amount, c.currency)}</span>
      <span class={styles.evText}>
        <Show when={props.accountName(c.accountId)}>
          {(name) => <span class={styles.evAccount}>{name()}</span>}
        </Show>
        <span class={styles.evDesc}>{c.description}</span>
      </span>
    </>
  )

  return (
    <div class={styles.evidence} data-test-id="sub-scan-evidence">
      <button
        type="button"
        class={styles.evToggle}
        aria-expanded={open() ? 'true' : 'false'}
        aria-controls={regionId}
        data-test-id="sub-scan-evidence-toggle"
        onClick={() => setOpen((v) => !v)}
      >
        <svg
          class={styles.evChevron}
          classList={{ [styles.evChevronOpen]: open() }}
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2.2"
          aria-hidden="true"
        >
          <path stroke-linecap="round" stroke-linejoin="round" d="M9 6l6 6-6 6" />
        </svg>
        {open()
          ? 'Hide the charges'
          : `Show the ${count() === 1 ? 'charge' : `${count()} charges`}`}
      </button>
      <Show when={open()}>
        <div id={regionId} class={styles.evBody} data-test-id="sub-scan-evidence-body">
          <dl class={styles.evFacts}>
            <div>
              <dt>Gaps</dt>
              <dd data-test-id="sub-scan-evidence-gaps">{gapLine(props.found)}</dd>
            </div>
            <div>
              <dt>Amounts</dt>
              <dd data-test-id="sub-scan-evidence-amounts">
                {amountLine(props.found, props.money)}
              </dd>
            </div>
          </dl>
          <ol class={styles.evList} aria-label={`Charges behind ${props.found.name}`}>
            <For each={charges()}>
              {(c) => (
                <li data-test-id="sub-scan-evidence-charge">
                  <Show
                    when={props.onOpenTransaction}
                    fallback={<div class={styles.evCharge}>{chargeBody(c)}</div>}
                  >
                    <a
                      class={`${styles.evCharge} ${styles.evLink}`}
                      href={buildTransactionFilterHash({
                        from: c.date,
                        to: c.date,
                        accountId: c.accountId,
                      })}
                      aria-label={`${dayText(c.date, true)}, ${props.money(c.amount, c.currency)}, ${c.description}. Open in Transactions`}
                      onClick={() => props.onOpenTransaction?.()}
                    >
                      {chargeBody(c)}
                    </a>
                  </Show>
                </li>
              )}
            </For>
          </ol>
          <Show when={leftOut() > 0}>
            <p class={styles.evNote} data-test-id="sub-scan-evidence-left-out">
              {leftOut() === 1
                ? '1 more charge to this name, at another amount or in another currency, is not counted.'
                : `${leftOut()} more charges to this name, at other amounts or in another currency, are not counted.`}
            </p>
          </Show>
        </div>
      </Show>
    </div>
  )
}
