/**
 * The questions about the car. Five of them make a figure; the rest, folded, sharpen it. Each starts
 * from a typical answer, shown as the field's placeholder until the person types their own.
 */
import { createSignal, createUniqueId, Show } from 'solid-js'
import { addCalendarMonths } from '../../../../shared/calendarMonths'
import { registeredCar } from '../../../../shared/carCosts/plan'
import { CAR_POWERS, energyOf, goesByCo2, USUAL_CAR } from '../../../../shared/carCosts/typical'
import { formatDate } from '../../../../shared/dateFormat'
import ScaleRange from '../../components/ScaleRange'
import { activeIsReadOnly, activeIsTotalsOnly } from '../../core/profileAccess'
import { localToday } from '../../utils/period'
import { positionOf } from '../../utils/sliderScale'
import styles from './CarCosts.module.css'
import {
  carName,
  DISTANCE_SCALE,
  energyUnit,
  energyUnitLong,
  POWER_NAMES,
  sourceLink,
  sourceWords,
  typicalPrice,
  unitPrice,
  whole,
  worthScale,
} from './carWords'
import { FieldRow, Pick, TypedNumber } from './Fields'
import { boughtKm, loanWords } from './foundWords'
import { Chevron } from './icons'
import { writeNumber } from './typedNumber'
import type { Car } from '../../../../shared/carCosts/model'
import type { CarPower, Source } from '../../../../shared/carCosts/typical'
import type { SliderScale } from '../../utils/sliderScale'
import type { CarPlanState, Typed } from './carPlanState'
import type { Found } from './foundWords'

/** The oldest year the list offers. An older car's own year is added to it. */
const OLDEST = 1970

/** How long what a car is worth stands without its day. */
const WORTH_KEEPS_MONTHS = 6

/** A slider under an amount, drawn as one line up to its thumb. */
function Slider(props: {
  scale: SliderScale
  value: number
  label: string
  valueText: (value: number) => string
  onChange: (value: number) => void
  testId: string
}) {
  const along = () => (positionOf(props.scale, props.value) / props.scale.last) * 100
  return (
    <div class={styles.slider} style={{ '--along': `${along().toFixed(2)}%` }}>
      <ScaleRange
        scale={props.scale}
        value={props.value}
        onChange={props.onChange}
        valueText={props.valueText}
        ariaLabel={props.label}
        testId={props.testId}
        readOnlyOk
      />
    </div>
  )
}

export default function CarFields(props: {
  state: CarPlanState
  car: Car
  currency: string
  /** What the person's own entries say; null while they are not read. */
  found: Found | null
  headingRef?: (el: HTMLHeadingElement) => void
}) {
  const [folded, setFolded] = createSignal(true)
  const foldId = createUniqueId()
  const draft = () => props.state.draft()
  const power = () => draft().power ?? 'petrol'
  const thisYear = () => Number(localToday().slice(0, 4))
  const money = (amount: number) =>
    Number.isInteger(amount) ? whole(amount, props.currency) : unitPrice(amount, props.currency)
  const km = (value: number) => `${writeNumber(value)} km`

  const years = () => {
    const typed = props.state.plan().registeredYear
    const list = Array.from({ length: thisYear() - OLDEST + 1 }, (_, i) => thisYear() - i)
    return typed !== null && typed < OLDEST ? [...list, typed] : list
  }
  const usualYear = () => thisYear() - USUAL_CAR.ageYears
  /** The registration goes by CO2 only for some cars; the others are not asked for it. */
  const asksCo2 = () => goesByCo2(registeredCar(props.state.plan(), localToday()))
  const folds = () =>
    [
      'name',
      'use',
      'energyPrice',
      ...(power() === 'electric' ? [] : (['engineCc'] as const)),
      'powerKw',
      ...(asksCo2() ? (['co2'] as const) : []),
    ] as const
  const typedFolded = () =>
    folds().filter((field) => draft()[field] !== null && draft()[field] !== '').length

  /** The day the worth was typed, once that is a while ago. */
  const worthFrom = () => {
    const { worth, worthOn } = props.state.plan()
    if (worth === null || worthOn === null) return undefined
    return addCalendarMonths(worthOn, WORTH_KEEPS_MONTHS) < localToday()
      ? `From ${formatDate(worthOn)}`
      : undefined
  }

  /** The kilometres the ticked fuel buys, where the distance says something else. */
  const bought = () =>
    boughtKm(props.state.plan(), props.found, props.car.kmPerYear, props.currency)

  const loans = () => props.found?.entries.loans ?? []
  /** The loan that counts as the car's: a typed debt stands in front of one. */
  const loan = () => (draft().owed ? null : (props.found?.costs.loan ?? null))
  const owes = () => {
    if (draft().owed) return 'some'
    return loan() ? `loan:${loan()!.id}` : 'nothing'
  }

  const status = () => {
    if (activeIsTotalsOnly()) return 'Totals only: nothing here is saved'
    if (activeIsReadOnly()) return 'View only: nothing here is saved'
    if (props.state.status() === 'saving') return 'Saving'
    return props.state.status() === 'saved' ? 'Saved' : ''
  }

  /** A number field of the plan with the typical figure in its placeholder. */
  const Typing = (field: {
    name: 'use' | 'energyPrice' | 'engineCc' | 'powerKw' | 'co2'
    label: string
    decimals: number
    write: (value: number) => string
    usual?: string
    source?: Source
  }) => (
    <FieldRow
      label={field.label}
      tip={field.source ? sourceWords(field.source) : undefined}
      link={field.source ? sourceLink(field.source) : undefined}
      error={props.state.error(field.name)}
    >
      {(control) => (
        <TypedNumber
          control={control}
          value={draft()[field.name]}
          decimals={field.decimals}
          write={field.write}
          placeholder={field.usual ?? 'Not typed'}
          testId={`car-${field.name}`}
          onChange={(value) => {
            props.state.set(field.name, value)
          }}
          onLeave={() => {
            props.state.leave(field.name)
          }}
        />
      )}
    </FieldRow>
  )

  const owe = (change: Partial<Record<'amount' | 'rate' | 'months', Typed>>) => {
    const { amount, rate, months } = draft().owed ?? { amount: null, rate: null, months: null }
    props.state.setOwed({ amount, rate, months, ...change })
  }
  const OwedNumber = (field: {
    name: 'amount' | 'rate' | 'months'
    label: string
    decimals: number
    write: (value: number) => string
    example: string
  }) => (
    <FieldRow label={field.label} error={props.state.error(`owed.${field.name}`)}>
      {(control) => (
        <TypedNumber
          control={control}
          value={draft().owed?.[field.name] ?? null}
          decimals={field.decimals}
          write={field.write}
          placeholder={field.example}
          testId={`car-owed-${field.name}`}
          onChange={(value: Typed) => {
            owe({ [field.name]: value })
          }}
          onLeave={() => {
            props.state.leave(`owed.${field.name}`)
          }}
        />
      )}
    </FieldRow>
  )

  return (
    <section class={styles.section} data-test-id="car-fields">
      <div class={styles.head}>
        <h2 ref={(el) => props.headingRef?.(el)} tabindex="-1">
          {carName(props.state.plan())}
        </h2>
        <span class={styles.headEnd} role="status" data-test-id="car-status">
          {status()}
        </span>
      </div>
      <Show when={props.state.status() === 'failed'}>
        <p class={styles.failed} role="alert" data-test-id="car-save-failed">
          <span>{props.state.problem()}</span>
          <button
            type="button"
            class={styles.link}
            onClick={() => {
              props.state.saveNow()
            }}
          >
            Try again
          </button>
        </p>
      </Show>

      <div class={styles.fields}>
        <FieldRow
          label="Worth today"
          note={worthFrom()}
          error={props.state.error('worth')}
          below={
            <Slider
              scale={worthScale(props.currency)}
              value={props.car.worth / 100}
              label="Worth today, slider"
              valueText={money}
              testId="car-worth-slider"
              onChange={(value) => {
                props.state.setWorth(value)
              }}
            />
          }
        >
          {(control) => (
            <TypedNumber
              control={control}
              value={draft().worth}
              decimals={2}
              write={money}
              placeholder={whole(Math.round(props.car.worth / 100), props.currency)}
              testId="car-worth"
              onChange={(value) => {
                props.state.setWorth(value)
              }}
              onLeave={() => {
                props.state.leave('worth')
              }}
            />
          )}
        </FieldRow>

        <FieldRow
          label="Distance a year"
          error={props.state.error('kmPerYear')}
          below={
            <Slider
              scale={DISTANCE_SCALE}
              value={props.car.kmPerYear}
              label="Distance a year, slider"
              valueText={km}
              testId="car-km-slider"
              onChange={(value) => {
                props.state.set('kmPerYear', value)
              }}
            />
          }
          after={
            <Show when={bought()}>
              {(distance) => (
                <p class={styles.bought} data-test-id="car-bought">
                  <span>{`Your ${power() === 'electric' ? 'charging' : 'fuel'} buys about ${km(distance())}.`}</span>
                  <button
                    type="button"
                    class={styles.link}
                    data-read-only-ok=""
                    onClick={() => {
                      props.state.set('kmPerYear', distance())
                      props.state.saveNow()
                    }}
                  >
                    Use it
                  </button>
                </p>
              )}
            </Show>
          }
        >
          {(control) => (
            <TypedNumber
              control={control}
              value={draft().kmPerYear}
              decimals={0}
              write={km}
              placeholder={km(USUAL_CAR.kmPerYear)}
              testId="car-km"
              onChange={(value) => {
                props.state.set('kmPerYear', value)
              }}
              onLeave={() => {
                props.state.leave('kmPerYear')
              }}
            />
          )}
        </FieldRow>

        <FieldRow label="First registered" error={props.state.error('registeredYear')}>
          {(control) => (
            <Pick
              control={control}
              value={String(draft().registeredYear ?? '')}
              typical={`Typical, ${usualYear()}`}
              options={years().map((year) => ({ value: String(year), label: String(year) }))}
              testId="car-year"
              onChange={(year) => {
                props.state.set('registeredYear', year === '' ? null : Number(year))
                props.state.saveNow()
              }}
            />
          )}
        </FieldRow>

        <FieldRow label="Runs on">
          {(control) => (
            <Pick
              control={control}
              value={draft().power ?? ''}
              typical={`Typical, ${POWER_NAMES.petrol.toLowerCase()}`}
              options={CAR_POWERS.map((value) => ({ value, label: POWER_NAMES[value] }))}
              testId="car-power"
              onChange={(value) => {
                props.state.setPower(value === '' ? null : (value as CarPower))
                props.state.saveNow()
              }}
            />
          )}
        </FieldRow>

        <FieldRow label="Still owed">
          {(control) => (
            <Pick
              control={control}
              value={owes()}
              options={[
                { value: 'nothing', label: 'Nothing' },
                { value: 'some', label: 'An amount' },
                ...loans().map((one) => ({
                  value: `loan:${one.id}`,
                  label: loanWords(one, props.currency, props.found?.whose(one.profile)),
                })),
              ]}
              testId="car-owed"
              onChange={(value) => {
                props.state.setLoan(value.startsWith('loan:') ? Number(value.slice(5)) : null)
                if (value !== 'some') return
                props.state.setOwed({ amount: null, rate: null, months: null })
                props.state.saveNow()
              }}
            />
          )}
        </FieldRow>
        <Show when={draft().owed}>
          <div
            class={styles.within}
            role="group"
            aria-label="Still owed"
            onFocusOut={(event) => {
              const to = event.relatedTarget as Node | null
              if (!to || !event.currentTarget.contains(to)) props.state.leave('owed')
            }}
          >
            <OwedNumber
              name="amount"
              label="Amount"
              decimals={2}
              write={money}
              example={`like ${whole(4000, props.currency)}`}
            />
            <OwedNumber
              name="rate"
              label="Yearly rate"
              decimals={2}
              write={(rate) => `${writeNumber(rate, 2)}%`}
              example="like 5.4%"
            />
            <OwedNumber
              name="months"
              label="Payments left"
              decimals={0}
              write={(months) => writeNumber(months)}
              example="like 36"
            />
          </div>
        </Show>

        <button
          type="button"
          class={styles.fold}
          aria-expanded={!folded()}
          aria-controls={foldId}
          data-read-only-ok=""
          data-test-id="car-advanced"
          onClick={() => setFolded(!folded())}
        >
          Advanced
          <Show when={folded() && typedFolded() > 0}>
            <small>{typedFolded()} typed</small>
          </Show>
          <Chevron />
        </button>
        <div id={foldId} class={styles.within} hidden={folded()}>
          <Show when={!folded()}>
            <FieldRow label="Name" error={props.state.error('name')}>
              {(control) => (
                <input
                  id={control.id}
                  type="text"
                  class={styles.number}
                  autocomplete="off"
                  maxLength={40}
                  placeholder="Your car"
                  value={draft().name}
                  aria-invalid={control.invalid ? 'true' : undefined}
                  aria-describedby={control.describedBy}
                  data-test-id="car-name"
                  data-read-only-ok=""
                  onInput={(event) => {
                    props.state.set('name', event.currentTarget.value)
                  }}
                  onBlur={() => {
                    props.state.leave('name')
                  }}
                />
              )}
            </FieldRow>
            <Typing
              name="use"
              label="Uses for 100 km"
              decimals={2}
              write={(value) => `${writeNumber(value, 2)} ${energyUnit(power())}`}
              usual={`${writeNumber(energyOf(power()).use.value, 2)} ${energyUnit(power())}`}
              source={energyOf(power()).use}
            />
            <Typing
              name="energyPrice"
              label={`Price of a ${energyUnitLong(power())}`}
              decimals={4}
              write={(value) => unitPrice(value, props.currency)}
              usual={unitPrice(typicalPrice(power(), props.currency), props.currency)}
              source={energyOf(power()).price}
            />
            <Show when={power() !== 'electric'}>
              <Typing
                name="engineCc"
                label="Engine size"
                decimals={0}
                write={(value) => `${writeNumber(value)} cc`}
                usual={`${writeNumber(USUAL_CAR.engineCc)} cc`}
              />
            </Show>
            <Typing
              name="powerKw"
              label="Engine power"
              decimals={0}
              write={(value) => `${writeNumber(value)} kW`}
              usual={`${power() === 'electric' ? USUAL_CAR.electricPowerKw : USUAL_CAR.powerKw} kW`}
            />
            <Show when={asksCo2()}>
              <Typing
                name="co2"
                label="CO2 a kilometre"
                decimals={0}
                write={(value) => `${writeNumber(value)} g`}
              />
            </Show>
          </Show>
        </div>
      </div>
    </section>
  )
}
