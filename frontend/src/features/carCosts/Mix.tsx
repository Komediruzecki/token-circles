/** Getting around without a car: how many passes, how far by taxi, how many rented days a month. */
import { createUniqueId } from 'solid-js'
import { CITIES, typical, USUAL_MIX } from '../../../../shared/carCosts/typical'
import { passFigure } from '../../../../shared/carCosts/whatIf'
import { MOST } from '../../../../shared/carCosts/whatIfPlan'
import { convertWithStaticRates } from '../../../../shared/transactionPageRequest'
import { writeNumber } from '../../core/typedNumber'
import styles from './CarCosts.module.css'
import { asTyped, km } from './carWords'
import { CAR_WORDS } from './carWords.messages'
import { FieldRow, Pick, TypedNumber } from './Fields'
import Line from './Line'
import { WHAT_IF } from './whatIf.messages'
import own from './WhatIf.module.css'
import { CITY_NAMES, passLine, rentLine, taxiLine } from './whatIfWords'
import type { JSX } from 'solid-js'
import type { City, Source } from '../../../../shared/carCosts/typical'
import type { Mix as MixOf } from '../../../../shared/carCosts/whatIf'
import type { CarPlanState } from './carPlanState'

/** A taxi's kilometres go by this many a press. */
const TAXI_STEP = 20

function Stepper(props: {
  name: string
  /** What its two buttons are called. */
  less: string
  more: string
  value: number
  shown: string
  step: number
  most: number
  onChange: (value: number) => void
  testId: string
}) {
  const id = createUniqueId()
  const Press = (button: { by: number; label: string; children: JSX.Element }) => {
    const next = () => Math.max(0, Math.min(props.most, props.value + button.by))
    // Not `disabled`: at its end the button keeps the focus it has.
    const spent = () => next() === props.value
    return (
      <button
        type="button"
        class={own.press}
        aria-label={button.label}
        aria-disabled={spent()}
        data-read-only-ok=""
        data-test-id={`${props.testId}-${button.by < 0 ? 'less' : 'more'}`}
        onClick={() => {
          if (!spent()) props.onChange(next())
        }}
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
          stroke-linecap="round"
          aria-hidden="true"
        >
          {button.children}
        </svg>
      </button>
    )
  }
  return (
    <div class={own.stepper} role="group" aria-labelledby={id}>
      <span id={id}>{props.name}</span>
      <Press by={-props.step} label={props.less}>
        <path d="M6 12h12" />
      </Press>
      <output data-test-id={props.testId}>{props.shown}</output>
      <Press by={props.step} label={props.more}>
        <path d="M6 12h12M12 6v12" />
      </Press>
    </div>
  )
}

export default function Mix(props: { state: CarPlanState; mix: MixOf; currency: string }) {
  const typed = () => props.state.draft().whatIf
  const money = (amount: number) => asTyped(amount, props.currency)
  /** A price in the person's currency, as its field shows it without an answer. */
  const usual = (euros: number) => {
    const amount = convertWithStaticRates(euros, 'EUR', props.currency)
    return amount === null ? CAR_WORDS.notTyped : money(Math.round(amount * 100) / 100)
  }

  const Price = (row: {
    name: 'passPrice' | 'taxiPrice' | 'taxiStart' | 'rentPrice'
    label: string
    source: Source & { value: number }
  }) => (
    <FieldRow
      label={row.label}
      tip={{ label: WHAT_IF.about(row.name), source: row.source }}
      error={props.state.error(`whatIf.${row.name}`)}
    >
      {(control) => (
        <TypedNumber
          control={control}
          value={typed()[row.name]}
          decimals={2}
          write={money}
          placeholder={usual(row.source.value)}
          testId={`car-mix-${row.name}`}
          onChange={(value) => {
            props.state.setWhatIf({ [row.name]: value })
          }}
          onLeave={() => {
            props.state.leave(`whatIf.${row.name}`)
          }}
        />
      )}
    </FieldRow>
  )
  const city = () => props.state.plan().whatIf.passCity ?? USUAL_MIX.city

  return (
    <div class={styles.fields} data-test-id="car-mix">
      <div>
        <Stepper
          name={WHAT_IF.pass}
          less={WHAT_IF.passLess}
          more={WHAT_IF.passMore}
          value={props.mix.passes}
          shown={writeNumber(props.mix.passes)}
          step={1}
          most={MOST.passes}
          testId="car-passes"
          onChange={(passes) => {
            props.state.setWhatIf({ passes })
          }}
        />
        <Line
          words={passLine(props.mix, props.state.plan(), props.currency)}
          about={WHAT_IF.passCosts}
          testId="car-pass-line"
        >
          <FieldRow label={WHAT_IF.city}>
            {(control) => (
              <Pick
                control={control}
                value={typed().passCity ?? ''}
                typical={CAR_WORDS.typically({ answer: CITY_NAMES[USUAL_MIX.city] })}
                options={CITIES.map((one) => ({ value: one, label: CITY_NAMES[one] }))}
                testId="car-mix-passCity"
                onChange={(value) => {
                  // Another city's pass has another price than the one typed.
                  props.state.setWhatIf({
                    passCity: value === '' ? null : (value as City),
                    passPrice: null,
                  })
                  props.state.saveNow()
                }}
              />
            )}
          </FieldRow>
          <Price name="passPrice" label={WHAT_IF.passPrice} source={passFigure(city())} />
        </Line>
      </div>
      <div>
        <Stepper
          name={WHAT_IF.taxi}
          less={WHAT_IF.taxiLess}
          more={WHAT_IF.taxiMore}
          value={props.mix.taxiKm}
          shown={km(props.mix.taxiKm)}
          step={TAXI_STEP}
          most={MOST.taxiKm}
          testId="car-taxi"
          onChange={(taxiKm) => {
            props.state.setWhatIf({ taxiKm })
          }}
        />
        <Line
          words={taxiLine(props.mix, props.currency)}
          about={WHAT_IF.taxiCosts}
          testId="car-taxi-line"
        >
          <Price name="taxiPrice" label={WHAT_IF.taxiPrice} source={typical('taxiKm')} />
          <Price name="taxiStart" label={WHAT_IF.taxiStart} source={typical('taxiStart')} />
        </Line>
      </div>
      <div>
        <Stepper
          name={WHAT_IF.rent}
          less={WHAT_IF.rentLess}
          more={WHAT_IF.rentMore}
          value={props.mix.rentDays}
          shown={WHAT_IF.days(props.mix.rentDays)}
          step={1}
          most={MOST.rentDays}
          testId="car-rent"
          onChange={(rentDays) => {
            props.state.setWhatIf({ rentDays })
          }}
        />
        <Line
          words={rentLine(props.mix, props.currency)}
          about={WHAT_IF.rentCosts}
          testId="car-rent-line"
        >
          <Price name="rentPrice" label={WHAT_IF.rentPrice} source={typical('rentDay')} />
        </Line>
      </div>
    </div>
  )
}
