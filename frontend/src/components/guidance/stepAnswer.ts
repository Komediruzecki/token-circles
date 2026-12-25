/**
 * What Your next step can do where it is shown (Dashboard's card, Progress): the question it asks,
 * the answer picked and saved, and the reload it offers when a read failed.
 *
 * A choice shows at once, is saved through `saveAnswers` (which re-reads the record first), and the
 * circles take it without waiting for a read (core/guidance.ts `takeAnswers`), so the step moves on.
 * One that would not save goes back to the answer before it.
 */
import { createEffect, createSignal, on } from 'solid-js'
import { mergeAnswers, readAnswers } from '../../../../shared/guidance/answers'
import { freeMoneyQuestion } from '../../../../shared/guidance/questions'
import { QUESTIONS } from '../../../../shared/guidance/questions.messages'
import { refreshAchievements } from '../../core/achievementsStore'
import { readInputsAgain, takeAnswers } from '../../core/guidance'
import { saveAnswers } from '../../core/guidanceAnswers'
import { activeIsReadOnly } from '../../core/profileAccess'
import type { AnswerChanges } from '../../../../shared/guidance/answers'
import type { NextStep } from '../../../../shared/guidance/nextStep'
import type { GuidanceView } from '../../core/guidance'

export interface StepAnswerSource {
  readonly step: NextStep
  readonly view: GuidanceView
  /**
   * Dev-only preview handler: when set, answering a question updates ephemeral preview state
   * instead of calling saveAnswers or mutating the shared guidance store.
   */
  readonly onPreviewAnswer?: (changes: AnswerChanges) => void
}

export function createStepAnswer(props: StepAnswerSource) {
  const [saving, setSaving] = createSignal(false)
  const [failed, setFailed] = createSignal(false)
  const problem = () => (failed() ? QUESTIONS.notSaved : null)
  const [pendingPick, setPendingPick] = createSignal<{ step: string; answer: unknown } | null>(null)
  const [reloading, setReloading] = createSignal(false)
  let saveSeq = 0

  createEffect(
    on(
      () => [props.view.profileId, props.step.id] as const,
      () => {
        setFailed(false)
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

  const question = () =>
    props.step.action?.kind === 'question' ? props.step.action.question : null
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

  const answer = async (changes: AnswerChanges, pick: unknown): Promise<void> => {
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
    setFailed(false)
    setSaving(true)
    takeAnswers(profileId, optimistic)
    try {
      takeAnswers(profileId, await saveAnswers(changes, profileId))
    } catch {
      takeAnswers(profileId, previousAnswers, { rollback: { optimistic, changes } })
      if (props.view.profileId === profileId) {
        setFailed(true)
      }
    } finally {
      if (seq === saveSeq) {
        setPendingPick(null)
        setSaving(false)
      }
    }
  }

  /** Read the numbers again, for a step that waits on a read that failed. */
  const readAgain = (): void => {
    setReloading(true)
    // The accounts come with the badges' evaluation, the portfolio with the circles' own reads.
    void Promise.allSettled([refreshAchievements(), readInputsAgain()]).then(() =>
      setReloading(false)
    )
  }

  return { question, reload, freeMoney, picked, answer, saving, problem, reloading, readAgain }
}
