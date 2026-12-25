/**
 * Your next step (design.md 2.1, circles part 2): the one step the circles point to, with why in
 * the person's own numbers, how far along it is, and a button to the page where it is done. A step
 * that waits on an answer asks the question here (stepAnswer.ts).
 *
 * The words come from shared/guidance/nextStep.ts; this draws them.
 */
import { createUniqueId, For, Show } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import { stepCircleName } from '../../../../shared/guidance/nextStep'
import { NEXT_STEP } from '../../../../shared/guidance/nextStep.messages'
import { YEARLY_BILLS_OPTIONS } from '../../../../shared/guidance/questions'
import { QUESTIONS } from '../../../../shared/guidance/questions.messages'
import { circlesProfileLine } from '../../core/circlesProfile'
import { GUIDANCE } from '../../core/guidance.messages'
import { activeIsReadOnly } from '../../core/profileAccess'
import { slots, withSlots } from '../../core/richText'
import { openMoneyBasicsGuide } from '../../core/spotlightStore'
import ArticleLink from './ArticleLink'
import CircleGlyph from './CircleGlyph'
import styles from './NextStepCard.module.css'
import { AmountForm, Choices } from './questionParts'
import { createStepAnswer } from './stepAnswer'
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
function Meter(props: { meter: StepMeter }): JSX.Element {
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
  /** The card's heading: h3 inside a Dashboard card. */
  level?: 2 | 3
  class?: string
  /** Under the card, as on Dashboard: a link to all seven circles. */
  footer?: JSX.Element
  /** Dashboard's: a smaller title. */
  compact?: boolean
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
  /** Where the fold is kept. Without it the card has no fold button. */
  onCollapsedChange?: (collapsed: boolean) => void
}

export default function NextStepCard(props: NextStepCardProps): JSX.Element {
  const id = createUniqueId()
  const headingId = `next-step-${id}`
  const { question, reload, freeMoney, picked, answer, saving, problem, reloading, readAgain } =
    createStepAnswer(props)

  const level = () => props.level ?? 2
  const bodyId = `${headingId}-body`
  const folded = () => Boolean(props.onCollapsedChange && props.collapsed)
  const row = () =>
    props.step.circle === null ? undefined : props.view.rows[props.step.circle - 1]
  const link = () => {
    const action = props.step.action
    return action && (action.kind === 'open' || action.kind === 'circles') ? action : null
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
            {GUIDANCE.nextStep}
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
                aria-label={GUIDANCE.stepDetails}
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
            <Show when={props.step.why}>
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
                label={GUIDANCE.enoughLabel({ currency: props.view.inputs.currency })}
                emptyProblem={QUESTIONS.enoughAboveZero}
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

            <Show when={props.step.meter}>{(meter) => <Meter meter={meter()} />}</Show>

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
                    onClick={readAgain}
                  >
                    <ReloadIcon />
                    {action().label}
                  </button>
                </div>
              )}
            </Show>

            <Show when={props.step.thenSteps}>
              {(steps) => (
                <p class={styles.then} data-test-id="next-step-then">
                  {withSlots(NEXT_STEP.then({ ...slots('after'), steps: steps() }), {
                    after: () => <b>{NEXT_STEP.after}</b>,
                  })}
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
        {NEXT_STEP.seeAll}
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
        {GUIDANCE.howCirclesWork}
      </button>
    </div>
  )
}
