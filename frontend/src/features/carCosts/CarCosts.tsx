/**
 * Car Costs: what a car really costs its owner, by the month, by the kilometre and by the year.
 *
 * A figure stands there from the first visit, made of typical costs, and each answer replaces one of
 * them. Until a profile has a car the questions come first; after that the figure does. What if and
 * Afford are tabs of the page, each with an address of its own (carRoute.ts), and go by the same
 * car. The arithmetic is shared/carCosts, which the tests of both runtimes run too; this page only
 * shows it.
 */
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  Match,
  onCleanup,
  Show,
  Switch,
} from 'solid-js'
import { foundCosts, foundRows } from '../../../../shared/carCosts/entries'
import { carFigures, carReadings, carYear } from '../../../../shared/carCosts/model'
import { carFromPlan } from '../../../../shared/carCosts/plan'
import { GlobalHeaderActions } from '../../components/GlobalUtility/GlobalHeaderActions'
import InfoTip, { InfoTipRow } from '../../components/InfoTip'
import PageFailure from '../../components/PageFailure'
import PageTitle from '../../components/PageTitle'
import { profileNameOf } from '../../components/ProfileOwnerBadge'
import { householdProfileIds } from '../../core/apiProfileScope'
import { usePageActive } from '../../core/pageVisibility'
import { usePagePalette } from '../../core/palette'
import { localToday } from '../../utils/period'
import { useBaseCurrency } from '../calculatorsRedesign/calcHelpers'
import MobileVerdictBar from '../calculatorsRedesign/MobileVerdictBar'
import shell from '../redesignShell/RedesignShell.module.css'
import Afford from './Afford'
import styles from './CarCosts.module.css'
import { createCarEntries } from './carEntriesState'
import CarFields from './CarFields'
import { createCarPlan } from './carPlanState'
import { CAR_TABS, carHash, carTabOf, TAB_NAMES } from './carRoute'
import { carName, kmWords, whole } from './carWords'
import FoundRow from './Found'
import FoundSheet from './FoundSheet'
import Parts from './Parts'
import Road from './Road'
import { SaveFailed, statusWords } from './SaveState'
import WhatIf from './WhatIf'
import YearReadings from './YearReadings'
import type { CarPick } from '../../../../shared/carCosts/entries'
import type { CarPartKey } from '../../../../shared/carCosts/model'
import type { Asked, Choice } from '../../../../shared/carCosts/whatIf'
import type { CarTab } from './carRoute'
import type { Found } from './foundWords'

const PAGE = 'carCosts'

/** Two columns, as the stylesheet has them. */
const WIDE = '(min-width: 1024px)'

function createWide() {
  const query = window.matchMedia(WIDE)
  const [wide, setWide] = createSignal(query.matches)
  const change = () => setWide(query.matches)
  query.addEventListener('change', change)
  onCleanup(() => {
    query.removeEventListener('change', change)
  })
  return wide
}

/** The tab the address names, kept up with Back, Forward and links. */
function createTab() {
  const [tab, setTab] = createSignal<CarTab>(carTabOf(window.location.hash) ?? 'costs')
  const follow = () => {
    const named = carTabOf(window.location.hash)
    if (named) setTab(named)
  }
  window.addEventListener('hashchange', follow)
  onCleanup(() => {
    window.removeEventListener('hashchange', follow)
  })
  return tab
}

export default function CarCosts() {
  const palette = usePagePalette(PAGE)
  const currency = useBaseCurrency(PAGE)
  const state = createCarPlan(PAGE)
  const own = createCarEntries(PAGE)
  const wide = createWide()
  const tab = createTab()
  const [choice, setChoice] = createSignal<Choice>('sell')
  const [years, setYears] = createSignal(5)
  const [lit, setLit] = createSignal<CarPartKey | null>(null)
  const [listOpen, setListOpen] = createSignal(false)
  let figure: HTMLDivElement | undefined
  let heading: HTMLHeadingElement | undefined
  let opener: HTMLButtonElement | undefined

  // The list is drawn at the end of the document, so leaving the page or its tab has to shut it.
  const active = usePageActive(PAGE)
  createEffect(() => {
    if (!active() || tab() !== 'costs') setListOpen(false)
  })

  /** The picks alone, so that typing elsewhere does not go through the entries again. */
  const picks = createMemo<readonly CarPick[]>(() => state.plan().picks, [], {
    equals: (before, now) => JSON.stringify(before) === JSON.stringify(now),
  })
  const found = createMemo<Found | null>(() => {
    const entries = own.found()
    if (!entries) return null
    return {
      entries,
      rows: foundRows(entries, picks()),
      costs: foundCosts(entries, picks()),
      whose: (profile) =>
        profile !== null && householdProfileIds().length > 1 ? (profileNameOf(profile) ?? '') : '',
      openList: () => setListOpen(true),
    }
  })
  /**
   * A figure made of entries waits for them, or it would stand there for a moment with typical
   * costs in their place. Without any it waits only a moment, for what the page opens with.
   */
  const phase = () => {
    if (state.phase() !== 'ready') return state.phase()
    const counted = picks().some((pick) => pick.part !== null)
    return own.settled() || (own.late() && !counted) ? 'ready' : 'loading'
  }

  const car = createMemo(() => carFromPlan(state.plan(), localToday(), currency(), found()?.costs))
  const asked = createMemo<Asked>(() => ({
    plan: state.plan(),
    car: car(),
    today: localToday(),
    currency: currency(),
    found: found()?.costs,
  }))
  const figures = createMemo(() => carFigures(car()))
  /** Whether every figure is a typical one, as before the first answer. */
  const typical = () => figures().parts.every((part) => part.source === 'typical')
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
        <h2 class={styles.soFar}>{typical() ? 'So far, with typical costs' : 'So far'}</h2>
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

  /** The way to the tick list, or why there is none. */
  const Own = () => (
    <>
      <Show when={own.problem()}>
        {(words) => (
          <p class={styles.failed} role="alert" data-test-id="car-entries-failed">
            <span>{words()}</span>
            <button type="button" class={styles.link} data-read-only-ok="" onClick={own.reload}>
              Try again
            </button>
          </p>
        )}
      </Show>
      <Show when={found()}>
        {(read) => (
          <FoundRow
            found={read()}
            plan={state.plan()}
            currency={currency()}
            buttonRef={(el) => {
              opener = el
            }}
          />
        )}
      </Show>
    </>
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
      <Show when={wide()}>
        <Own />
      </Show>
    </div>
  )
  const Fields = () => (
    <CarFields
      state={state}
      car={car()}
      currency={currency()}
      found={found()}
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
      found={found()}
      onLight={setLit}
    />
  )

  const Costs = () => (
    <>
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
              <Show when={!wide()}>
                <Own />
              </Show>
              <Fields />
            </>
          }
        >
          <Show when={!wide()}>
            <Own />
          </Show>
          <Fields />
          <Lead />
          <List />
        </Show>
      </div>
      <Show when={listOpen() && own.found()}>
        {(entries) => (
          <FoundSheet
            found={entries()}
            plan={state.plan()}
            currency={currency()}
            whose={(profile) => found()?.whose(profile) ?? ''}
            returnTo={() => opener}
            onUse={(next) => {
              state.setPicks(next)
              setListOpen(false)
            }}
            onClose={() => setListOpen(false)}
          />
        )}
      </Show>
    </>
  )

  const go = (to: CarTab) => {
    window.location.hash = carHash(to, window.location.hash)
  }
  const onTabKey = (event: KeyboardEvent) => {
    const at = CAR_TABS.indexOf(tab())
    const last = CAR_TABS.length - 1
    const to = {
      ArrowRight: at === last ? 0 : at + 1,
      ArrowLeft: at === 0 ? last : at - 1,
      Home: 0,
      End: last,
    }[event.key]
    if (to === undefined) return
    event.preventDefault()
    go(CAR_TABS[to])
    document.getElementById(`car-tab-${CAR_TABS[to]}`)?.focus()
  }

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

      <div class={styles.tabRow}>
        <div class={styles.tabs} role="tablist" aria-label="Car Costs" onKeyDown={onTabKey}>
          <For each={CAR_TABS}>
            {(name) => (
              <a
                role="tab"
                id={`car-tab-${name}`}
                href={carHash(name)}
                aria-selected={tab() === name}
                aria-controls="car-panel"
                tabindex={tab() === name ? 0 : -1}
                data-test-id={`car-tab-${name}`}
                onClick={(event) => {
                  event.preventDefault()
                  go(name)
                }}
              >
                {TAB_NAMES[name]}
              </a>
            )}
          </For>
        </div>
        {/* Costs says it beside the car's name. */}
        <Show when={tab() !== 'costs'}>
          <span class={styles.headEnd} role="status" data-test-id="car-tab-status">
            {statusWords(state)}
          </span>
        </Show>
      </div>
      <Show when={tab() !== 'costs'}>
        <SaveFailed state={state} />
      </Show>

      <div role="tabpanel" id="car-panel" aria-labelledby={`car-tab-${tab()}`}>
        <Switch>
          <Match when={state.phase() === 'failed'}>
            <PageFailure error={state.loadError()} onRetry={state.reload} />
          </Match>
          <Match when={phase() === 'loading'}>
            <div class={styles.loading} data-test-id="loading-state" aria-busy="true" />
          </Match>
          <Match when={phase() === 'ready' && tab() === 'costs'}>
            <Costs />
          </Match>
          <Match when={phase() === 'ready' && tab() === 'what-if'}>
            <WhatIf
              state={state}
              asked={asked()}
              choice={choice()}
              years={years()}
              typical={!state.hasCar()}
              onChoose={setChoice}
              onYears={setYears}
            />
          </Match>
          <Match when={phase() === 'ready'}>
            <Afford state={state} asked={asked()} entries={own.found()} typical={!state.hasCar()} />
          </Match>
        </Switch>
      </div>
    </div>
  )
}
