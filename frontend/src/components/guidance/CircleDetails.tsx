/**
 * What stands behind one circle, in its sheet on Progress: what it checks, the person's numbers
 * under the checks, and how they compare. Three folds, each open from the start while a question
 * in it waits for an answer.
 *
 * The questions that feed the circles are asked here, each where its answer is first needed
 * (shared/guidance/circleView.ts `circleQuestions`): the card, yearly-bills, free-money and
 * own-number questions under the check they settle, the support, essentials and outside-savings
 * questions under the numbers they change. Each is saved through `saveAnswers` and taken by the
 * circles at once. The housing card asks "How do you live?" on itself, and the subscription card
 * "Who does this space cover?" while no adult count is on file, both behind the benchmarks gate as
 * the cards are.
 */
import { createEffect, createMemo, createSignal, For, Index, Show, untrack } from 'solid-js'
import { mergeAnswers, readAnswers } from '../../../../shared/guidance/answers'
import {
  CARD_CIRCLES,
  checkRows,
  checksLine,
  circleNumbers,
  circleQuestions,
  stepCheck,
} from '../../../../shared/guidance/circleView'
import { CIRCLE_VIEW } from '../../../../shared/guidance/circleView.messages'
import { categoryLookup, takesEssential } from '../../../../shared/guidance/kinds'
import {
  freeMoneyQuestion,
  tenureHint,
  tenureOptions,
  tenureQuestion,
  YEARLY_BILLS_OPTIONS,
} from '../../../../shared/guidance/questions'
import { QUESTIONS } from '../../../../shared/guidance/questions.messages'
import { apiPut } from '../../core/api'
import { asOneWrite } from '../../core/dataVersions'
import { GUIDANCE } from '../../core/guidance.messages'
import { saveAnswers } from '../../core/guidanceAnswers'
import { exploreCircleQuestions } from '../../core/guidanceExplore'
import { activeIsReadOnly } from '../../core/profileAccess'
import { setSettingsTab } from '../../core/settingsStore'
import ArticleLink from './ArticleLink'
import BenchmarkCards from './BenchmarkCards'
import styles from './CircleDetails.module.css'
import { AnswerChips, EnoughAmount, SavedElsewhereQuestion } from './CircleQuestions'
import { createAnswerSave, Question, SaveProblem, TickList } from './questionParts'
import { compareTitle, regionReasonText } from './regionWords'
import { HouseholdQuestion } from './SpaceQuestions'
import type { JSX } from 'solid-js'
import type {
  AnswerChanges,
  Answers,
  FreeMoneyAnswer,
  TenureAnswer,
} from '../../../../shared/guidance/answers'
import type * as Cards from '../../../../shared/guidance/cards'
import type { CircleNumber } from '../../../../shared/guidance/circles'
import type { CheckRow, CheckState, CircleQuestion } from '../../../../shared/guidance/circleView'
import type { KindedCategory } from '../../../../shared/guidance/kinds'
import type { GuidanceView } from '../../core/guidance'
import type { SaveAnswer } from './CircleQuestions'
import type { TickRow } from './questionParts'

const DownIcon = (): JSX.Element => (
  <svg class={styles.fold} viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
    <path
      d="M6 9.5l6 6 6-6"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>
)

/** One fold: its heading is the button that opens it. */
function Fold(props: {
  title: string
  open: boolean
  testId: string
  children: JSX.Element
}): JSX.Element {
  // As it stood when the circle opened: an answer that settles the question leaves it open.
  const open = untrack(() => props.open)
  return (
    <details class={styles.part} open={open} data-test-id={props.testId}>
      <summary class={styles.summary}>
        <h3 class={styles.partTitle}>{props.title}</h3>
        <DownIcon />
      </summary>
      <div class={styles.inside}>{props.children}</div>
    </details>
  )
}

/** A check's state as a mark: a tick when met, a ring when not yet, a dashed ring when not known. */
function StateMark(props: { state: CheckState }): JSX.Element {
  return (
    <svg class={styles.mark} viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
      <Show
        when={props.state === 'met'}
        fallback={
          <circle
            cx="10"
            cy="10"
            r="7.25"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-dasharray={props.state === 'not-known' ? '2.6 2.4' : undefined}
          />
        }
      >
        <circle cx="10" cy="10" r="8" fill="currentColor" />
        <path
          d="m6.4 10.2 2.4 2.4 4.8-5"
          fill="none"
          stroke="var(--here, var(--card-bg))"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </Show>
    </svg>
  )
}

export interface CircleDetailsProps {
  circle: CircleNumber
  view: GuidanceView
  /** True on shared View only / Totals only profiles: hides interactive write controls. */
  readOnly?: boolean
  /** Dev-only Explore all levels preview mode: reveals all questions without persisting changes. */
  explore?: boolean
  /** Dev-only preview answer callback: intercepts writes instead of calling saveAnswers. */
  onPreviewAnswer?: (changes: AnswerChanges) => void
  /** Dev-only preview essentials callback: intercepts category writes instead of calling apiPut. */
  onPreviewEssentials?: (overrides: Readonly<Record<number, boolean>>) => void
}

/** The question a check row asks, by the check it settles. */
const ASKED_UNDER: Partial<Record<CheckRow['id'], CircleQuestion>> = {
  'yearly-bills': 'yearly-bills',
  'free-money': 'free-money',
  enough: 'enough',
}

export default function CircleDetails(props: CircleDetailsProps): JSX.Element {
  const readOnly = () => props.readOnly ?? activeIsReadOnly()
  const row = () => props.view.rows[props.circle - 1]
  const answerSave = createAnswerSave(() => props.view.profileId)
  // The cards' questions save on their own, so a failed save is said beside the card.
  const cardSave = createAnswerSave(() => props.view.profileId)
  const saveAnswer: SaveAnswer = (changes) => {
    if (readOnly()) return Promise.resolve(false)
    if (import.meta.env.MODE !== 'production' && props.onPreviewAnswer) {
      props.onPreviewAnswer(changes)
      return Promise.resolve(true)
    }
    return answerSave.save(changes)
  }
  const runAnswer = (work: () => Promise<Answers>): Promise<boolean> =>
    readOnly() ? Promise.resolve(false) : answerSave.run(work)
  const saveCard: SaveAnswer = (changes) => {
    if (readOnly()) return Promise.resolve(false)
    if (import.meta.env.MODE !== 'production' && props.onPreviewAnswer) {
      props.onPreviewAnswer(changes)
      return Promise.resolve(true)
    }
    return cardSave.save(changes)
  }
  // The household chip picked while it saves: a failed save puts the one before back.
  const [householdPick, setHouseholdPick] = createSignal<AnswerChanges | null>(null)
  const withHouseholdPick = (answers: Answers): Answers => {
    const pick = householdPick()
    return pick ? readAnswers(mergeAnswers(answers, pick)) : answers
  }

  /** Your next step, while this is the circle being worked on (owner only). */
  const step = () => (!readOnly() && row().state === 'current' ? props.view.next : null)
  const checks = createMemo(() => {
    const view = props.view
    const place = view.placement.circles[props.circle - 1]
    const shown = step()
    const currentCircle =
      import.meta.env.MODE !== 'production' && props.explore && props.circle === 7
        ? 7
        : view.placement.current
    return checkRows(
      place,
      view.facts,
      view.words,
      currentCircle,
      shown ? stepCheck(shown, place) : null
    )
  })
  /**
   * The article under a check. A check Your next step is about leaves its article to the step
   * (circleView.ts), which is on the page behind the sheet, so the sheet links it itself.
   */
  const articleOf = (check: CheckRow) => {
    const shown = step()
    if (check.article || !shown) return check.article
    const place = props.view.placement.circles[props.circle - 1]
    return stepCheck(shown, place) === check.id ? shown.article : undefined
  }
  const numbers = createMemo(() => {
    const view = props.view
    return circleNumbers(props.circle, view.facts, view.words, {
      holdings: view.inputs.holdings,
      kindsAsked: view.inputs.answers.kindsAsked === true,
    })
  })
  /** The questions this circle asks, the one Your next step asks on the page behind it too. */
  const questions = createMemo((): CircleQuestion[] => {
    const view = props.view
    return import.meta.env.MODE !== 'production' && props.explore
      ? exploreCircleQuestions(props.circle, view.facts, view.gate)
      : circleQuestions(props.circle, view.facts, {
          kindsAsked: view.inputs.answers.kindsAsked === true,
          current: view.placement.current,
          gate: view.gate,
        })
  })
  const asks = (question: CircleQuestion | undefined): question is CircleQuestion =>
    question !== undefined && questions().includes(question)
  const asksUnderCheck = () => checks().some((check) => asks(ASKED_UNDER[check.id]))
  const asksNumbersQuestion = () => asks('support') || asks('essentials') || asks('saved-elsewhere')

  // How you compare: cards.ts and benchmarks.json load as their own chunk when the first card is
  // due, and never while the benchmarks gate is closed (core/guidanceGate.ts).
  const [cardsModule, setCardsModule] = createSignal<typeof Cards | null>(null)
  const comparing = () => props.view.gate && CARD_CIRCLES.has(props.circle)
  createEffect(() => {
    if (!comparing() || cardsModule() !== null) return
    // Offline before the chunk came, the cards wait for a connection (as SavingsGauge's band).
    void import('../../../../shared/guidance/cards').then(
      (module) => setCardsModule(() => module),
      () => undefined
    )
  })
  const cards = createMemo(() => {
    const module = cardsModule()
    const view = props.view
    if (!module || !comparing()) return []
    const built = module.circleCards(props.circle, view.facts, view.words, {
      region: view.region.region,
      currency: view.inputs.currency,
      tenure: view.inputs.answers.tenure ?? null,
      adults: view.inputs.answers.adults ?? null,
      current: view.placement.current === props.circle,
    })
    if (import.meta.env.MODE === 'production' || !props.explore) return built
    return built.map((card) => {
      if (card.id === 'housing') return { ...card, ask: 'tenure' as const }
      if (card.id === 'subscriptions') return { ...card, ask: 'household' as const }
      return card
    })
  })

  return (
    <div class={styles.folds} data-test-id="circle-details">
      <Fold
        title={GUIDANCE.checks}
        open={!readOnly() && asksUnderCheck()}
        testId="circle-fold-checks"
      >
        <p class={styles.partLead} data-test-id="circle-checks-line">
          {checksLine(props.view.placement.circles[props.circle - 1])}
        </p>
        {/* Keyed by place: a row holds a question's inputs, which an answer must not rebuild. */}
        <ul class={styles.checks} data-test-id="circle-checks">
          <Index each={checks()}>
            {(check) => (
              <li
                class={styles.check}
                data-state={check().state}
                data-check={check().id}
                data-test-id="circle-check"
              >
                <div class={styles.checkHead}>
                  <StateMark state={check().state} />
                  <span class={styles.checkTitle}>{check().title}</span>
                  <span class={styles.checkState} data-test-id="circle-check-state">
                    {CIRCLE_VIEW.state(check().state)}
                  </span>
                </div>
                <Show when={check().detail}>
                  <p class={styles.checkDetail} data-test-id="circle-check-detail">
                    {check().detail}
                  </p>
                </Show>
                <Show when={check().waiting}>
                  <p class={styles.checkWaiting} data-test-id="circle-check-waiting">
                    {check().waiting}
                  </p>
                </Show>
                <Show when={check().needed}>
                  <p class={styles.checkNeeded}>{check().needed}</p>
                </Show>
                <Show when={check().note}>
                  <p class={styles.checkNote} data-test-id="circle-check-note">
                    {check().note}
                  </p>
                </Show>
                <Show when={articleOf(check())}>
                  {(article) => <ArticleLink article={article()} class={styles.checkArticle} />}
                </Show>
                <Show when={asks(ASKED_UNDER[check().id]) ? ASKED_UNDER[check().id] : null}>
                  {(question) => (
                    <Show
                      when={!readOnly()}
                      fallback={
                        <p class={styles.checkNote} data-test-id="circle-question-read-only">
                          {GUIDANCE.ownerAnswers}
                        </p>
                      }
                    >
                      <CheckQuestion
                        question={question()}
                        view={props.view}
                        disabled={answerSave.saving()}
                        onSave={saveAnswer}
                      />
                    </Show>
                  )}
                </Show>
              </li>
            )}
          </Index>
        </ul>
      </Fold>
      <Show when={numbers()}>
        {(shown) => (
          <Fold
            title={GUIDANCE.numbers}
            open={!readOnly() && asksNumbersQuestion()}
            testId="circle-fold-numbers"
          >
            <p class={styles.partLead} data-test-id="circle-numbers-lead">
              {shown().lead}
            </p>
            <dl class={styles.numbers} data-test-id="circle-numbers">
              <For each={shown().rows}>
                {(number) => (
                  <div class={styles.number}>
                    <dt>{number.label}</dt>
                    <dd>{number.value}</dd>
                    <Show when={number.note}>
                      <p class={styles.numberNote}>{number.note}</p>
                    </Show>
                    <Show when={!readOnly() && number.link ? number.link : null}>
                      {(link) => (
                        <a class={styles.numberLink} href={link().hash}>
                          {link().label}
                        </a>
                      )}
                    </Show>
                    <Show when={number.article}>
                      {(article) => (
                        <ArticleLink article={article()} class={styles.numberArticle} />
                      )}
                    </Show>
                  </div>
                )}
              </For>
            </dl>
            <Show
              when={!readOnly()}
              fallback={
                <Show when={asksNumbersQuestion()}>
                  <p class={styles.numberNote} data-test-id="circle-question-read-only">
                    {GUIDANCE.ownerChanges}
                  </p>
                </Show>
              }
            >
              <Show when={asks('support')}>
                <SupportQuestion
                  view={props.view}
                  disabled={answerSave.saving()}
                  onSave={saveAnswer}
                />
              </Show>
              <Show when={asks('essentials')}>
                <EssentialsQuestion
                  view={props.view}
                  disabled={answerSave.saving()}
                  run={runAnswer}
                  onPreviewSave={
                    import.meta.env.MODE !== 'production' ? props.onPreviewEssentials : undefined
                  }
                />
              </Show>
              <Show when={asks('saved-elsewhere')}>
                <SavedElsewhereQuestion
                  given={props.view.inputs.answers.savedElsewhere}
                  currency={props.view.inputs.currency}
                  disabled={answerSave.saving()}
                  idPrefix="circle"
                  onSave={saveAnswer}
                />
              </Show>
            </Show>
          </Fold>
        )}
      </Show>
      <SaveProblem problem={answerSave.problem()} testId="circle-view-problem" />
      <Show when={cards().length > 0}>
        <Fold title={compareTitle()} open={false} testId="circle-compare">
          <p class={styles.partLead} data-test-id="circle-compare-region">
            {regionReasonText(props.view.region)}
            <Show when={!readOnly()}>
              {' '}
              <a
                class={styles.inlineLink}
                href="#settings"
                onClick={() => {
                  setSettingsTab('general')
                }}
              >
                {GUIDANCE.changeRegion}
              </a>
            </Show>
          </p>
          <BenchmarkCards
            cards={cards()}
            question={(ask) =>
              readOnly() ? (
                <p class={styles.checkNote} data-test-id="circle-question-read-only">
                  {GUIDANCE.ownerAnswers}
                </p>
              ) : ask === 'household' ? (
                <HouseholdQuestion
                  idPrefix="circle-space"
                  answers={withHouseholdPick(props.view.inputs.answers)}
                  disabled={cardSave.saving()}
                  onChoose={(changes) => {
                    setHouseholdPick(changes)
                    void saveCard(changes).finally(() => setHouseholdPick(null))
                  }}
                />
              ) : (
                <Question
                  question={tenureQuestion()}
                  hint={tenureHint()}
                  testId="circle-question-tenure"
                >
                  <AnswerChips<TenureAnswer>
                    name="circle-tenure"
                    question={tenureQuestion()}
                    options={tenureOptions(props.view.region.region)}
                    answered={props.view.inputs.answers.tenure}
                    disabled={cardSave.saving()}
                    testId="circle-tenure-choice"
                    onChoose={(answer) => saveCard({ tenure: answer })}
                  />
                </Question>
              )
            }
          />
          <SaveProblem problem={cardSave.problem()} testId="circle-compare-problem" />
        </Fold>
      </Show>
    </div>
  )
}

/** The question under a check: yearly bills, free money or the own number. */
function CheckQuestion(props: {
  question: CircleQuestion
  view: GuidanceView
  disabled: boolean
  onSave: SaveAnswer
}): JSX.Element {
  const answers = () => props.view.inputs.answers
  const region = () => props.view.region.region
  return (
    <>
      <Show when={props.question === 'yearly-bills'}>
        <Question question={QUESTIONS.yearlyBillsAside} testId="circle-question-yearly-bills">
          <AnswerChips
            name="circle-yearly-bills"
            question={QUESTIONS.yearlyBillsAside}
            options={YEARLY_BILLS_OPTIONS}
            answered={answers().setsAsideYearly}
            disabled={props.disabled}
            testId="circle-yearly-bills-choice"
            onChoose={(answer) => props.onSave({ setsAsideYearly: answer })}
          />
        </Question>
      </Show>
      <Show when={props.question === 'free-money' ? freeMoneyQuestion(region()) : null}>
        {(asked) => (
          <Question question={asked().question} testId="circle-question-free-money">
            <AnswerChips<FreeMoneyAnswer>
              name="circle-free-money"
              question={asked().question}
              options={asked().options}
              answered={
                answers().freeMoney?.region === region() ? answers().freeMoney?.answer : undefined
              }
              disabled={props.disabled}
              testId="circle-free-money-choice"
              onChoose={(answer) => props.onSave({ freeMoney: { region: region(), answer } })}
            />
          </Question>
        )}
      </Show>
      <Show when={props.question === 'enough'}>
        <Question question={QUESTIONS.enough} testId="circle-question-enough">
          <EnoughAmount
            given={answers().enoughPerYear}
            currency={props.view.inputs.currency}
            disabled={props.disabled}
            testId="circle-enough-amount"
            onSave={props.onSave}
          />
        </Question>
      </Show>
    </>
  )
}

/** "Is any of your income support you expect to stop?", ticked per income category. */
function SupportQuestion(props: {
  view: GuidanceView
  disabled: boolean
  onSave: SaveAnswer
}): JSX.Element {
  const listed = () => props.view.inputs.answers.supportCategoryIds ?? []
  const rows = (): TickRow[] =>
    (props.view.facts.windowCategories ?? [])
      .filter((category) => category.type === 'income')
      .map((category) => ({
        id: category.id,
        name: category.name,
        amount: GUIDANCE.aMonth({ amount: props.view.words.money(Math.round(category.perMonth)) }),
        checked: listed().includes(category.id),
      }))
  return (
    <Question
      question={QUESTIONS.support}
      hint={QUESTIONS.supportHint}
      testId="circle-question-support"
    >
      <TickList
        rows={rows()}
        disabled={props.disabled}
        requireChange
        testId="circle-support"
        onSave={(ticked) => {
          // Support categories the window does not show (older ones) stay as they were.
          const shown = new Set(rows().map((row) => row.id))
          const kept = listed().filter((id) => !shown.has(id))
          void props.onSave({ supportCategoryIds: [...kept, ...ticked] })
        }}
      />
    </Question>
  )
}

/**
 * "Which of these do you need every month, whatever happens?": the window's spending categories,
 * ticked as they count now. Saving writes each category's `essential` where it changes, and for
 * every one that counted only because nothing said otherwise, then `kindsAsked`, as one write.
 */
function EssentialsQuestion(props: {
  view: GuidanceView
  disabled: boolean
  run: (work: () => Promise<Answers>) => Promise<boolean>
  onPreviewSave?: (overrides: Readonly<Record<number, boolean>>) => void
}): JSX.Element {
  // Only what the category's stored record lets be marked needed: the Worker and local-first
  // refuse `essential` on any other, and a refused write would stop the rest.
  const categories = () => {
    const lookup = categoryLookup(
      (props.view.snapshot.categories ?? []) as readonly KindedCategory[]
    )
    return (props.view.facts.windowCategories ?? []).filter((category) => {
      const stored = lookup(category.id)
      return category.type === 'expense' && stored !== undefined && takesEssential(stored, lookup)
    })
  }
  const rows = (): TickRow[] =>
    categories().map((category) => ({
      id: category.id,
      name: category.name,
      amount: GUIDANCE.aMonth({ amount: props.view.words.money(Math.round(category.perMonth)) }),
      checked: category.essential,
    }))
  return (
    <Question
      question={QUESTIONS.essentials}
      hint={QUESTIONS.essentialsHint}
      testId="circle-question-essentials"
    >
      <TickList
        rows={rows()}
        disabled={props.disabled}
        requireChange={false}
        testId="circle-essentials"
        onSave={(ticked) => {
          if (import.meta.env.MODE !== 'production' && props.onPreviewSave) {
            const overrides: Record<number, boolean> = {}
            for (const category of categories()) {
              overrides[category.id] = ticked.has(category.id)
            }
            props.onPreviewSave(overrides)
            return
          }
          const profileId = props.view.profileId
          const writes = categories().filter(
            (category) =>
              category.via === 'no-kind' || category.essential !== ticked.has(category.id)
          )
          void props.run(() =>
            asOneWrite(async () => {
              for (const category of writes) {
                await apiPut(`/api/categories/${category.id}`, {
                  essential: ticked.has(category.id),
                })
              }
              return saveAnswers({ kindsAsked: true }, profileId)
            })
          )
        }}
      />
    </Question>
  )
}
