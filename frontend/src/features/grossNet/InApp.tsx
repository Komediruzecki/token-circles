/**
 * The two places the answer meets the app: beside the pay that arrived last, and as the monthly
 * income of the retirement plan. Neither shows where it cannot be right: no pay on record, another
 * person's profile, an app that does not count in euro.
 */
import { createResource, createSignal, Show } from 'solid-js'
import { monthName } from '../../../../shared/dateFormat'
import InfoTip from '../../components/InfoTip'
import { answered } from '../../core/answered'
import { getLocalCurrency, showToast } from '../../core/api'
import { isAnswerLost, plainMessage } from '../../core/apiError'
import { activeProfileId } from '../../core/apiProfileScope'
import { getCurrentProfile, useAppState } from '../../core/appStore'
import { entityVersion } from '../../core/dataVersions'
import { gatedSource } from '../../core/pageVisibility'
import { activeIsReadOnly, activeIsTotalsOnly } from '../../core/profileAccess'
import { GROSS_NET } from './grossNet.messages'
import styles from './GrossNet.module.css'
import { changePlanIncome, loadPlanIncome, loadSalary, PAY_CURRENCY } from './inApp'
import { euro } from './payForm'
import { PAY_TIPS } from './payTips.messages'
import { gapWords, planNow, planSaved } from './payWords'
import type { Cents } from '../../../../shared/pay/types'
import type { PlanIncome, Whose } from './inApp'
import type { NetName } from './payWords'

const CHANNEL = 'gross-net-plan'
const UNDO_TOAST_MS = 8000

interface Props {
  /** Whose pay the page is for (deviceOwner). */
  owner: string
  /** Today on the person's calendar. */
  today: string
  /** The net of a month, both jobs together; null without an amount. */
  net: Cents | null
  /** Which net that is. */
  netName: NetName
  /** A contract for work is no salary to compare with one. */
  salaried: boolean
  /** With a key, focus has to go on somewhere: the button that had it is gone. */
  onStart: (net: Cents, withKey: boolean) => void
}

export default function InApp(props: Props) {
  const state = useAppState()
  const whose = (): Whose => ({ id: activeProfileId(), base: getLocalCurrency() })

  // What is read is kept with whose it is: an answer for the profile before is never shown.
  const [salary] = createResource(
    gatedSource('grossNet', () => {
      const seen = [
        state.profileVersion,
        ...['transactions', 'categories', 'settings'].map(entityVersion),
      ]
      const known = getCurrentProfile() !== null && !activeIsTotalsOnly()
      return known && { owner: props.owner, today: props.today, seen }
    }),
    async ({ owner, today }) => ({ owner, pay: await loadSalary(whose(), today) })
  )
  const [plan] = createResource(
    gatedSource('grossNet', () => {
      const seen = [
        state.profileVersion,
        ...['transactions', 'retirement', 'settings'].map(entityVersion),
      ]
      const mine = getCurrentProfile() !== null && !activeIsReadOnly()
      return mine && getLocalCurrency() === PAY_CURRENCY && { owner: props.owner, seen }
    }),
    async ({ owner }) => ({ owner, income: await loadPlanIncome(whose()) })
  )
  const pay = () => {
    const answer = activeIsTotalsOnly() ? undefined : answered(salary)
    return answer?.owner === props.owner && props.salaried ? answer.pay : null
  }
  const income = () => {
    const answer = activeIsReadOnly() ? undefined : answered(plan)
    return answer?.owner === props.owner ? answer.income : null
  }

  const [saving, setSaving] = createSignal(false)

  const undo = async (profileId: number, before: number | null, was: PlanIncome) => {
    try {
      const reply = await changePlanIncome(profileId, before)
      const back = isAnswerLost(reply) ? was.cents : Math.round(reply.settings.monthlyIncome * 100)
      showToast(planSaved({ ...was, cents: back }, 'back'), 'success', { channel: CHANNEL })
    } catch (err) {
      showToast(plainMessage(err, GROSS_NET.notUndone), 'error', {
        channel: CHANNEL,
      })
    }
  }

  const use = async (net: Cents, was: PlanIncome) => {
    if (saving() || net === was.cents) return
    const profileId = activeProfileId()
    setSaving(true)
    try {
      const reply = await changePlanIncome(profileId, net / 100)
      const said = planSaved({ ...was, cents: net }, 'now')
      // Saved with its answer lost, what it was before is not known: no Undo to offer.
      if (isAnswerLost(reply)) {
        showToast(`${said} ${GROSS_NET.undoThere}`, 'success', { channel: CHANNEL })
      } else {
        showToast(said, 'success', {
          channel: CHANNEL,
          durationMs: UNDO_TOAST_MS,
          action: {
            label: GROSS_NET.undo,
            onClick: () => void undo(profileId, reply.before.monthlyIncome, was),
          },
        })
      }
    } catch (err) {
      showToast(plainMessage(err, GROSS_NET.notChanged), 'error', {
        channel: CHANNEL,
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <Show when={pay()}>
        {(arrived) => (
          <Show
            when={props.net !== null}
            fallback={
              <button
                type="button"
                class={`${styles.action} ${styles.line}`}
                data-test-id="gross-net-start"
                onClick={(e) => {
                  props.onStart(arrived().cents, e.detail === 0)
                }}
              >
                {GROSS_NET.start({
                  month: monthName(arrived().month, 'long'),
                  amount: euro(arrived().cents),
                })}
              </button>
            }
          >
            <div class={`${styles.row} ${styles.salary}`} data-test-id="gross-net-salary">
              <span class={styles.what}>
                <span class={styles.name}>
                  {GROSS_NET.salaryIn({ month: monthName(arrived().month, 'long') })}
                  <InfoTip text={PAY_TIPS.salary} overhang class={styles.tip} />
                </span>
                <small>{gapWords(arrived(), props.net ?? 0, props.netName)}</small>
              </span>
              <b>{euro(arrived().cents)}</b>
            </div>
          </Show>
        )}
      </Show>
      <Show when={props.net !== null && income()}>
        {(was) => {
          const net = () => props.net ?? 0
          const same = () => was().cents === net()
          return (
            <div class={styles.use} data-test-id="gross-net-plan">
              <button
                type="button"
                class={styles.action}
                classList={{ [styles.line!]: same() }}
                aria-disabled={same() || saving()}
                aria-describedby={same() ? undefined : 'gross-net-plan-now'}
                data-test-id="gross-net-use"
                onClick={() => void use(net(), was())}
              >
                {(same()
                  ? was().counts
                    ? GROSS_NET.planHas
                    : GROSS_NET.advancedHas
                  : GROSS_NET.use)(props.netName)}
              </button>
              <Show when={!same()}>
                <small id="gross-net-plan-now">{planNow(was())}</small>
              </Show>
            </div>
          )
        }}
      </Show>
    </>
  )
}
