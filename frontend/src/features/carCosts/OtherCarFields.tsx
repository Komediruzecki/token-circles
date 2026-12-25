/**
 * Another car's price on a slider, and a line under it with all it is worked out from, which opens
 * into the fields that change it: the same for a cheaper car, an electric one and the one on Afford.
 */
import { Show } from 'solid-js'
import { energyOf, typical, USED_CAR_FEE } from '../../../../shared/carCosts/typical'
import { otherStart } from '../../../../shared/carCosts/whatIf'
import { CAR_COSTS } from './carCosts.messages'
import styles from './CarCosts.module.css'
import {
  asTyped,
  hasRate,
  km,
  rateWords,
  typicalPrice,
  unitPrice,
  usedWords,
  whole,
  wholeCents,
  worthScale,
} from './carWords'
import { CAR_WORDS } from './carWords.messages'
import { FieldRow, Pick, Slider, SourceTip, TypedNumber } from './Fields'
import Line from './Line'
import { WHAT_IF } from './whatIf.messages'
import own from './WhatIf.module.css'
import { chargeLine, drivenLine, loanLine, yearsWords } from './whatIfWords'
import type { Source } from '../../../../shared/carCosts/typical'
import type { Asked, Bought } from '../../../../shared/carCosts/whatIf'
import type { OtherCar, OtherCarKey } from '../../../../shared/carCosts/whatIfPlan'
import type { NumberKind } from '../../core/typedNumber'
import type { CarPlanState } from './carPlanState'

/** The oldest car the list offers. */
const OLDEST_YEARS = 40
const LOAN_YEARS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]

/** What the field of its price is called. On Afford the car has a title above, so it is the price. */
const titleOf = (which: OtherCarKey): string =>
  which === 'another' ? WHAT_IF.price : WHAT_IF.otherCar(which)

export default function OtherCarFields(props: {
  which: OtherCarKey
  state: CarPlanState
  asked: Asked
  bought: Bought
}) {
  const currency = () => props.asked.currency
  const typed = () => props.state.draft().whatIf[props.which]
  const start = () => otherStart(props.which, props.asked)
  const field = (name: keyof OtherCar) => `whatIf.${props.which}.${name}`
  const error = (name: keyof OtherCar) => props.state.error(field(name))
  const money = (amount: number) => asTyped(amount, currency())
  const thisYear = () => Number(props.asked.today.slice(0, 4))
  const years = () => {
    const chosen = props.asked.plan.whatIf[props.which].registeredYear ?? start().registeredYear
    const list = Array.from({ length: OLDEST_YEARS + 1 }, (_, back) => thisYear() - back)
    return list.includes(chosen) ? list : [...list, chosen]
  }
  const rate = () => props.asked.plan.whatIf[props.which].loanRate ?? start().loanRate

  const Typing = (row: {
    name: Exclude<keyof OtherCar, 'registeredYear' | 'loanYears'>
    label: string
    decimals: number
    kind?: NumberKind
    write: (value: number) => string
    /** What it is without an answer, as the field would show it. */
    usual: string
    /** Where the typical figure comes from, and what its i is about. */
    tip?: { label: string; source: Source }
  }) => (
    <FieldRow label={row.label} about={titleOf(props.which)} tip={row.tip} error={error(row.name)}>
      {(control) => (
        <TypedNumber
          control={control}
          value={typed()[row.name]}
          decimals={row.decimals}
          kind={row.kind}
          write={row.write}
          placeholder={row.usual}
          testId={`car-${props.which}-${row.name}`}
          onChange={(value) => {
            props.state.setOther(props.which, { [row.name]: value })
          }}
          onLeave={() => {
            props.state.leave(field(row.name))
          }}
        />
      )}
    </FieldRow>
  )

  const words = (): [string, string?] => {
    const driven = drivenLine(props.bought)
    if (props.which === 'another' && props.bought.price > 0)
      return [loanLine(props.bought, rate(), currency()), driven]
    if (props.which === 'electric') return [driven, chargeLine(props.asked.plan, currency())]
    return [driven]
  }

  return (
    <div class={own.other}>
      <FieldRow
        label={titleOf(props.which)}
        error={error('price')}
        below={
          <Slider
            scale={worthScale(currency())}
            value={props.bought.price / 100}
            label={WHAT_IF.otherSlider(props.which)}
            valueText={money}
            testId={`car-${props.which}-slider`}
            onChange={(value) => {
              // Its lowest end is no price at all.
              props.state.setOther(props.which, { price: value > 0 ? value : null })
            }}
          />
        }
      >
        {(control) => (
          <TypedNumber
            control={control}
            value={typed().price}
            decimals={2}
            write={money}
            placeholder={
              props.bought.price > 0
                ? whole(Math.round(props.bought.price / 100), currency())
                : CAR_WORDS.notTyped
            }
            testId={`car-${props.which}-price`}
            onChange={(value) => {
              props.state.setOther(props.which, { price: value })
            }}
            onLeave={() => {
              props.state.leave(field('price'))
            }}
          />
        )}
      </FieldRow>
      <Line
        words={words()[0]}
        more={words()[1]}
        about={WHAT_IF.otherCar(props.which)}
        testId={`car-${props.which}-line`}
      >
        <Show when={props.which === 'another'}>
          <Typing
            name="down"
            label={WHAT_IF.down}
            decimals={2}
            write={money}
            usual={wholeCents(props.bought.down, currency())}
          />
          <FieldRow label={WHAT_IF.loan} about={titleOf(props.which)} error={error('loanYears')}>
            {(control) => (
              <Pick
                control={control}
                value={String(typed().loanYears ?? '')}
                typical={CAR_WORDS.typically({ answer: yearsWords(start().loanYears) })}
                options={LOAN_YEARS.map((n) => ({ value: String(n), label: yearsWords(n) }))}
                testId={`car-${props.which}-loanYears`}
                onChange={(value) => {
                  props.state.setOther(props.which, {
                    loanYears: value === '' ? null : Number(value),
                  })
                  props.state.saveNow()
                }}
              />
            )}
          </FieldRow>
          <Typing
            name="loanRate"
            label={CAR_COSTS.yearlyRate}
            decimals={2}
            kind="quantity"
            write={rateWords}
            usual={rateWords(start().loanRate)}
            tip={{ label: WHAT_IF.about('loanRate'), source: typical('loanRate') }}
          />
        </Show>
        <FieldRow
          label={CAR_COSTS.registered}
          about={titleOf(props.which)}
          error={error('registeredYear')}
        >
          {(control) => (
            <Pick
              control={control}
              value={String(typed().registeredYear ?? '')}
              typical={CAR_WORDS.typically({ answer: start().registeredYear })}
              options={years().map((year) => ({ value: String(year), label: String(year) }))}
              testId={`car-${props.which}-registeredYear`}
              onChange={(value) => {
                props.state.setOther(props.which, {
                  registeredYear: value === '' ? null : Number(value),
                })
                props.state.saveNow()
              }}
            />
          )}
        </FieldRow>
        <Typing
          name="kmPerYear"
          label={CAR_COSTS.distance}
          decimals={0}
          write={km}
          usual={km(props.bought.car.kmPerYear)}
        />
        <Show when={props.which === 'electric'}>
          <Typing
            name="use"
            label={CAR_COSTS.uses}
            decimals={2}
            kind="quantity"
            write={(value) => usedWords('electric', value)}
            usual={usedWords('electric', energyOf('electric').use.value)}
            tip={{ label: CAR_COSTS.about('uses'), source: energyOf('electric').use }}
          />
          <Typing
            name="energyPrice"
            label={CAR_COSTS.priceOfKwh}
            decimals={4}
            write={(value) => unitPrice(value, currency())}
            usual={
              hasRate(currency())
                ? unitPrice(typicalPrice('electric', currency()), currency())
                : CAR_WORDS.notTyped
            }
            tip={{ label: CAR_COSTS.about('kwh'), source: energyOf('electric').price }}
          />
        </Show>
        <Typing
          name="insurance"
          label={WHAT_IF.insurance}
          decimals={2}
          write={money}
          usual={wholeCents(props.bought.car.running.insurance.cents, currency())}
        />
        <div class={styles.fieldHead} data-test-id={`car-${props.which}-fee`}>
          <span class={styles.fieldName}>{WHAT_IF.usedFee}</span>
          <SourceTip label={WHAT_IF.about('usedFee')} source={USED_CAR_FEE} />
          <span class={styles.fieldValue}>{wholeCents(props.bought.fee, currency())}</span>
        </div>
      </Line>
    </div>
  )
}
