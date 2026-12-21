/**
 * Your next step (design.md 2.1, circles part 2): the one step the circles point to, with why in
 * the person's own numbers, how far along it is, and a button to the page where it is done. A step
 * that waits on an answer asks the question here: the choice shows at once, is saved through
 * `saveAnswers` (which re-reads the record first), and the circles take it without waiting for a
 * read (core/guidance.ts `takeAnswers`), so the step moves on.
 *
 * The words come from shared/guidance/nextStep.ts; this draws them.
 */
import { createEffect, createSignal, createUniqueId, For, on, Show } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import { mergeAnswers, readAnswers } from '../../../../shared/guidance/answers'
import { stepCircleName } from '../../../../shared/guidance/nextStep'
import {
  ENOUGH_ABOVE_ZERO,
  freeMoneyQuestion,
  SAVE_FAILED,
  YEARLY_BILLS_OPTIONS,
} from '../../../../shared/guidance/questions'
import { refreshAchievements } from '../../core/achievementsStore'
import { circlesProfileLine } from '../../core/circlesProfile'
import { takeAnswers } from '../../core/guidance'
import { saveAnswers } from '../../core/guidanceAnswers'
import { activeIsReadOnly } from '../../core/profileAccess'
import { openMoneyBasicsGuide } from '../../core/spotlightStore'
import ArticleLink from './ArticleLink'
import CircleGlyph from './CircleGlyph'
import styles from './NextStepCard.module.css'
import { AmountForm, Choices } from './questionParts'
import type { JSX } from 'solid-js'
import type { AnswerChanges, FreeMoneyAnswer } from '../../../../shared/guidance/answers'
import type { NextStep, StepMeter } from '../../../../shared/guidance/nextStep'
import type { GuidanceView } from '../../core/guidance'

export const ArrowIcon = (): JSX.Element => (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
    <path
      d="M3 8h9M8.5 4.5 12 8l-3.5 3.5"
      fill="none"
      stroke="currentColor"
      stroke-width="1.6"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>
)

const ReloadIcon = (): JSX.Element => (
  <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none">
    <path
      d="M4 4v5h.58m15.36 2A8 8 0 0 0 4.58 9m0 0H9m11 11v-5h-.58m0 0a8 8 0 0 1-15.36-2m15.36 2H15"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>
)

/** How far along: twelve cells for the months on file, or a bar to the target. */
export function Meter(props: { meter: StepMeter }): JSX.Element {
  const cells = () => (props.meter.kind === 'cells' ? props.meter.on : null)
  const share = () => (props.meter.kind === 'bar' ? props.meter.share : 0)
  return (
    <div class={styles.meter} data-test-id="next-step-meter">
      <Show
        when={cells() !== null}
        fallback={
          <div class={styles.track} aria-hidden="true">
            <i style={{ width: `${(share() * 100).toFixed(1)}%` }} />
          </div>
        }
      >
        <div class={styles.cells} aria-hidden="true">
          <For each={Array.from({ length: 12 }, (_, i) => i)}>
            {(i) => <i classList={{ [styles.on]: i < (cells() ?? 0) }} />}
          </For>
        </div>
      </Show>
      <div class={styles.labels}>
        <span>{props.meter.left}</span>
        <span>{props.meter.right}</span>
      </div>
    </div>
  )
}

export interface NextStepCardProps {
  step: NextStep
  view: GuidanceView
  /** The card's heading: h2 as a section of Progress, h3 inside a Dashboard card. */
  level?: 2 | 3
  class?: string
  /** Under the card, as on Dashboard: a link to all seven circles. */
  footer?: JSX.Element
  /** Dashboard's: a smaller title. */
  compact?: boolean
  /**
   * Inside the step's own circle view: the why as `whyHere` says it, and no meter, since the ring
   * and the key figure over the card draw the same measure.
   */
  inCircle?: boolean
  /**
   * The profile the step is for, named while the Dashboard around it adds up more than one
   * (core/circlesProfile.ts).
   */
  profile?: string | null
  /**
   * Dev-only preview handler: when set, answering a question updates ephemeral preview state
   * instead of calling saveAnswers or mutating the shared guidance store.
   */
  onPreviewAnswer?: (changes: AnswerChanges) => void
  /** Folded to its heading and step, as Dashboard keeps it (core/dashboardWidgets.ts). */
  collapsed?: boolean
  /** Where the fold is kept. Without it the card has no fold button, as on Progress. */
  onCollapsedChange?: (collapsed: boolean) => void
}

export default function NextStepCard(props: NextStepCardProps): JSX.Element {
  const id = createUniqueId()
  const headingId = `next-step-${id}`
  const [saving, setSaving] = createSignal(false)
  const [problem, setProblem] = createSignal<string | null>(null)
  const [pendingPick, setPendingPick] = createSignal<{ step: string; answer: unknown } | null>(null)
  const [reloading, setReloading] = createSignal(false)
  let saveSeq = 0

  createEffect(
    on(
      () => [props.view.profileId, props.step.id] as const,
      () => {
        setProblem(null)
      },
      { defer: true }
    )
  )

  createEffect(
    on(
      () => props.view.profileId,
      () => {
        setPendingPick(null)
        setSaving(false)
      },
      { defer: true }
    )
  )

  const level = () => props.level ?? 2
  const bodyId = `${headingId}-body`
  const folded = () => Boolean(props.onCollapsedChange && props.collapsed)
  const row = () =>
    props.step.circle === null ? undefined : props.view.rows[props.step.circle - 1]
  const question = () =>
    props.step.action?.kind === 'question' ? props.step.action.question : null
  const link = () => {
    const action = props.step.action
    if (!action || (action.kind !== 'open' && action.kind !== 'circles')) return null
    if (
      props.inCircle &&
      action.kind === 'circles' &&
      props.step.circle !== null &&
      action.hash === `#progress/${props.step.circle}`
    ) {
      return null
    }
    return action
  }
  const reload = () => (props.step.action?.kind === 'reload' ? props.step.action : null)
  const freeMoney = () => freeMoneyQuestion(props.view.region.region)

  /** The answer currently stored for this step in the shared guidance view. */
  const persistedAnswer = (): unknown => {
    const answers = props.view.inputs.answers
    if (question() === 'yearly-bills') return answers.setsAsideYearly
    if (question() === 'free-money') {
      return answers.freeMoney?.region === props.view.region.region
        ? answers.freeMoney.answer
        : undefined
    }
    return undefined
  }

  /** The answer shown as picked: local pending selection while saving, else persisted store state. */
  const picked = (): unknown => {
    const pick = pendingPick()
    if (pick !== null && pick.step === props.step.id) return pick.answer
    return persistedAnswer()
  }

  const answer = async (changes: AnswerChanges, pick: unknown) => {
    if (activeIsReadOnly()) return
    if (props.onPreviewAnswer) {
      props.onPreviewAnswer(changes)
      return
    }
    const profileId = props.view.profileId
    const seq = ++saveSeq
    const previousAnswers = props.view.inputs.answers
    const optimistic = readAnswers(mergeAnswers(previousAnswers, changes))
    setPendingPick({ step: props.step.id, answer: pick })
    setProblem(null)
    setSaving(true)
    takeAnswers(profileId, optimistic)
    try {
      takeAnswers(profileId, await saveAnswers(changes, profileId))
    } catch {
      takeAnswers(profileId, previousAnswers, { rollback: { optimistic, changes } })
      if (props.view.profileId === profileId) {
        setProblem(SAVE_FAILED)
      }
    } finally {
      if (seq === saveSeq) {
        setPendingPick(null)
        setSaving(false)
      }
    }
  }

  return (
    <Show when={!activeIsReadOnly()}>
      <section
        class={`${styles.card} ${props.compact ? styles.compact : ''} ${props.class ?? ''}`}
        aria-labelledby={headingId}
        data-test-id="next-step-card"
        data-step={props.step.id}
        data-folded={folded() ? 'true' : undefined}
      >
        <div class={styles.head}>
          <Dynamic component={level() === 2 ? 'h2' : 'h3'} id={headingId} class={styles.eyebrow}>
            <span class={styles.sun} aria-hidden="true" />
            Your next step
          </Dynamic>
          <Show when={row()}>
            {(r) => (
              <span class={styles.circle} data-test-id="next-step-circle">
                <CircleGlyph
                  circle={r().circle}
                  state={r().state}
                  measure={r().measure}
                  months={r().months}
                  size={20}
                />
                {stepCircleName(props.step)}
              </span>
            )}
          </Show>
          <Show when={props.onCollapsedChange}>
            {(change) => (
              <button
                type="button"
                class={styles.fold}
                aria-expanded={!folded()}
                aria-controls={bodyId}
                aria-label="Step details"
                data-test-id="next-step-collapse"
                data-read-only-ok="true"
                onClick={() => {
                  change()(!folded())
                }}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                  <path
                    d="M6 9l6 6 6-6"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
              </button>
            )}
          </Show>
        </div>
        <Show when={props.profile}>
          {(name) => (
            <p class={styles.profile} data-test-id="next-step-profile">
              {circlesProfileLine(name())}
            </p>
          )}
        </Show>
        <Dynamic
          component={level() === 2 ? 'h3' : 'h4'}
          class={styles.title}
          data-test-id="next-step-title"
        >
          {props.step.title}
        </Dynamic>
        <Show when={!folded()}>
          <div id={bodyId}>
            <Show when={props.inCircle ? props.step.whyHere : props.step.why}>
              {(why) => (
                <p class={styles.why} data-test-id="next-step-why">
                  {why()}
                </p>
              )}
            </Show>
            <Show when={props.step.article}>
              {(article) => <ArticleLink article={article()} class={styles.article} />}
            </Show>

            <Show when={question() === 'yearly-bills'}>
              <Choices
                name={`${headingId}-yearly`}
                question={props.step.title}
                options={YEARLY_BILLS_OPTIONS}
                chosen={picked() as boolean | undefined}
                disabled={saving()}
                onChoose={(pick) => void answer({ setsAsideYearly: pick }, pick)}
              />
            </Show>
            <Show when={question() === 'free-money' ? freeMoney() : null}>
              {(asked) => (
                <Choices
                  name={`${headingId}-free`}
                  question={asked().question}
                  options={asked().options}
                  chosen={picked() as FreeMoneyAnswer | undefined}
                  disabled={saving()}
                  onChoose={(pick) =>
                    void answer(
                      { freeMoney: { region: props.view.region.region, answer: pick } },
                      pick
                    )
                  }
                />
              )}
            </Show>
            <Show when={question() === 'enough'}>
              <AmountForm
                currency={props.view.inputs.currency}
                label={`A year of more than enough, in ${props.view.inputs.currency}`}
                emptyProblem={ENOUGH_ABOVE_ZERO}
                disabled={saving()}
                testId="next-step-amount"
                onSave={(amount) =>
                  void answer(
                    { enoughPerYear: { amount, currency: props.view.inputs.currency } },
                    amount
                  )
                }
              />
            </Show>
            <Show when={problem()}>
              <p class={styles.problem} role="alert" data-test-id="next-step-problem">
                {problem()}
              </p>
            </Show>
            <Show when={props.step.fine}>
              <p class={styles.fine}>{props.step.fine}</p>
            </Show>

            <Show when={props.inCircle ? null : props.step.meter}>
              {(meter) => <Meter meter={meter()} />}
            </Show>

            <Show when={link()}>
              {(action) => (
                <div class={styles.foot}>
                  <a class={styles.primary} href={action().hash} data-test-id="next-step-action">
                    {action().label}
                    <ArrowIcon />
                  </a>
                </div>
              )}
            </Show>
            <Show when={reload()}>
              {(action) => (
                <div class={styles.foot}>
                  <button
                    type="button"
                    class={styles.primary}
                    data-test-id="next-step-action"
                    disabled={reloading()}
                    onClick={() => {
                      setReloading(true)
                      refreshAchievements()
                        .catch(() => undefined)
                        .finally(() => setReloading(false))
                    }}
                  >
                    <ReloadIcon />
                    {action().label}
                  </button>
                </div>
              )}
            </Show>

            <Show when={props.step.then}>
              {(then) => (
                <p class={styles.then} data-test-id="next-step-then">
                  <b>After this:</b> {then().replace(/^After this: /, '')}
                </p>
              )}
            </Show>
            {props.footer}
          </div>
        </Show>
      </section>
    </Show>
  )
}

/** Under the card on Dashboard: the way to all seven circles and the guide behind them. */
export function AllCircles(): JSX.Element {
  return (
    <div class={styles.out}>
      <a class={styles.outLink} href="#progress" data-test-id="next-step-circles">
        See all seven circles
        <ArrowIcon />
      </a>
      <button
        type="button"
        class={styles.outGuide}
        data-read-only-ok="true"
        data-test-id="next-step-guide"
        onClick={() => {
          openMoneyBasicsGuide('seven-circles', { openDetail: true })
        }}
      >
        How circles work
      </button>
    </div>
  )
}

/** The card before the circles are worked out, so the page keeps its place for it. */
export function NextStepPending(): JSX.Element {
  return (
    <section
      class={styles.card}
      aria-label="Your next step"
      aria-busy="true"
      data-test-id="next-step-pending"
    >
      <div class={styles.head}>
        <h2 class={styles.eyebrow}>
          <span class={styles.sun} aria-hidden="true" />
          Your next step
        </h2>
      </div>
      <p class={styles.why}>Working it out from your numbers.</p>
    </section>
  )
}
