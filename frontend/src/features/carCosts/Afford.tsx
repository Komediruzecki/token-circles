/**
 * Afford: what the car takes of net pay each month, what another car would take, and the dearest
 * car each rule of thumb allows.
 */
import { createMemo, For, Show } from 'solid-js'
import { carReadings } from '../../../../shared/carCosts/model'
import { typical } from '../../../../shared/carCosts/typical'
import {
  carSide,
  needsOf,
  otherCar,
  otherStart,
  PAY_RULES,
  payOf,
  priceWithin,
} from '../../../../shared/carCosts/whatIf'
import InfoTip, { InfoTipRow } from '../../components/InfoTip'
import styles from './CarCosts.module.css'
import { asTyped, sourceLink, sourceWords, whole, wholeCents } from './carWords'
import { FieldRow, TypedNumber } from './Fields'
import OtherCarFields from './OtherCarFields'
import Ruler from './Ruler'
import { writeNumber } from './typedNumber'
import own from './WhatIf.module.css'
import { percentWords, waitingWords, yearsWords } from './whatIfWords'
import type { CarEntries } from '../../../../shared/carCosts/entries'
import type { Car } from '../../../../shared/carCosts/model'
import type { Asked } from '../../../../shared/carCosts/whatIf'
import type { CarPlanState } from './carPlanState'
import type { Share } from './drawRuler'

/** A month of a car, in cents: what it costs, and what leaves the account now. */
const monthOf = (car: Car) => ({
  costs: carReadings(car).costs / 12,
  leaves: carSide(car, 1).leaves,
})

const RULE_WORDS: Record<(typeof PAY_RULES)[number]['key'], string> = {
  '20/4/10': '20/4/10, on net pay',
  '15': '15% of net pay',
  '20': '20% of net pay',
}

export default function Afford(props: {
  state: CarPlanState
  asked: Asked
  entries: CarEntries | null
  /** Nobody typed a car: this is a typical one, and is named so. */
  typical: boolean
}) {
  const currency = () => props.asked.currency
  const money = (cents: number) => wholeCents(cents, currency())
  const flows = () => props.entries?.pay ?? null
  const pay = createMemo(() => payOf(props.asked, flows()?.income ?? null))
  const mine = createMemo(() => monthOf(props.asked.car))
  const bought = createMemo(() => otherCar('another', props.asked))
  const theirs = createMemo(() => monthOf(bought().car))
  const share = (cents: number) => {
    const { cents: net } = pay()
    return net === null ? null : (cents / net) * 100
  }
  const shareWords = (cents: number) => {
    const percent = share(cents)
    return percent === null ? undefined : `${percentWords(percent)} of net pay`
  }

  /** What they keep a month: what comes in, typed or found, less what their entries say goes out. */
  const kept = () => {
    const [found, { cents }] = [flows(), pay()]
    return found === null || cents === null ? null : cents - (found.income - found.kept)
  }
  /** What their entries hold about the car they have, and would no longer. */
  const inEntries = () => {
    const { found } = props.asked
    if (!found) return 0
    const running = Object.values(found.running).reduce((sum, part) => sum + part.cents, 0) / 12
    return running + (found.loan?.payment ?? 0)
  }

  const fromWhere = () => {
    if (pay().source === 'entries') {
      return `Average of ${props.entries?.months.length ?? 0} months`
    }
    return pay().source === 'typical' && pay().cents !== null ? 'Typical, the median' : undefined
  }
  const median = typical('medianNetPay')
  const shares = (): [Share, Share] | null => {
    const [costs, leaves] = [share(mine().costs), share(mine().leaves)]
    if (needsOf('keep', props.asked).length > 0 || costs === null || leaves === null) return null
    return [
      { key: 'costs', percent: costs, names: ['Costs you', 'Costs'], amount: percentWords(costs) },
      {
        key: 'leaves',
        percent: leaves,
        names: ['Leaves your account', 'Leaves'],
        amount: percentWords(leaves),
      },
    ]
  }

  /** What the other car's figures wait for: the person's own costs go into them. */
  const needs = () => needsOf('another', props.asked)
  const rate = () =>
    props.asked.plan.whatIf.another.loanRate ?? otherStart('another', props.asked).loanRate
  const rules = () => {
    const { cents } = pay()
    if (cents === null || needs().length > 0) return []
    return PAY_RULES.map(({ key, percent }) => ({
      name: RULE_WORDS[key],
      price: priceWithin((cents * percent) / 100, bought(), rate()),
    }))
  }

  const Row = (row: {
    name: string
    amount: string
    small?: string
    tip?: string
    testId?: string
  }) => (
    <div>
      <dt>
        {row.name}
        <Show when={row.tip}>
          {(text) => <InfoTip overhang label={`About ${row.name.toLowerCase()}`} text={text()} />}
        </Show>
      </dt>
      <dd data-test-id={row.testId}>
        {row.amount}
        <Show when={row.small}>{(small) => <small>{small()}</small>}</Show>
      </dd>
    </div>
  )

  return (
    <div class={own.columns}>
      <section class={own.lead} data-test-id="car-pay">
        <div class={styles.head}>
          <h2>{props.typical ? 'A typical car in your pay' : 'This car in your pay'}</h2>
        </div>
        <Show when={needsOf('keep', props.asked).length > 0}>
          <p class={own.waiting}>{waitingWords(needsOf('keep', props.asked))}</p>
        </Show>
        <Show when={shares()}>{(list) => <Ruler shares={list()} />}</Show>
        <div class={styles.fields}>
          <FieldRow
            label="Net pay a month"
            note={fromWhere()}
            tip={pay().source === 'typical' ? sourceWords(median) : undefined}
            link={pay().source === 'typical' ? sourceLink(median) : undefined}
            error={props.state.error('whatIf.pay')}
          >
            {(control) => (
              <TypedNumber
                control={control}
                value={props.state.draft().whatIf.pay}
                decimals={2}
                write={(amount) => asTyped(amount, currency())}
                placeholder={pay().cents === null ? 'Not typed' : money(pay().cents ?? 0)}
                testId="car-net-pay"
                onChange={(value) => {
                  props.state.setWhatIf({ pay: value })
                }}
                onLeave={() => {
                  props.state.leave('whatIf.pay')
                }}
              />
            )}
          </FieldRow>
        </div>
        <Show when={kept() !== null}>
          <dl class={own.ledger}>
            <Row name="You keep now" amount={money(kept() ?? 0)} testId="car-kept" />
          </dl>
        </Show>
      </section>

      <section class={own.inputs}>
        <div class={styles.head}>
          <h2>Another car instead</h2>
        </div>
        <OtherCarFields which="another" state={props.state} asked={props.asked} bought={bought()} />
        <Show
          when={needs().length === 0}
          fallback={
            <p class={own.waiting} data-test-id="car-another-waiting">
              {waitingWords(needs())}
            </p>
          }
        >
          <dl class={own.ledger} data-test-id="car-another-month">
            <Row
              name="Costs you a month"
              amount={money(theirs().costs)}
              small={shareWords(theirs().costs)}
              testId="car-another-costs"
            />
            <Row
              name={
                bought().car.debt.length > 0
                  ? `Leaves your account, ${yearsWords(bought().car.debt.length / 12)}`
                  : 'Leaves your account'
              }
              amount={money(theirs().leaves)}
              small={shareWords(theirs().leaves)}
              testId="car-another-leaves"
            />
            <Show when={kept() !== null}>
              <Row
                name="You would keep"
                amount={money((kept() ?? 0) + inEntries() - theirs().leaves)}
                tip="What you keep now, plus what your ticked entries say goes to this car, less what would leave your account for the other."
                testId="car-would-keep"
              />
            </Show>
          </dl>
        </Show>
      </section>

      <Show when={rules().length > 0}>
        <section class={own.rules} data-test-id="car-rules">
          <InfoTipRow class={styles.head}>
            <h2>Where the rules land</h2>
            <InfoTip
              label="About where the rules land"
              text={`The dearest car whose loan and running costs stay within that share, with a fifth paid at once and the rest over 4 years at ${writeNumber(rate(), 2)}%. 20/4/10 is an American rule and goes by pay before tax. Here it goes by net pay, so it allows less.`}
            />
          </InfoTipRow>
          <dl class={own.ledger}>
            <For each={rules()}>
              {(rule) => (
                <Row
                  name={rule.name}
                  amount={
                    rule.price === null ? 'no car' : `a car of ${whole(rule.price, currency())}`
                  }
                />
              )}
            </For>
          </dl>
        </section>
      </Show>
    </div>
  )
}
