/**
 * What if: the car beside selling it, a cheaper one, an electric one and driving less. The answer
 * stands first, then both months in dashes, then what the change is made of, and both sides in
 * figures. Every gap is the difference of the figures on the page.
 */
import { createMemo, For, Match, Show, Switch } from 'solid-js'
import {
  CHOICES,
  compare,
  lessKmOf,
  mixOf,
  needsOf,
  otherCar,
  owningAgainstMix,
  owningAgainstTaxi,
  YEARS,
} from '../../../../shared/carCosts/whatIf'
import { createChartBox } from '../../components/charts'
import { textWidth } from '../../components/charts/labelLayout'
import InfoTip, { InfoTipRow } from '../../components/InfoTip'
import MobileVerdictBar from '../calculatorsRedesign/MobileVerdictBar'
import styles from './CarCosts.module.css'
import { DISTANCE_SCALE, whole } from './carWords'
import Choices from './Choices'
import { FieldRow, Slider, TypedNumber } from './Fields'
import { Chevron } from './icons'
import Mix from './Mix'
import OtherCarFields from './OtherCarFields'
import Strips from './Strips'
import own from './WhatIf.module.css'
import {
  change,
  CHOICE_NAMES,
  km,
  lessOrMore,
  owningWords,
  shownOf,
  waitingWords,
  yearsWords,
} from './whatIfWords'
import type { Asked, Choice } from '../../../../shared/carCosts/whatIf'
import type { CarPlanState } from './carPlanState'
import type { ShownSide } from './whatIfWords'

/** The room a row's name needs beside its two figures. */
const NAME_ROOM = 118
const FIGURE_GAP = 20

export default function WhatIf(props: {
  state: CarPlanState
  asked: Asked
  choice: Choice
  years: number
  /** Nobody typed a car: the one it is set against is a typical one, and is named so. */
  typical: boolean
  onChoose: (choice: Choice) => void
  onYears: (years: number) => void
}) {
  let verdict: HTMLDivElement | undefined
  const currency = () => props.asked.currency
  const money = (units: number) => whole(units, currency())
  const all = createMemo(
    () =>
      Object.fromEntries(
        CHOICES.map((choice) => [
          choice,
          shownOf(compare(choice, props.asked, props.years), props.years),
        ])
      ) as Record<Choice, ReturnType<typeof shownOf>>
  )
  const shown = () => all()[props.choice]
  const needs = () => needsOf(props.choice, props.asked)
  const known = () => needs().length === 0
  const saved = () =>
    Object.fromEntries(
      CHOICES.map((choice) => [
        choice,
        needsOf(choice, props.asked).length > 0 ? null : all()[choice].month,
      ])
    ) as Record<Choice, number | null>
  const mix = createMemo(() => mixOf(props.asked))
  const month = ({ month: total, lost }: ShownSide) => ({ paid: total - lost, lost })
  const name = () => CHOICE_NAMES[props.choice]
  const big = () => money(Math.abs(shown().month))
  const mine = () => (props.typical ? 'Typical car' : 'Keep it')

  // ── Both sides in figures ─────────────────────────────────────────────────

  const NONE = '–'
  const worth = (side: ShownSide) => (side.worth === null ? NONE : money(side.worth))
  const rows = () => {
    const { keep, instead, today } = shown()
    return [
      { name: 'Costs you, average month', keep: money(keep.month), instead: money(instead.month) },
      { name: 'Leaves your account now', keep: money(keep.leaves), instead: money(instead.leaves) },
      {
        name: `Over ${yearsWords(props.years)}`,
        keep: money(keep.total),
        instead: money(instead.total),
      },
      ...(today === null
        ? []
        : [
            {
              name: today < 0 ? 'Put in today' : 'Money freed today',
              keep: NONE,
              instead: money(Math.abs(today)),
            },
          ]),
      {
        name: `Car worth in ${yearsWords(props.years)}`,
        keep: worth(keep),
        instead: worth(instead),
      },
    ]
  }
  const table = createChartBox({ width: 350, height: 0 })
  /** Whether a row's name goes above its two figures: long amounts on a narrow phone. */
  const stacked = () => {
    const widest = (texts: string[]) =>
      Math.max(...texts.map((text) => textWidth(text, 15, 500))) + FIGURE_GAP
    const taken =
      widest([mine(), ...rows().map((row) => row.keep)]) +
      widest([name(), ...rows().map((row) => row.instead)])
    return table.width() - taken < NAME_ROOM
  }

  return (
    <>
      <Show when={known()}>
        <MobileVerdictBar
          strip
          target={() => verdict}
          leftLabel={`${name()}, a month`}
          leftValue={change(shown().month, currency())}
          rightLabel={`Over ${yearsWords(props.years)}`}
          rightValue={change(shown().total, currency())}
          testId="car-what-if-bar"
        />
      </Show>
      <div class={own.columns}>
        <div class={own.lead}>
          <Choices
            chosen={props.choice}
            saved={saved()}
            currency={currency()}
            onChoose={props.onChoose}
          />
          <Show
            when={known()}
            fallback={
              <p class={own.waiting} data-test-id="car-waiting">
                {waitingWords(needs())}
              </p>
            }
          >
            <div class={own.verdict} ref={verdict} data-test-id="car-verdict-figures">
              <p class={styles.month} aria-live="polite">
                <Show when={shown().month !== 0} fallback={<strong>The same</strong>}>
                  <strong data-long={big().length > 10 ? '' : undefined} data-test-id="car-saved">
                    {big()}
                  </strong>
                </Show>
                <InfoTipRow as="span">
                  <span>
                    {shown().month === 0 ? 'a month' : `${lessOrMore(shown().month)} a month`}
                  </span>
                  <InfoTip
                    overhang
                    label="About the comparison"
                    text="Both sides are counted alike over the years chosen, in today's money: what you pay, the value lost, and what the money in the car would earn in a term deposit. A used car bought from a person has a fee, which is in here too."
                  />
                </InfoTipRow>
              </p>
              <p class={own.over}>
                <strong data-test-id="car-saved-total">{money(Math.abs(shown().total))}</strong>
                <span>{lessOrMore(shown().total)} over</span>
                <span class={own.years}>
                  <select
                    aria-label="Years compared"
                    data-read-only-ok=""
                    data-test-id="car-years"
                    onChange={(event) => {
                      props.onYears(Number(event.currentTarget.value))
                    }}
                  >
                    <For each={YEARS}>
                      {(years) => (
                        <option value={years} selected={years === props.years}>
                          {yearsWords(years)}
                        </option>
                      )}
                    </For>
                  </select>
                  <Chevron />
                </span>
              </p>
            </div>
            <Strips
              rows={[
                { name: mine(), month: month(shown().keep) },
                { name: name(), month: month(shown().instead) },
              ]}
              currency={currency()}
            />
          </Show>
        </div>

        <section class={own.inputs} aria-label={name()}>
          <Switch>
            <Match when={props.choice === 'sell'}>
              <Mix state={props.state} mix={mix()} currency={currency()} />
            </Match>
            <Match when={props.choice === 'less'}>
              <div class={styles.fields}>
                <FieldRow
                  label="Distance a year"
                  note={`Now ${km(props.asked.car.kmPerYear)}`}
                  error={props.state.error('whatIf.lessKm')}
                  below={
                    <Slider
                      scale={DISTANCE_SCALE}
                      value={lessKmOf(props.asked)}
                      label="Distance a year driving less, slider"
                      valueText={km}
                      testId="car-less-slider"
                      onChange={(lessKm) => {
                        props.state.setWhatIf({ lessKm })
                      }}
                    />
                  }
                >
                  {(control) => (
                    <TypedNumber
                      control={control}
                      value={props.state.draft().whatIf.lessKm}
                      decimals={0}
                      write={km}
                      placeholder={km(lessKmOf(props.asked))}
                      testId="car-less-km"
                      onChange={(lessKm) => {
                        props.state.setWhatIf({ lessKm })
                      }}
                      onLeave={() => {
                        props.state.leave('whatIf.lessKm')
                      }}
                    />
                  )}
                </FieldRow>
              </div>
            </Match>
            <Match when={props.choice === 'cheaper' ? ('cheaper' as const) : null} keyed>
              {(which) => <Another which={which} />}
            </Match>
            <Match when={props.choice === 'electric' ? ('electric' as const) : null} keyed>
              {(which) => <Another which={which} />}
            </Match>
          </Switch>
        </section>

        <Show when={known()}>
          <section class={own.sides} ref={table.ref}>
            <table data-stacked={stacked() ? '' : undefined} data-test-id="car-sides">
              <caption class={styles.unseen}>
                {mine()}, or {name().toLowerCase()}
              </caption>
              <thead>
                <tr>
                  <td />
                  <th scope="col">{mine()}</th>
                  <th scope="col">{name()}</th>
                </tr>
              </thead>
              <tbody>
                <For each={rows()}>
                  {(row) => (
                    <tr>
                      <th scope="row">{row.name}</th>
                      <td>{row.keep}</td>
                      <td>{row.instead}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </section>
        </Show>

        <Show when={props.choice === 'sell' && known()}>
          <section class={styles.section} data-test-id="car-owning">
            <InfoTipRow class={styles.head}>
              <h2>When owning costs less</h2>
              <InfoTip
                label="About when owning costs less"
                text="The distance a month from which the car is the cheaper way. As it grows, the taxis and rented days of your mix grow with it, and the passes stay."
              />
            </InfoTipRow>
            <dl class={own.ledger}>
              <div>
                <dt>Against taxis alone</dt>
                <dd>{owningWords(owningAgainstTaxi(props.asked, mix(), props.years))}</dd>
              </div>
              <div>
                <dt>Against this mix</dt>
                <dd>{owningWords(owningAgainstMix(props.asked, mix(), props.years))}</dd>
              </div>
              <div>
                <dt>You drive</dt>
                <dd>{km(Math.round(props.asked.car.kmPerYear / 12))} a month</dd>
              </div>
            </dl>
          </section>
        </Show>
      </div>
    </>
  )

  function Another(other: { which: 'cheaper' | 'electric' }) {
    return (
      <OtherCarFields
        which={other.which}
        state={props.state}
        asked={props.asked}
        bought={otherCar(other.which, props.asked)}
      />
    )
  }
}
