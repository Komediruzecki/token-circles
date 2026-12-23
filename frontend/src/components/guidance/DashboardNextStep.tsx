/**
 * Getting started's place on Dashboard (design.md 2.1): Getting started while its record is shown
 * and less than a year is on file, as before; otherwise Your next step, the one step the circles
 * point to, with a way to all seven. Nothing is written when a year arrives, so a year that lapses
 * brings Getting started back.
 *
 * | Getting started record | A year on file | Shows             |
 * | ---------------------- | -------------- | ----------------- |
 * | shown                  | no             | Getting started   |
 * | shown                  | yes            | Your next step    |
 * | hidden                 | either         | Your next step    |
 * | none                   | either         | Your next step    |
 *
 * Once the record is hidden, Your next step leads with the next different step on Getting
 * started's list (review M14): it led with the step the hidden card had just shown.
 *
 * Until both the record and the circles are known it shows neither, so it never shows the one and
 * then swaps it for the other. Its place is held meanwhile, at the height it had last time
 * (core/cardRoom.ts): the card arrives after the rest of the page, and used to push all of it
 * down by 291 px. The place goes when either could not be read, as the card stays away then.
 *
 * Your next step names the profile it is for while the Dashboard adds up more than one (`profile`,
 * core/circlesProfile.ts).
 */
import {
  children,
  createEffect,
  createSignal,
  Match,
  onCleanup,
  onMount,
  Show,
  Switch,
} from 'solid-js'
import { keepRoom, keptRoom, USUAL_NEXT_STEP, watchRoom } from '../../core/cardRoom'
import {
  gettingStartedKnown,
  gettingStartedRecord,
  loadGettingStarted,
} from '../../core/gettingStarted'
import { lookId } from '../../core/lookSignal'
import { activeIsReadOnly } from '../../core/profileAccess'
import { FigureBar } from '../Figure'
import { GettingStartedCard } from '../GettingStarted'
import NextStepCard, { AllCircles } from './NextStepCard'
import styles from './NextStepCard.module.css'
import type { JSX } from 'solid-js'
import type { GuidanceView } from '../../core/guidance'

interface DashboardNextStepProps {
  view: () => GuidanceView | null
  /** The profile the circles are for, named while the Dashboard adds up more than one. */
  profile?: () => string | null
  /** Switched off in the Overview's Views: Your next step goes, Getting started keeps its place. */
  hidden?: () => boolean
  /** Folded to its heading and step, and where that is kept. */
  collapsed?: () => boolean
  onCollapsedChange?: (collapsed: boolean) => void
  /** The circles could not be worked out: no card is coming. */
  failed?: () => boolean
}

/** Prototype: under a look the card stands in columns, so it is lower than in the base themes. */
const usualHeight = () => {
  if (!lookId()) return USUAL_NEXT_STEP
  return window.innerWidth >= 1024 ? 163 : window.innerWidth > 640 ? 215 : 259
}

export default function DashboardNextStep(props: DashboardNextStepProps): JSX.Element {
  return (
    <Show when={!activeIsReadOnly()}>
      <Spot {...props} />
    </Show>
  )
}

function Spot(props: DashboardNextStepProps): JSX.Element {
  // Getting started's record was asked for and answered, or could not be read.
  const [asked, setAsked] = createSignal(false)
  onMount(() => {
    const done = () => setAsked(true)
    loadGettingStarted().then(done, done)
  })
  const known = () => props.view() !== null && gettingStartedKnown()
  const gettingStarted = () =>
    known() && gettingStartedRecord()?.hidden === false && !props.view()!.facts.firm
  const coming = () => !known() && !props.failed?.() && !(asked() && !gettingStartedKnown())
  const room = () =>
    coming() ? (keptRoom('next_step') ?? (props.hidden?.() ? 0 : usualHeight())) : 0

  const drawn = children(() => (
    <Switch>
      <Match when={room()}>
        {(height) => (
          <section
            class={`${styles.card} ${styles.place}`}
            style={{ height: `${height()}px` }}
            aria-hidden="true"
            data-test-id="next-step-place"
          >
            <FigureBar chars={14} />
            <FigureBar chars={26} />
            <FigureBar chars={48} />
          </section>
        )}
      </Match>
      <Match when={gettingStarted()}>
        <GettingStartedCard />
      </Match>
      <Match when={known() && !props.hidden?.() ? props.view() : null}>
        {(view) => (
          <NextStepCard
            // Hidden, the card led with Getting started's first step: the next different one.
            step={gettingStartedRecord()?.hidden === true ? view().nextOnceHidden : view().next}
            view={view()}
            level={3}
            compact
            profile={props.profile?.()}
            footer={<AllCircles />}
            collapsed={props.collapsed?.()}
            onCollapsedChange={props.onCollapsedChange}
          />
        )}
      </Match>
    </Switch>
  ))

  // Keep the height the card stands at, through a fold, a longer step or a turned tablet.
  createEffect(() => {
    if (!known()) return
    const card = drawn.toArray().find((node) => node instanceof HTMLElement)
    if (!(card instanceof HTMLElement)) {
      keepRoom('next_step', 0)
      return
    }
    onCleanup(watchRoom('next_step', card))
  })

  return <>{drawn()}</>
}
