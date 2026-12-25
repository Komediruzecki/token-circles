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
import { slots, withSlots } from '../../core/richText'
import MobileVerdictBar from '../calculatorsRedesign/MobileVerdictBar'
import { CAR_COSTS } from './carCosts.messages'
import styles from './CarCosts.module.css'
import { DISTANCE_SCALE, km, whole } from './carWords'
import { CAR_WORDS } from './carWords.messages'
import Choices from './Choices'
import { FieldRow, Slider, TypedNumber } from './Fields'
import { Chevron } from './icons'
import Mix from './Mix'
import OtherCarFields from './OtherCarFields'
import Strips from './Strips'
import { WHAT_IF } from './whatIf.messages'
import own from './WhatIf.module.css'
import { change, owningWords, shownOf, waitingWords, yearsWords } from './whatIfWords'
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
  const name = () => WHAT_IF.choice(props.choice)
  const big = () => money(Math.abs(shown().month))
  const mine = () => (props.typical ? WHAT_IF.typicalCar : WHAT_IF.keep)

  const monthWords = () => {
    if (shown().month === 0) return WHAT_IF.month
    return shown().month < 0 ? WHAT_IF.moreMonth : WHAT_IF.lessMonth
  }
  /** Asked again only where its words change: the years stand in it, and keep the focus. */
  const overWords = createMemo(() =>
    (shown().total < 0 ? WHAT_IF.moreOver : WHAT_IF.lessOver)(slots('amount', 'years'))
  )
  const yearsCompared = (
    <span class={own.years}>
      <select
        aria-label={WHAT_IF.yearsCompared}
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
  )

  // ── Both sides in figures ─────────────────────────────────────────────────

  const NONE = '–'
  const worth = (side: ShownSide) => (side.worth === null ? NONE : money(side.worth))
  const rows = () => {
    const { keep, instead, today } = shown()
    return [
      { name: WHAT_IF.costsMonth, keep: money(keep.month), instead: money(instead.month) },
      { name: WHAT_IF.leavesNow, keep: money(keep.leaves), instead: money(instead.leaves) },
      {
        name: WHAT_IF.over({ years: yearsWords(props.years) }),
        keep: money(keep.total),
        instead: money(instead.total),
      },
      ...(today === null
        ? []
        : [
            {
              name: today < 0 ? WHAT_IF.putIn : WHAT_IF.freed,
              keep: NONE,
              instead: money(Math.abs(today)),
            },
          ]),
      {
        name: WHAT_IF.worthIn({ years: yearsWords(props.years) }),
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
          leftLabel={WHAT_IF.choiceMonth({ choice: name() })}
          leftValue={change(shown().month, currency())}
          rightLabel={WHAT_IF.over({ years: yearsWords(props.years) })}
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
                <Show when={shown().month !== 0} fallback={<strong>{WHAT_IF.same}</strong>}>
                  <strong data-long={big().length > 10 ? '' : undefined} data-test-id="car-saved">
                    {big()}
                  </strong>
                </Show>
                <InfoTipRow as="span">
                  <span>{monthWords()}</span>
                  <InfoTip overhang label={WHAT_IF.aboutComparison} text={WHAT_IF.comparisonTip} />
                </InfoTipRow>
              </p>
              <p class={own.over}>
                {withSlots(overWords(), {
                  amount: () => (
                    <strong data-test-id="car-saved-total">{money(Math.abs(shown().total))}</strong>
                  ),
                  years: () => yearsCompared,
                })}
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
                  label={CAR_COSTS.distance}
                  note={WHAT_IF.now({ distance: km(props.asked.car.kmPerYear) })}
                  error={props.state.error('whatIf.lessKm')}
                  below={
                    <Slider
                      scale={DISTANCE_SCALE}
                      value={lessKmOf(props.asked)}
                      label={WHAT_IF.lessSlider}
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
                {WHAT_IF.sides(props.choice, { now: mine() })}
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
              <h2>{WHAT_IF.owning}</h2>
              <InfoTip label={WHAT_IF.aboutOwning} text={WHAT_IF.owningTip} />
            </InfoTipRow>
            <dl class={own.ledger}>
              <div>
                <dt>{WHAT_IF.againstTaxis}</dt>
                <dd>{owningWords(owningAgainstTaxi(props.asked, mix(), props.years))}</dd>
              </div>
              <div>
                <dt>{WHAT_IF.againstMix}</dt>
                <dd>{owningWords(owningAgainstMix(props.asked, mix(), props.years))}</dd>
              </div>
              <div>
                <dt>{WHAT_IF.youDrive}</dt>
                <dd>
                  {CAR_WORDS.aMonth({ amount: km(Math.round(props.asked.car.kmPerYear / 12)) })}
                </dd>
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
