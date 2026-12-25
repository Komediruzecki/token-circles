/**
 * The car on the Car Costs page: what is in its fields, what of that fits, and saving it.
 *
 * There is no Save button. A change is worked out at once, and saved when the person leaves the
 * field, picks from a list, hides the page or stops for a moment. A field that
 * does not fit is left out of both, so the figures and the saved car keep its last value that did;
 * its words appear when the person leaves the field, not while they are still typing it.
 *
 * A save names the profile the change was made on, whatever profile is active by the time it goes.
 */
import { createMemo, createSignal, onCleanup, onMount } from 'solid-js'
import { checkCarCosts, emptyCarPlan } from '../../../../shared/carCosts/plan'
import { apiGet, apiPut } from '../../core/api'
import { ApiError, plainMessage } from '../../core/apiError'
import { activeProfileId } from '../../core/apiProfileScope'
import { openScope, useAppState } from '../../core/appStore'
import { entityVersion } from '../../core/dataVersions'
import { signalPageReady } from '../../core/pageTransition'
import { refetchOnActive } from '../../core/pageVisibility'
import { activeIsReadOnly, activeIsTotalsOnly } from '../../core/profileAccess'
import { holdInput, releaseInput } from '../../core/unsavedInput'
import { localToday } from '../../utils/period'
import { CAR_COSTS } from './carCosts.messages'
import { forgetUnsaved, leaveUnsaved, takeUnsaved } from './unsavedCar'
import type { CarPick } from '../../../../shared/carCosts/entries'
import type { RunningPart } from '../../../../shared/carCosts/model'
import type { CarCosts, CarPlan } from '../../../../shared/carCosts/plan'
import type { CarPower } from '../../../../shared/carCosts/typical'
import type { OtherCar, OtherCarKey, WhatIfPlan } from '../../../../shared/carCosts/whatIfPlan'
import type { FieldErrors } from '../../../../shared/refusal'
import type { PageName } from '../../types/models'
import type { UnsavedCars } from './unsavedCar'

const PATH = '/api/calculator/car-costs'
const SAVE_AFTER_MS = 600

/** What a number field holds: nothing, a number, or text that is not one yet. */
export type Typed = number | string | null

type OtherDraft = Record<keyof OtherCar, Typed>
type WhatIfDraft = Record<Exclude<keyof WhatIfPlan, 'passCity' | OtherCarKey>, Typed> &
  Pick<WhatIfPlan, 'passCity'> &
  Record<OtherCarKey, OtherDraft>

/** The plan as its fields hold it. */
export interface CarDraft {
  name: string
  worth: Typed
  worthOn: string | null
  registeredYear: Typed
  kmPerYear: Typed
  power: CarPlan['power']
  owed: { amount: Typed; rate: Typed; months: Typed; on: string } | null
  use: Typed
  energyPrice: Typed
  engineCc: Typed
  powerKw: Typed
  co2: Typed
  later: { worth: Typed; years: Typed } | null
  depositRate: Typed
  costs: Partial<Record<RunningPart, { amount: Typed; per: 'month' | 'year' }>>
  picks: CarPick[]
  whatIf: WhatIfDraft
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

/** What If's fields with the one named, "pay" or "cheaper.price", put back to its last value. */
function putBack(whatIf: WhatIfDraft, last: WhatIfPlan, [key, inner]: string[]): WhatIfDraft {
  const field = key as keyof WhatIfPlan
  if (inner === undefined) return { ...whatIf, [field]: last[field] }
  const car = field as OtherCarKey
  return {
    ...whatIf,
    [car]: { ...whatIf[car], [inner]: last[car][inner as keyof OtherCar] },
  }
}

/** Whether there is a car in it: what is typed on What if and Afford alone makes none. */
function holdsCar(car: CarPlan | undefined): boolean {
  if (!car) return false
  const empty = emptyCarPlan()
  return JSON.stringify({ ...car, whatIf: null }) !== JSON.stringify({ ...empty, whatIf: null })
}

/** The draft with every field that does not fit put back to its last value. */
export function fitDraft(draft: CarDraft, last: CarPlan, today: string): CarPlan {
  const { plan, errors } = check(draft, today)
  if (plan) return plan
  const kept: CarDraft = { ...draft, costs: { ...draft.costs } }
  for (const name of Object.keys(errors)) {
    const [field, part] = name.split('.') as [keyof CarDraft, RunningPart | undefined]
    if (field === 'costs' && part) {
      const before = last.costs[part]
      if (before) kept.costs[part] = before
      else delete kept.costs[part]
    } else if (field === 'whatIf') {
      kept.whatIf = putBack(kept.whatIf, last.whatIf, name.split('.').slice(1))
    } else Object.assign(kept, { [field]: last[field] })
  }
  // The one rule over two fields: a later worth that no longer fits under today's goes.
  return check(kept, today).plan ?? check({ ...kept, later: null }, today).plan ?? last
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
  /** What is wrong in the draft, in the language of the moment. */
  const errors = createMemo(() => check(draft(), localToday()).errors)
  const [left, setLeft] = createSignal<ReadonlySet<string>>(new Set())
  const [status, setStatus] = createSignal<SaveStatus>('idle')
  const [problem, setProblem] = createSignal<() => string>(() => '')

  // The page shows the first car. Any others a profile has are saved back as they came.
  let others: CarPlan[] = []
  let loadedFor: string | null = null
  let asked = 0

  // ── Saving ────────────────────────────────────────────────────────────────

  const form = {}
  let waiting: UnsavedCars[] = []
  /** On its way, not answered yet. */
  let sent: UnsavedCars | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let sending: Promise<void> | null = null

  const send = async (): Promise<void> => {
    while (waiting.length > 0) {
      const next = waiting[0]
      waiting = waiting.slice(1)
      sent = next
      // What the page says is about the car on it, not one left behind on another profile.
      const here = () => next.profile === activeProfileId()
      if (here()) setStatus('saving')
      try {
        // `keepalive`: a reload right after an answer does not cancel it.
        const how = { profileId: next.profile, keepalive: true }
        await apiPut<CarCosts>(PATH, { cars: next.cars }, how)
        if (waiting.length === 0 && here()) setStatus('saved')
      } catch (err) {
        // Left behind on a profile that is gone or no longer takes changes: nothing to try again.
        const gone = err instanceof ApiError && err.status === 403
        if (gone && !here()) continue
        // Kept, so Try again and the next change send it. A newer change of this profile wins.
        if (!waiting.some((later) => later.profile === next.profile)) waiting = [next, ...waiting]
        setProblem(() => () => plainMessage(err, CAR_COSTS.notSaved))
        setStatus('failed')
        return
      } finally {
        sent = null
      }
    }
    forgetUnsaved()
    releaseInput(form)
  }

  const flush = (): Promise<void> => {
    clearTimeout(timer)
    sending ??= send().finally(() => {
      sending = null
    })
    return sending
  }

  /** Sends what is waiting, without waiting for the person to stop. */
  const saveNow = () => {
    if (waiting.length > 0) void flush()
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
    setLeft(new Set<string>())
  }

  const load = async () => {
    const scope = openScope()
    const switched = scope !== loadedFor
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
      const read = activeIsTotalsOnly() ? [] : (await apiGet<CarCosts>(PATH)).cars
      if (ask !== asked || typing()) return
      const unsaved = switched && !activeIsReadOnly() ? takeUnsaved(activeProfileId()) : null
      const cars = unsaved ?? read
      show(cars)
      if (switched) setFresh(!holdsCar(cars[0]))
      if (unsaved) {
        queue(unsaved)
        saveNow()
      }
      loadedFor = scope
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

  // Closing the tab, reloading it or leaving the app on a phone does not wait for the timer. The
  // page may be gone before the save is through, so it leaves the car for the next one as well.
  onMount(() => {
    const going = () => {
      const unsaved = [...waiting, ...(sent ? [sent] : [])]
      if (unsaved.length > 0) leaveUnsaved(unsaved)
      saveNow()
    }
    const onHide = () => {
      if (document.visibilityState === 'hidden') going()
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', going)
    onCleanup(() => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', going)
      saveNow()
      releaseInput(form)
    })
  })

  // ── The fields ────────────────────────────────────────────────────────────

  const change = (edit: (now: CarDraft) => CarDraft) => {
    const next = edit(draft())
    setDraft(next)
    const fitted = fitDraft(next, plan(), localToday())
    setPlan(fitted)
    if (!activeIsReadOnly()) queue([fitted, ...others])
  }

  return {
    phase,
    loadError,
    fresh,
    /** Whether anything of a car was typed or ticked: without it, the car is a typical one. */
    hasCar: () => holdsCar(plan()),
    draft,
    plan,
    status,
    problem: () => problem()(),
    reload: () => {
      loadedFor = null
      void load()
    },
    saveNow,
    /** Changes one field, and says nothing about it until the person leaves it. */
    set: <K extends keyof CarDraft>(field: K, value: CarDraft[K]) => {
      change((now) => ({ ...now, [field]: value }))
    },
    /** What the car would sell for, as of today. */
    setWorth: (worth: Typed) => {
      change((now) => ({ ...now, worth, worthOn: worth === null ? null : localToday() }))
    },
    /** What is still owed. Whatever of it is typed, the whole of it stands as of today. */
    setOwed: (owed: Omit<NonNullable<CarDraft['owed']>, 'on'> | null) => {
      change((now) => ({ ...now, owed: owed && { ...owed, on: localToday() } }))
    },
    /**
     * What it runs on, or null for the typical one. A price typed for a litre of petrol is not one of diesel, and litres are not
     * kilowatt-hours, so those go back to the typical ones.
     */
    setPower: (power: CarPower | null) => {
      change((now) => {
        const [before, next] = [now.power ?? 'petrol', power ?? 'petrol']
        if (next === before) return { ...now, power }
        const charged = (next === 'electric') !== (before === 'electric')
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
    /** Changes what was typed on What if or Afford. */
    setWhatIf: (typed: Partial<Omit<WhatIfDraft, OtherCarKey>>) => {
      change((now) => ({ ...now, whatIf: { ...now.whatIf, ...typed } }))
    },
    /** Changes one of the cars the person thinks about. */
    setOther: (which: OtherCarKey, typed: Partial<OtherDraft>) => {
      change((now) => ({
        ...now,
        whatIf: { ...now.whatIf, [which]: { ...now.whatIf[which], ...typed } },
      }))
    },
    /** What of the person's entries, bills and loans is the car's. */
    setPicks: (picks: CarPick[]) => {
      change((now) => ({ ...now, picks }))
      saveNow()
    },
    /** The loan that bought the car, or null for none. It takes the place of a typed debt. */
    setLoan: (id: number | null) => {
      change((now) => {
        const others = now.picks
          .filter((pick) => pick.from !== 'loan' || pick.id !== id)
          .map((pick) => (pick.part === 'loan' ? { ...pick, part: null } : pick))
        const picks: CarPick[] =
          id === null ? others : [...others, { from: 'loan', id, part: 'loan' }]
        return { ...now, owed: null, picks }
      })
      saveNow()
    },
    /**
     * The person left a field, or a group of them: what is wrong in it is said from now on, and
     * what fits is saved.
     */
    leave: (field: string) => {
      setLeft((before) => new Set([...before, field]))
      saveNow()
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
