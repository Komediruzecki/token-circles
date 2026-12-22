/**
 * The car on the Car costs page: what is in its fields, what of that fits, and saving it.
 *
 * There is no Save button. A change is worked out at once and saved a moment later. A field that
 * does not fit is left out of both, so the figures and the saved car keep its last value that did;
 * its words appear when the person leaves the field, not while they are still typing it.
 *
 * A save names the profile the change was made on, whatever profile is active by the time it goes.
 */
import { createSignal, onCleanup, onMount } from 'solid-js'
import { checkCarCosts, emptyCarPlan } from '../../../../shared/carCosts/plan'
import { apiGet, apiPut } from '../../core/api'
import { ApiError, plainMessage } from '../../core/apiError'
import { activeProfileId } from '../../core/apiProfileScope'
import { useAppState } from '../../core/appStore'
import { entityVersion } from '../../core/dataVersions'
import { signalPageReady } from '../../core/pageTransition'
import { refetchOnActive } from '../../core/pageVisibility'
import { activeIsReadOnly, activeIsTotalsOnly } from '../../core/profileAccess'
import { holdInput, releaseInput } from '../../core/unsavedInput'
import { localToday } from '../../utils/period'
import type { RunningPart } from '../../../../shared/carCosts/model'
import type { CarCosts, CarPlan } from '../../../../shared/carCosts/plan'
import type { CarPower } from '../../../../shared/carCosts/typical'
import type { FieldErrors } from '../../../../shared/refusal'
import type { PageName } from '../../types/models'

const PATH = '/api/calculator/car-costs'
const SAVE_AFTER_MS = 600

/** What a number field holds: nothing, a number, or text that is not one yet. */
export type Typed = number | string | null

/** The plan as its fields hold it. */
export interface CarDraft {
  name: string
  worth: Typed
  registeredYear: Typed
  kmPerYear: Typed
  power: CarPlan['power']
  owed: { amount: Typed; rate: Typed; months: Typed } | null
  use: Typed
  energyPrice: Typed
  engineCc: Typed
  powerKw: Typed
  co2: Typed
  later: { worth: Typed; years: Typed } | null
  depositRate: Typed
  costs: Partial<Record<RunningPart, { amount: Typed; per: 'month' | 'year' }>>
}

const PREFIX = 'cars.0.'

function check(draft: CarDraft, today: string): { plan: CarPlan | null; errors: FieldErrors } {
  const checked = checkCarCosts({ cars: [draft] }, today)
  if (checked.ok) return { plan: checked.value.cars[0], errors: {} }
  const errors: FieldErrors = {}
  for (const [field, words] of Object.entries(checked.fields)) {
    errors[field.startsWith(PREFIX) ? field.slice(PREFIX.length) : field] = words
  }
  return { plan: null, errors }
}

/** The draft with every field that does not fit put back to its last value, and what is wrong. */
export function fitDraft(
  draft: CarDraft,
  last: CarPlan,
  today: string
): { plan: CarPlan; errors: FieldErrors } {
  const { plan, errors } = check(draft, today)
  if (plan) return { plan, errors }
  const kept: CarDraft = { ...draft, costs: { ...draft.costs } }
  for (const name of Object.keys(errors)) {
    const [field, part] = name.split('.') as [keyof CarDraft, RunningPart | undefined]
    if (field === 'costs' && part) {
      const before = last.costs[part]
      if (before) kept.costs[part] = before
      else delete kept.costs[part]
    } else Object.assign(kept, { [field]: last[field] })
  }
  // The one rule over two fields: a later worth that no longer fits under today's goes.
  const fitted = check(kept, today).plan ?? check({ ...kept, later: null }, today).plan ?? last
  return { plan: fitted, errors }
}

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'failed'

export function createCarPlan(page: PageName) {
  const state = useAppState()
  const [phase, setPhase] = createSignal<'loading' | 'ready' | 'failed'>('loading')
  const [loadError, setLoadError] = createSignal<unknown>(null)
  /** Whether this profile had no car when the page opened: the questions come first then. */
  const [fresh, setFresh] = createSignal(true)
  const [draft, setDraft] = createSignal<CarDraft>(emptyCarPlan())
  const [plan, setPlan] = createSignal<CarPlan>(emptyCarPlan())
  const [errors, setErrors] = createSignal<FieldErrors>({})
  const [left, setLeft] = createSignal<ReadonlySet<string>>(new Set())
  const [status, setStatus] = createSignal<SaveStatus>('idle')
  const [problem, setProblem] = createSignal('')

  // The page shows the first car. Any others a profile has are saved back as they came.
  let others: CarPlan[] = []
  let loadedFor = -1
  let asked = 0

  // ── Saving ────────────────────────────────────────────────────────────────

  const form = {}
  let waiting: { profile: number; cars: CarPlan[] }[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  let sending: Promise<void> | null = null

  const send = async (): Promise<void> => {
    while (waiting.length > 0) {
      const next = waiting[0]
      waiting = waiting.slice(1)
      // What the page says is about the car on it, not one left behind on another profile.
      const here = () => next.profile === activeProfileId()
      if (here()) setStatus('saving')
      try {
        await apiPut<CarCosts>(PATH, { cars: next.cars }, { profileId: next.profile })
        if (waiting.length === 0 && here()) setStatus('saved')
      } catch (err) {
        // Left behind on a profile that is gone or no longer takes changes: nothing to try again.
        const gone = err instanceof ApiError && err.status === 403
        if (gone && !here()) continue
        // Kept, so Try again and the next change send it. A newer change of this profile wins.
        if (!waiting.some((later) => later.profile === next.profile)) waiting = [next, ...waiting]
        setProblem(plainMessage(err, "Couldn't save your car."))
        setStatus('failed')
        return
      }
    }
    releaseInput(form)
  }

  const flush = (): Promise<void> => {
    clearTimeout(timer)
    sending ??= send().finally(() => {
      sending = null
    })
    return sending
  }

  const queue = (cars: CarPlan[]) => {
    const profile = activeProfileId()
    waiting = [...waiting.filter((other) => other.profile !== profile), { profile, cars }]
    holdInput(form)
    clearTimeout(timer)
    timer = setTimeout(() => void flush(), SAVE_AFTER_MS)
  }

  // ── Loading ───────────────────────────────────────────────────────────────

  const show = (cars: CarPlan[]) => {
    const car = cars[0] ?? emptyCarPlan()
    others = cars.slice(1)
    setPlan(car)
    setDraft(car)
    setErrors({})
    setLeft(new Set<string>())
  }

  const load = async () => {
    const version = state.profileVersion
    const switched = version !== loadedFor
    // Our own save came back as a change, or another tab saved while this one is being typed in.
    const typing = () =>
      !switched && (waiting.length > 0 || sending !== null || Object.keys(errors()).length > 0)
    if (typing()) return
    const ask = (asked += 1)
    if (switched) {
      setPhase('loading')
      setStatus('idle')
      if (waiting.length > 0) await flush()
    }
    try {
      // On Totals only the Worker refuses single records: the page works without one.
      const cars = activeIsTotalsOnly() ? [] : (await apiGet<CarCosts>(PATH)).cars
      if (ask !== asked || typing()) return
      show(cars)
      if (switched) setFresh(cars.length === 0)
      loadedFor = version
      setPhase('ready')
    } catch (err) {
      if (ask !== asked) return
      // A car on screen stays there when a later read fails; without one there is nothing to show.
      if (!switched) return
      setLoadError(err)
      setPhase('failed')
    } finally {
      if (ask === asked) signalPageReady(page)
    }
  }

  refetchOnActive(
    page,
    () => [state.profileVersion, entityVersion('calculator'), entityVersion('settings')],
    () => {
      void load()
    }
  )

  // Closing the tab or leaving the app on a phone does not wait for the timer.
  onMount(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden' && waiting.length > 0) void flush()
    }
    document.addEventListener('visibilitychange', onHide)
    onCleanup(() => {
      document.removeEventListener('visibilitychange', onHide)
      if (waiting.length > 0) void flush()
      releaseInput(form)
    })
  })

  // ── The fields ────────────────────────────────────────────────────────────

  const change = (edit: (now: CarDraft) => CarDraft) => {
    const next = edit(draft())
    setDraft(next)
    const fitted = fitDraft(next, plan(), localToday())
    setErrors(fitted.errors)
    setPlan(fitted.plan)
    if (!activeIsReadOnly()) queue([fitted.plan, ...others])
  }

  return {
    phase,
    loadError,
    fresh,
    draft,
    plan,
    status,
    problem,
    reload: () => {
      loadedFor = -1
      void load()
    },
    saveAgain: () => void flush(),
    /** Changes one field, and says nothing about it until the person leaves it. */
    set: <K extends keyof CarDraft>(field: K, value: CarDraft[K]) => {
      change((now) => ({ ...now, [field]: value }))
    },
    /**
     * What it runs on. A price typed for a litre of petrol is not one of diesel, and litres are not
     * kilowatt-hours, so those go back to the typical ones.
     */
    setPower: (power: CarPower) => {
      change((now) => {
        const before = now.power ?? 'petrol'
        if (power === before) return { ...now, power }
        const charged = (power === 'electric') !== (before === 'electric')
        return { ...now, power, energyPrice: null, use: charged ? null : now.use }
      })
    },
    /** Types a part's cost, or takes it away to go back to the typical figure. */
    setCost: (part: RunningPart, cost: CarDraft['costs'][RunningPart] | null) => {
      change((now) => {
        const costs = { ...now.costs }
        if (cost) costs[part] = cost
        else delete costs[part]
        return { ...now, costs }
      })
    },
    /** The person left a field, or a group of them: what is wrong in it is said from now on. */
    leave: (field: string) => {
      setLeft((before) => new Set([...before, field]))
    },
    error: (field: string): string | undefined => {
      const words = errors()[field]
      if (!words) return undefined
      return [...left()].some((name) => field === name || field.startsWith(`${name}.`))
        ? words
        : undefined
    },
  }
}

export type CarPlanState = ReturnType<typeof createCarPlan>
