/**
 * What the person's own entries, bills and loans say about the car (shared/carCosts/entries.ts),
 * for the profiles in view. The page works without them: until they are read, and when they cannot
 * be, the car stands on what was typed and what is typical.
 */
import { createSignal, onCleanup } from 'solid-js'
import { apiHouseholdGet } from '../../core/api'
import { plainMessage } from '../../core/apiError'
import { openScope, useAppState } from '../../core/appStore'
import { entityVersion } from '../../core/dataVersions'
import { refetchOnActive } from '../../core/pageVisibility'
import { activeIsTotalsOnly } from '../../core/profileAccess'
import { CAR_COSTS } from './carCosts.messages'
import type { CarEntries } from '../../../../shared/carCosts/entries'
import type { PageName } from '../../types/models'

const PATH = '/api/calculator/car-costs/entries'
/** How long the page waits for them before it shows itself without. */
const LATE_AFTER_MS = 1500

export function createCarEntries(page: PageName) {
  const state = useAppState()
  const [found, setFound] = createSignal<CarEntries | null>(null)
  const [settled, setSettled] = createSignal(false)
  const [late, setLate] = createSignal(false)
  const [problem, setProblem] = createSignal<(() => string) | null>(null)
  let loadedFor: string | null = null
  let asked = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  const load = async () => {
    const scope = openScope()
    const switched = scope !== loadedFor
    const ask = (asked += 1)
    if (switched) {
      setFound(null)
      setProblem(null)
      setSettled(false)
      setLate(false)
      clearTimeout(timer)
      timer = setTimeout(() => setLate(true), LATE_AFTER_MS)
    }
    try {
      // A profile shared as Totals only gives no entries, and the Worker refuses to be asked.
      const answer = activeIsTotalsOnly() ? null : await apiHouseholdGet<CarEntries>(PATH)
      if (ask !== asked) return
      loadedFor = scope
      setFound(answer)
      setProblem(null)
    } catch (err) {
      if (ask !== asked) return
      loadedFor = scope
      // What is on screen stays there when a later read fails.
      if (!found()) setProblem(() => () => plainMessage(err, CAR_COSTS.entriesUnread))
    } finally {
      if (ask === asked) setSettled(true)
    }
  }

  refetchOnActive(
    page,
    () => [
      state.profileVersion,
      entityVersion('transactions'),
      entityVersion('bills'),
      entityVersion('loans'),
      entityVersion('categories'),
    ],
    () => {
      void load()
    }
  )
  onCleanup(() => {
    clearTimeout(timer)
  })

  return {
    found,
    /** Answered, or known not to answer. */
    settled,
    late,
    /** Why they could not be read, or nothing. */
    problem: () => problem()?.(),
    /** Asks again, with the page as it is until the answer. */
    reload: () => {
      setProblem(null)
      void load()
    },
  }
}

export type CarEntriesState = ReturnType<typeof createCarEntries>
