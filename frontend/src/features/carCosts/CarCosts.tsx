/**
 * Car Costs: what a car really costs its owner, by the month, by the kilometre and by the year.
 *
 * A figure stands there from the first visit, made of typical costs, and each answer replaces one of
 * them. Until a profile has a car the questions come first; after that the figure does. The
 * arithmetic is shared/carCosts, which the tests of both runtimes run too; this page only shows it.
 */
import { createMemo, createSignal, Match, Show, Switch } from 'solid-js'
import { carFigures, carReadings, carYear } from '../../../../shared/carCosts/model'
import { carFromPlan } from '../../../../shared/carCosts/plan'
import { GlobalHeaderActions } from '../../components/GlobalUtility/GlobalHeaderActions'
import InfoTip, { InfoTipRow } from '../../components/InfoTip'
import PageFailure from '../../components/PageFailure'
import PageTitle from '../../components/PageTitle'
import { usePagePalette } from '../../core/palette'
import { localToday } from '../../utils/period'
import { useBaseCurrency } from '../calculatorsRedesign/calcHelpers'
import MobileVerdictBar from '../calculatorsRedesign/MobileVerdictBar'
import shell from '../redesignShell/RedesignShell.module.css'
import styles from './CarCosts.module.css'
import CarFields from './CarFields'
import { createCarPlan } from './carPlanState'
import { carName, kmWords, whole } from './carWords'
import Parts from './Parts'
import Road from './Road'
import YearReadings from './YearReadings'
import type { CarPartKey } from '../../../../shared/carCosts/model'

const PAGE = 'carCosts'

export default function CarCosts() {
  const palette = usePagePalette(PAGE)
  const currency = useBaseCurrency(PAGE)
  const state = createCarPlan(PAGE)
  const [lit, setLit] = createSignal<CarPartKey | null>(null)
  let figure: HTMLDivElement | undefined
  let heading: HTMLHeadingElement | undefined

  const car = createMemo(() => carFromPlan(state.plan(), localToday(), currency()))
  const figures = createMemo(() => carFigures(car()))
  const words = createMemo(() => kmWords(figures().km, currency()))
  /** Whole units, from the figures on the page, so that each reading is the sum of what it shows. */
  const year = createMemo(() => ({
    kept: Math.round(carReadings(car()).kept / 100),
    paid: figures().year.paid,
    lost: figures().year.lost,
  }))

  const edit = () => {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    heading?.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' })
    heading?.focus({ preventScroll: true })
  }

  const Figure = () => (
    <div ref={figure} data-test-id="car-figure">
      <Show
        when={state.fresh()}
        fallback={
          <p class={styles.which}>
            <span>{carName(state.plan())}</span>
            <button
              type="button"
              class={styles.link}
              data-read-only-ok=""
              data-test-id="car-edit"
              onClick={edit}
            >
              Edit
            </button>
          </p>
        }
      >
        <h2 class={styles.soFar}>
          {figures().parts.some((part) => part.source === 'typical')
            ? 'So far, with typical costs'
            : 'So far'}
        </h2>
      </Show>
      <p class={styles.month}>
        <strong data-test-id="car-month">{whole(figures().month.total, currency())}</strong>
        <InfoTipRow as="span">
          <span>a month</span>
          <InfoTip
            overhang
            label="About the figure a month"
            text="The twelve months ahead, divided by twelve: what you pay for the car, the interest on what you owe, the value it loses, and what your money in it would earn in a term deposit. Repaying a loan isn't counted, because it buys a car you own."
          />
        </InfoTipRow>
      </p>
      <p class={styles.others}>
        <span data-test-id="car-km-cost">{words().long(figures().km.total)} a kilometre</span>
        <span data-test-id="car-year-cost">{whole(figures().year.total, currency())} a year</span>
      </p>
    </div>
  )

  const Lead = () => (
    <div class={styles.lead}>
      <Figure />
      <Show when={figures().km.total > 0}>
        <Road
          figures={figures()}
          power={state.plan().power ?? 'petrol'}
          words={words()}
          lit={lit()}
        />
      </Show>
      <Show when={year().kept !== year().lost}>
        <YearReadings year={year()} currency={currency()} />
      </Show>
    </div>
  )
  const Fields = () => (
    <CarFields
      state={state}
      car={car()}
      currency={currency()}
      headingRef={(el) => {
        heading = el
      }}
    />
  )
  const List = () => (
    <Parts
      state={state}
      car={car()}
      parts={carYear(car())}
      figures={figures()}
      words={words()}
      currency={currency()}
      onLight={setLit}
    />
  )

  return (
    <div
      class={`${shell.page} ${styles.page}`}
      data-palette={palette}
      data-test-id="car-costs-page"
    >
      <header class={shell.pageHeader}>
        <div class={shell.titleWrap}>
          <PageTitle data-tour="calc-car">Car Costs</PageTitle>
        </div>
        <div class={shell.headerRight}>
          <GlobalHeaderActions page={PAGE} />
        </div>
      </header>

      <Switch>
        <Match when={state.phase() === 'failed'}>
          <PageFailure error={state.loadError()} onRetry={state.reload} />
        </Match>
        <Match when={state.phase() === 'loading'}>
          <div class={styles.loading} data-test-id="loading-state" aria-busy="true" />
        </Match>
        <Match when={state.phase() === 'ready'}>
          <MobileVerdictBar
            target={() => figure}
            away
            leftLabel="A month"
            leftValue={whole(figures().month.total, currency())}
            rightLabel="A kilometre"
            rightValue={words().long(figures().km.total)}
            testId="car-verdict"
          />
          <div class={styles.columns}>
            <Show
              when={state.fresh()}
              fallback={
                <>
                  <Lead />
                  <List />
                  <Fields />
                </>
              }
            >
              <Fields />
              <Lead />
              <List />
            </Show>
          </div>
        </Match>
      </Switch>
    </div>
  )
}
