/**
 * Your next step on Progress: the one step the circles point to, with why in the person's own
 * numbers and the button to where it is done, or the question it waits on (guidance/stepAnswer.ts).
 * How far along it is, is the drawing beside it.
 */
import { Show } from 'solid-js'
import { aMonthCounts } from '../../../../shared/guidance/circleView'
import { YEARLY_BILLS_OPTIONS } from '../../../../shared/guidance/questions'
import { QUESTIONS } from '../../../../shared/guidance/questions.messages'
import ArticleLink from '../../components/guidance/ArticleLink'
import { AmountForm, Choices } from '../../components/guidance/questionParts'
import { createStepAnswer } from '../../components/guidance/stepAnswer'
import InfoTip, { InfoTipRow } from '../../components/InfoTip'
import { GUIDANCE } from '../../core/guidance.messages'
import Icon from './icons'
import styles from './Progress.module.css'
import type { JSX } from 'solid-js'
import type { AnswerChanges, FreeMoneyAnswer } from '../../../../shared/guidance/answers'
import type { NextStep } from '../../../../shared/guidance/nextStep'
import type { GuidanceView } from '../../core/guidance'

export default function NextStepPart(props: {
  step: NextStep
  view: GuidanceView
  onPreviewAnswer?: (changes: AnswerChanges) => void
}): JSX.Element {
  const { question, reload, freeMoney, picked, answer, saving, problem, reloading, readAgain } =
    createStepAnswer(props)
  const link = () => {
    const action = props.step.action
    return action && (action.kind === 'open' || action.kind === 'circles') ? action : null
  }
  /** Why. Months on file are counted in the first circle, right beside this: not here again. */
  const why = () => (props.step.meter?.kind === 'cells' ? aMonthCounts() : props.step.why)
  /** What comes after it, and its small print: behind the (i) beside the label. */
  const more = () => [props.step.fine, props.step.then].filter(Boolean).join(' ')
  return (
    <section
      class={styles.next}
      aria-labelledby="progress-next-label"
      data-test-id="next-step-card"
      data-step={props.step.id}
    >
      <InfoTipRow>
        <p class={styles.label} id="progress-next-label">
          {GUIDANCE.nextStep}
        </p>
        <Show when={more()}>
          <InfoTip overhang label={GUIDANCE.aboutStep} testId="next-step-more" text={more()} />
        </Show>
      </InfoTipRow>
      <h2 class={styles.nextTitle} data-test-id="next-step-title">
        {props.step.title}
      </h2>
      <Show when={why()}>
        <p class={styles.why} data-test-id="next-step-why">
          {why()}
        </p>
      </Show>
      <Show when={props.step.article}>
        {(article) => <ArticleLink article={article()} class={styles.article} />}
      </Show>
      <Show when={question() === 'yearly-bills'}>
        <Choices
          name="progress-next-yearly"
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
            name="progress-next-free"
            question={asked().question}
            options={asked().options}
            chosen={picked() as FreeMoneyAnswer | undefined}
            disabled={saving()}
            onChoose={(pick) =>
              void answer({ freeMoney: { region: props.view.region.region, answer: pick } }, pick)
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
            void answer({ enoughPerYear: { amount, currency: props.view.inputs.currency } }, amount)
          }
        />
      </Show>
      <Show when={problem()}>
        <p class={styles.problem} role="alert" data-test-id="next-step-problem">
          {problem()}
        </p>
      </Show>
      <Show when={link()}>
        {(action) => (
          <a class={styles.solid} href={action().hash} data-test-id="next-step-action">
            {action().label}
            <Icon name="arrow" size={20} />
          </a>
        )}
      </Show>
      <Show when={reload()}>
        {(action) => (
          <button
            type="button"
            class={styles.solid}
            data-test-id="next-step-action"
            disabled={reloading()}
            onClick={readAgain}
          >
            {action().label}
            <Icon name="reload" size={20} />
          </button>
        )}
      </Show>
    </section>
  )
}
