/**
 * The questions about the car. Five of them make a figure; the rest, folded, sharpen it. Each starts
 * from a typical answer, shown as the field's placeholder until the person types their own.
 */
import { createSignal, createUniqueId, Show } from 'solid-js'
import { addCalendarMonths } from '../../../../shared/calendarMonths'
import { registeredCar } from '../../../../shared/carCosts/plan'
import { CAR_POWERS, energyOf, goesByCo2, USUAL_CAR } from '../../../../shared/carCosts/typical'
import { formatDate } from '../../../../shared/dateFormat'
import { writeNumber } from '../../core/typedNumber'
import { localToday } from '../../utils/period'
import { CAR_COSTS } from './carCosts.messages'
import styles from './CarCosts.module.css'
import {
  carName,
  DISTANCE_SCALE,
  km,
  rateWords,
  typicalPrice,
  unitPrice,
  usedWords,
  whole,
  worthScale,
} from './carWords'
import { CAR_WORDS } from './carWords.messages'
import { FieldRow, Pick, Slider, TypedNumber } from './Fields'
import { boughtKm, loanWords } from './foundWords'
import { Chevron } from './icons'
import { SaveFailed, statusWords } from './SaveState'
import type { Car } from '../../../../shared/carCosts/model'
import type { CarPower, Source } from '../../../../shared/carCosts/typical'
import type { NumberKind } from '../../core/typedNumber'
import type { CarPlanState, Typed } from './carPlanState'
import type { Found } from './foundWords'

/** The oldest year the list offers. An older car's own year is added to it. */
const OLDEST = 1970

/** How long what a car is worth stands without its day. */
const WORTH_KEEPS_MONTHS = 6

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
      ? CAR_COSTS.worthFrom({ date: formatDate(worthOn) })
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

  /** A number field of the plan with the typical figure in its placeholder. */
  const Typing = (field: {
    name: 'use' | 'energyPrice' | 'engineCc' | 'powerKw' | 'co2'
    label: string
    decimals: number
    kind?: NumberKind
    write: (value: number) => string
    usual?: string
    /** Where the typical figure comes from, and what its i is about. */
    tip?: { label: string; source: Source }
  }) => (
    <FieldRow label={field.label} tip={field.tip} error={props.state.error(field.name)}>
      {(control) => (
        <TypedNumber
          control={control}
          value={draft()[field.name]}
          decimals={field.decimals}
          kind={field.kind}
          write={field.write}
          placeholder={field.usual ?? CAR_WORDS.notTyped}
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
    kind?: NumberKind
    write: (value: number) => string
    example: string
  }) => (
    <FieldRow label={field.label} error={props.state.error(`owed.${field.name}`)}>
      {(control) => (
        <TypedNumber
          control={control}
          value={draft().owed?.[field.name] ?? null}
          decimals={field.decimals}
          kind={field.kind}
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
          {statusWords(props.state)}
        </span>
      </div>
      <SaveFailed state={props.state} />

      <div class={styles.fields}>
        <FieldRow
          label={CAR_COSTS.worth}
          note={worthFrom()}
          error={props.state.error('worth')}
          below={
            <Slider
              scale={worthScale(props.currency)}
              value={props.car.worth / 100}
              label={CAR_COSTS.worthSlider}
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
          label={CAR_COSTS.distance}
          error={props.state.error('kmPerYear')}
          below={
            <Slider
              scale={DISTANCE_SCALE}
              value={props.car.kmPerYear}
              label={CAR_COSTS.distanceSlider}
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
                  <span>
                    {power() === 'electric'
                      ? CAR_COSTS.chargingBuys({ distance: km(distance()) })
                      : CAR_COSTS.fuelBuys({ distance: km(distance()) })}
                  </span>
                  <button
                    type="button"
                    class={styles.link}
                    data-read-only-ok=""
                    onClick={() => {
                      props.state.set('kmPerYear', distance())
                      props.state.saveNow()
                    }}
                  >
                    {CAR_COSTS.useIt}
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

        <FieldRow label={CAR_COSTS.registered} error={props.state.error('registeredYear')}>
          {(control) => (
            <Pick
              control={control}
              value={String(draft().registeredYear ?? '')}
              typical={CAR_WORDS.typically({ answer: usualYear() })}
              options={years().map((year) => ({ value: String(year), label: String(year) }))}
              testId="car-year"
              onChange={(year) => {
                props.state.set('registeredYear', year === '' ? null : Number(year))
                props.state.saveNow()
              }}
            />
          )}
        </FieldRow>

        <FieldRow label={CAR_COSTS.runsOn}>
          {(control) => (
            <Pick
              control={control}
              value={draft().power ?? ''}
              typical={CAR_COSTS.typicalPetrol}
              options={CAR_POWERS.map((value) => ({ value, label: CAR_WORDS.power(value) }))}
              testId="car-power"
              onChange={(value) => {
                props.state.setPower(value === '' ? null : (value as CarPower))
                props.state.saveNow()
              }}
            />
          )}
        </FieldRow>

        <FieldRow label={CAR_COSTS.owed}>
          {(control) => (
            <Pick
              control={control}
              value={owes()}
              options={[
                { value: 'nothing', label: CAR_COSTS.owesNothing },
                { value: 'some', label: CAR_COSTS.owesSome },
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
            aria-label={CAR_COSTS.owed}
            onFocusOut={(event) => {
              const to = event.relatedTarget as Node | null
              if (!to || !event.currentTarget.contains(to)) props.state.leave('owed')
            }}
          >
            <OwedNumber
              name="amount"
              label={CAR_COSTS.amount}
              decimals={2}
              write={money}
              example={CAR_COSTS.like({ example: whole(4000, props.currency) })}
            />
            <OwedNumber
              name="rate"
              label={CAR_COSTS.yearlyRate}
              decimals={2}
              kind="quantity"
              write={rateWords}
              example={CAR_COSTS.like({ example: rateWords(5.4) })}
            />
            <OwedNumber
              name="months"
              label={CAR_COSTS.paymentsLeft}
              decimals={0}
              write={(months) => writeNumber(months)}
              example={CAR_COSTS.like({ example: writeNumber(36) })}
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
          {CAR_COSTS.advanced}
          <Show when={folded() && typedFolded() > 0}>
            <small>{CAR_COSTS.typed(typedFolded())}</small>
          </Show>
          <Chevron />
        </button>
        <div id={foldId} class={styles.within} hidden={folded()}>
          <Show when={!folded()}>
            <FieldRow label={CAR_COSTS.name} error={props.state.error('name')}>
              {(control) => (
                <input
                  id={control.id}
                  type="text"
                  class={styles.number}
                  autocomplete="off"
                  maxLength={40}
                  placeholder={CAR_WORDS.yourCar}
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
              label={CAR_COSTS.uses}
              decimals={2}
              kind="quantity"
              write={(value) => usedWords(power(), value)}
              usual={usedWords(power(), energyOf(power()).use.value)}
              tip={{ label: CAR_COSTS.about('uses'), source: energyOf(power()).use }}
            />
            <Typing
              name="energyPrice"
              label={power() === 'electric' ? CAR_COSTS.priceOfKwh : CAR_COSTS.priceOfLitre}
              decimals={4}
              write={(value) => unitPrice(value, props.currency)}
              usual={unitPrice(typicalPrice(power(), props.currency), props.currency)}
              tip={{
                label: CAR_COSTS.about(power() === 'electric' ? 'kwh' : 'litre'),
                source: energyOf(power()).price,
              }}
            />
            <Show when={power() !== 'electric'}>
              <Typing
                name="engineCc"
                label={CAR_COSTS.engineSize}
                decimals={0}
                write={(value) => CAR_WORDS.cc({ n: writeNumber(value) })}
                usual={CAR_WORDS.cc({ n: writeNumber(USUAL_CAR.engineCc) })}
              />
            </Show>
            <Typing
              name="powerKw"
              label={CAR_COSTS.enginePower}
              decimals={0}
              write={(value) => CAR_WORDS.kw({ n: writeNumber(value) })}
              usual={CAR_WORDS.kw({
                n: power() === 'electric' ? USUAL_CAR.electricPowerKw : USUAL_CAR.powerKw,
              })}
            />
            <Show when={asksCo2()}>
              <Typing
                name="co2"
                label={CAR_COSTS.co2}
                decimals={0}
                write={(value) => CAR_WORDS.grams({ n: writeNumber(value) })}
              />
            </Show>
          </Show>
        </div>
      </div>
    </section>
  )
}
