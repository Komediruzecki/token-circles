/**
 * Settings, General: About this space. The space questions setup asks, with the active profile's
 * answers chosen and how its region was set (shared/guidance/region.ts), and the answers the
 * circles asked for (CircleAnswers). Choosing another answer saves it; "Remove answer" clears one.
 * Every save goes through `saveAnswers`, which re-reads the record first, so an answer given
 * meanwhile in another tab is kept.
 *
 * The production build holds back setup's region and household questions with the benchmarks they
 * choose figures for (core/guidanceGate.ts); the circles' answers show in every build.
 *
 * The region follows what decides it: the answers, the profile's import logs (their bank formats)
 * and the base currency, each re-read when it changes.
 *
 * A load that fails shows its error in place of the answers, which would otherwise read as "Not
 * answered yet." beside it, and the next load that succeeds clears it (review M21).
 */
import { createEffect, createSignal, on, Show } from 'solid-js'
import { mergeAnswers, readAnswers, revertAnswerChanges } from '../../../../shared/guidance/answers'
import { SAVE_FAILED } from '../../../../shared/guidance/questions'
import { chooseRegion } from '../../../../shared/guidance/region'
import { api, getLocalCurrency } from '../../core/api'
import { activeProfileId } from '../../core/apiProfileScope'
import { getProfileVersion } from '../../core/appStore'
import { entityVersion } from '../../core/dataVersions'
import { takeAnswers } from '../../core/guidance'
import { answersIn, saveAnswers } from '../../core/guidanceAnswers'
import { benchmarksShown } from '../../core/guidanceGate'
import { refetchOnActive } from '../../core/pageVisibility'
import { DidNotLoad } from '../../features/redesignShell/DidNotLoad'
import { WriteFieldset } from '../WriteGate'
import { CircleAnswers } from './CircleAnswers'
import { ExploreLevelsToggle } from './ExploreLevelsToggle'
import { householdText, regionReasonText } from './regionWords'
import { SpaceQuestions } from './SpaceQuestions'
import styles from './SpaceQuestions.module.css'
import type { AnswerChanges, Answers } from '../../../../shared/guidance/answers'
import type { RegionImport } from '../../../../shared/guidance/region'

export function AboutThisSpace() {
  const [answers, setAnswers] = createSignal<Answers>({})
  const [imports, setImports] = createSignal<RegionImport[]>([])
  const [currency, setCurrency] = createSignal<string>(getLocalCurrency())
  // Null while the categories could not be read: the support answer then gives a count.
  const [categoryNames, setCategoryNames] = createSignal<ReadonlyMap<number, string> | null>(
    new Map()
  )
  const [saving, setSaving] = createSignal(false)
  // A save that failed; a load that failed is `loadFailed`, and hides the answers.
  const [problem, setProblem] = createSignal<string | null>(null)
  const [loadFailed, setLoadFailed] = createSignal(false)
  let saveSeq = 0
  let seenProfileId = activeProfileId()

  createEffect(
    on(
      getProfileVersion,
      () => {
        const currentProfileId = activeProfileId()
        if (currentProfileId !== seenProfileId) {
          seenProfileId = currentProfileId
          setProblem(null)
          setSaving(false)
        }
      },
      { defer: true }
    )
  )

  const load = async () => {
    const profileId = activeProfileId()
    const [settings, logs, categories] = await Promise.all([
      api.getSettings(),
      api.getImportLogs(),
      // The answers show without the names: a failed read leaves the support answer a count.
      api.getCategories().catch(() => null),
    ])
    // Another profile was opened while these loaded: its own load is on the way.
    if (activeProfileId() !== profileId) return
    setAnswers(answersIn(settings as Record<string, unknown>, profileId))
    setCategoryNames(
      categories && new Map(categories.map((category) => [category.id, category.name]))
    )
    // The base currency as the app shows it, Settings' Base Currency included.
    setCurrency(getLocalCurrency())
    // The list covers the household view; the region is this profile's.
    setImports(
      (logs as (RegionImport & { profile_id?: unknown })[]).filter(
        (log) => log.profile_id === undefined || Number(log.profile_id) === profileId
      )
    )
    setLoadFailed(false)
  }

  const read = () => {
    const profileId = activeProfileId()
    load().catch(() => {
      // A load for a profile no longer open says nothing about the one that is.
      if (activeProfileId() === profileId) setLoadFailed(true)
    })
  }

  refetchOnActive(
    'settings',
    () => [
      getProfileVersion(),
      entityVersion('settings'),
      entityVersion('import-logs'),
      entityVersion('categories'),
    ],
    read
  )

  const region = () =>
    chooseRegion({ answer: answers().region, imports: imports(), currency: currency() })

  const save = async (changes: AnswerChanges): Promise<boolean> => {
    const profileId = activeProfileId()
    const seq = ++saveSeq
    const before = answers()
    setProblem(null)
    setSaving(true)
    const optimistic = readAnswers(mergeAnswers(before, changes))
    setAnswers(optimistic)
    takeAnswers(profileId, optimistic)
    try {
      const saved = await saveAnswers(changes, profileId)
      takeAnswers(profileId, saved)
      if (activeProfileId() !== profileId) return true
      setAnswers(saved)
      return true
    } catch {
      takeAnswers(profileId, before, { rollback: { optimistic, changes } })
      if (activeProfileId() !== profileId) return false
      setAnswers((current) => revertAnswerChanges(current, before, optimistic, changes))
      setProblem(SAVE_FAILED)
      return false
    } finally {
      if (seq === saveSeq && activeProfileId() === profileId) setSaving(false)
    }
  }

  const regionNote = () => {
    const status =
      answers().region === 'skipped'
        ? 'You skipped this in setup. '
        : answers().region === undefined
          ? 'Not answered yet. '
          : ''
    return `${status}${regionReasonText(region())}`
  }
  const householdNote = () => householdText(answers().adults, answers().children)

  return (
    <div data-test-id="about-this-space">
      <Show
        when={!loadFailed()}
        fallback={
          <DidNotLoad testId="about-this-space" onRetry={read}>
            Your answers didn't load.
          </DidNotLoad>
        }
      >
        {/* Around the answers alone: a failed read can be tried again as View only too. */}
        <WriteFieldset>
          <Show when={benchmarksShown()}>
            <SpaceQuestions
              idPrefix="settings-space"
              answers={answers()}
              disabled={saving()}
              onChoose={(changes) => void save(changes)}
              regionNote={regionNote()}
              householdNote={householdNote()}
              onAskAgain={(question) =>
                void save(
                  question === 'region' ? { region: null } : { adults: null, children: null }
                )
              }
            />
          </Show>
          <CircleAnswers
            answers={answers()}
            currency={currency()}
            categoryNames={categoryNames()}
            gate={benchmarksShown()}
            region={region().region}
            disabled={saving()}
            onSave={save}
          />
          {import.meta.env.MODE !== 'production' ? <ExploreLevelsToggle /> : null}
          <Show when={problem()}>
            <p class={styles.problem} role="alert" data-test-id="about-this-space-problem">
              {problem()}
            </p>
          </Show>
        </WriteFieldset>
      </Show>
    </div>
  )
}
