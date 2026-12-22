/** What Advanced adds to the answer: how the year ends, and on a phone the answer kept in sight. */
import { createSignal, onCleanup, onMount, Show } from 'solid-js'
import InfoTip from '../../components/InfoTip'
import styles from './GrossNet.module.css'
import { euro } from './payForm'
import { SECOND_JOB_TIP, SETTLED_TIP } from './payWords'
import type { YearTotals } from './payTotals'

/** The second job, the settlement, the extras, and all that reaches the person in the year. */
export function YearRows(props: { totals: YearTotals; times: number }) {
  return (
    <>
      <Show when={props.totals.second}>
        {(second) => (
          <div class={styles.row}>
            <span class={styles.name}>
              Net from the second job
              <InfoTip text={SECOND_JOB_TIP} overhang class={styles.tip} />
            </span>
            <b data-test-id="gross-net-second">{euro(second().net * props.times)}</b>
          </div>
        )}
      </Show>
      <Show when={props.totals.settled}>
        {(settled) => (
          <>
            <div class={styles.row}>
              <span class={styles.name}>
                <span data-test-id="gross-net-back-name">
                  {settled().back < 0 ? 'Tax to pay after the year' : 'Tax back after the year'}
                </span>
                <InfoTip text={SETTLED_TIP} overhang class={styles.tip} />
              </span>
              <b data-test-id="gross-net-back">
                {settled().back === 0 ? 'None' : euro(Math.abs(settled().back))}
              </b>
            </div>
            <Show when={settled().extras > 0}>
              <div class={styles.row}>
                <span>Untaxed extras in the year</span>
                <b data-test-id="gross-net-extras-sum">{euro(settled().extras)}</b>
              </div>
            </Show>
            <div class={`${styles.row} ${styles.sum}`}>
              <span>Reaches you in the year</span>
              <b class={styles.kept} data-test-id="gross-net-reaches">
                {euro(settled().reaches)}
              </b>
            </div>
          </>
        )}
      </Show>
    </>
  )
}

/**
 * The answer at the foot of a phone's screen while the real one is still below it, so an open row
 * shows what it does. A picture of the answer: a screen reader has the answer itself.
 */
export function AnswerBar(props: { of: HTMLElement; name: string; amount: string }) {
  const [below, setBelow] = createSignal(false)
  onMount(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const seen = new IntersectionObserver(
      ([entry]) => {
        // Hidden with its page it measures zero, which is not below anything.
        setBelow(!!entry && !entry.isIntersecting && entry.boundingClientRect.top > 0)
      },
      { rootMargin: '0px 0px -64px' }
    )
    seen.observe(props.of)
    onCleanup(() => {
      seen.disconnect()
    })
  })
  return (
    <div class={styles.barAt} aria-hidden="true">
      <div
        class={styles.bar}
        classList={{ [styles.barOn!]: below() }}
        data-test-id="gross-net-bar"
        data-on={below() ? '' : undefined}
      >
        <span>{props.name}</span>
        <b>{props.amount}</b>
      </div>
    </div>
  )
}
