/**
 * Dev-only Explore all levels preview state for Progress.
 *
 * Allows inspecting every circle's questions, checks, and benchmark cards across regions without
 * mutating real profile settings, categories, accounts, or transactions. Compiled out in
 * production builds (`import.meta.env.MODE === 'production'`).
 */
import { createEffect, createRoot, createSignal } from 'solid-js'
import { factsAnswersOf, mergeAnswers, readAnswers } from '../../../shared/guidance/answers'
import { placeCircle } from '../../../shared/guidance/circles'
import { categoryLookup, takesEssential } from '../../../shared/guidance/kinds'
import { ledgerRows, ledgerStatus } from '../../../shared/guidance/ledger'
import { nextStepOf, nextStepOnceHidden } from '../../../shared/guidance/nextStep'
import { freeMoneyQuestion } from '../../../shared/guidance/questions'
import { activeProfileId } from './apiProfileScope'
import { getProfileVersion } from './appStore'
import type { AnswerChanges } from '../../../shared/guidance/answers'
import type { CircleNumber } from '../../../shared/guidance/circles'
import type { CircleQuestion } from '../../../shared/guidance/circleView'
import type { GuidanceFacts, WindowCategory } from '../../../shared/guidance/facts'
import type { KindedCategory } from '../../../shared/guidance/kinds'
import type { Region, RegionChoice } from '../../../shared/guidance/region'
import type { AchievementsSnapshot } from './achievementsStore'
import type { GuidanceInputs, GuidanceView } from './guidance'

export const EXPLORE_LEVELS_AVAILABLE = import.meta.env.MODE !== 'production'

/** Runtime check matching `benchmarksShown()`: supports `vi.stubEnv('MODE', 'production')` in tests. */
export function exploreLevelsAvailable(): boolean {
  return import.meta.env.MODE !== 'production'
}

export type ExploreRegion = 'auto' | Region

export const EXPLORE_REGIONS: readonly { value: ExploreRegion; label: string }[] =
  import.meta.env.MODE !== 'production'
    ? [
        { value: 'auto', label: 'Current' },
        { value: 'HR', label: 'HR' },
        { value: 'DE', label: 'DE' },
        { value: 'UK', label: 'UK' },
        { value: 'US', label: 'US' },
        { value: 'EU27', label: 'EU27' },
      ]
    : []

const STORAGE_KEY = import.meta.env.MODE !== 'production' ? 'tc_dev_explore_all_levels' : ''
const REGION_KEY = import.meta.env.MODE !== 'production' ? 'tc_dev_explore_region' : ''

const VALID_REGIONS: ReadonlySet<string> = new Set(['auto', 'HR', 'DE', 'UK', 'US', 'EU27'])

function readStoredEnabled(): boolean {
  if (import.meta.env.MODE === 'production') return false
  try {
    return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function writeStoredEnabled(enabled: boolean): void {
  if (import.meta.env.MODE === 'production') return
  try {
    if (typeof sessionStorage === 'undefined') return
    if (enabled) sessionStorage.setItem(STORAGE_KEY, '1')
    else sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    // Ignore storage errors in restricted contexts.
  }
}

function readStoredRegion(): ExploreRegion {
  if (import.meta.env.MODE === 'production') return 'auto'
  try {
    const raw = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(REGION_KEY) : null
    return raw && VALID_REGIONS.has(raw) ? (raw as ExploreRegion) : 'auto'
  } catch {
    return 'auto'
  }
}

function writeStoredRegion(region: ExploreRegion): void {
  if (import.meta.env.MODE === 'production') return
  try {
    if (typeof sessionStorage === 'undefined') return
    if (region === 'auto') sessionStorage.removeItem(REGION_KEY)
    else sessionStorage.setItem(REGION_KEY, region)
  } catch {
    // Ignore storage errors in restricted contexts.
  }
}

interface EphemeralOverrides {
  profileId: number
  answerChanges: AnswerChanges
  essentialOverrides: Record<number, boolean>
}

const emptyOverrides = (profileId: number): EphemeralOverrides => ({
  profileId,
  answerChanges: {},
  essentialOverrides: {},
})

const store =
  import.meta.env.MODE !== 'production'
    ? createRoot(() => {
        const [enabled, setEnabled] = createSignal<boolean>(readStoredEnabled())
        const [region, setRegion] = createSignal<ExploreRegion>(readStoredRegion())
        const [overrides, setOverrides] = createSignal<EphemeralOverrides>(
          emptyOverrides(activeProfileId())
        )
        let seenProfileId = activeProfileId()
        createEffect(() => {
          void getProfileVersion()
          const currentProfileId = activeProfileId()
          if (currentProfileId !== seenProfileId) {
            seenProfileId = currentProfileId
            setOverrides(emptyOverrides(currentProfileId))
          }
        })
        return { enabled, setEnabled, region, setRegion, overrides, setOverrides }
      })
    : null

export function exploreAllLevels(): boolean {
  if (import.meta.env.MODE === 'production' || !store) return false
  return store.enabled()
}

export function setExploreAllLevels(enabled: boolean): void {
  if (import.meta.env.MODE === 'production' || !store) return
  store.setEnabled(enabled)
  writeStoredEnabled(enabled)
  if (!enabled) {
    store.setOverrides(emptyOverrides(activeProfileId()))
    store.setRegion('auto')
    writeStoredRegion('auto')
  }
}

export function exploreRegion(): ExploreRegion {
  if (import.meta.env.MODE === 'production' || !store) return 'auto'
  return store.region()
}

export function setExploreRegion(region: ExploreRegion): void {
  if (import.meta.env.MODE === 'production' || !store) return
  store.setRegion(region)
  writeStoredRegion(region)
}

export function exploreAnswers(profileId = activeProfileId()): AnswerChanges {
  if (import.meta.env.MODE === 'production' || !store) return {}
  const current = store.overrides()
  return current.profileId === profileId ? current.answerChanges : {}
}

export function exploreEssentialOverrides(
  profileId = activeProfileId()
): Readonly<Record<number, boolean>> {
  if (import.meta.env.MODE === 'production' || !store) return {}
  const current = store.overrides()
  return current.profileId === profileId ? current.essentialOverrides : {}
}

export function applyExploreAnswers(profileId: number, changes: AnswerChanges): void {
  if (import.meta.env.MODE === 'production' || !store) return
  store.setOverrides((prev) => {
    const base = prev.profileId === profileId ? prev : emptyOverrides(profileId)
    return {
      ...base,
      answerChanges: { ...base.answerChanges, ...changes },
    }
  })
}

export function applyExploreEssentials(
  profileId: number,
  next: Readonly<Record<number, boolean>>
): void {
  if (import.meta.env.MODE === 'production' || !store) return
  store.setOverrides((prev) => {
    const base = prev.profileId === profileId ? prev : emptyOverrides(profileId)
    return {
      ...base,
      essentialOverrides: { ...base.essentialOverrides, ...next },
    }
  })
}

export function resetExplorePreview(): void {
  if (import.meta.env.MODE === 'production' || !store) return
  store.setOverrides(emptyOverrides(activeProfileId()))
  store.setRegion('auto')
  writeStoredRegion('auto')
}

export function __resetExploreForTest(): void {
  if (import.meta.env.MODE === 'production' || !store) return
  store.setEnabled(false)
  store.setRegion('auto')
  store.setOverrides(emptyOverrides(activeProfileId()))
  writeStoredEnabled(false)
  writeStoredRegion('auto')
}

const PREVIEW_INCOME_CATEGORIES: readonly WindowCategory[] = [
  {
    id: -101,
    name: 'Salary (preview)',
    type: 'income',
    perMonth: 3000,
    essential: false,
    via: null,
  },
  {
    id: -102,
    name: 'Family help (preview)',
    type: 'income',
    perMonth: 400,
    essential: false,
    via: null,
  },
]

const PREVIEW_EXPENSE_CATEGORIES: readonly WindowCategory[] = [
  {
    id: -201,
    name: 'Rent (preview)',
    type: 'expense',
    perMonth: 1000,
    essential: true,
    via: 'kind',
  },
  {
    id: -202,
    name: 'Groceries (preview)',
    type: 'expense',
    perMonth: 400,
    essential: true,
    via: 'kind',
  },
  {
    id: -203,
    name: 'Dining out (preview)',
    type: 'expense',
    perMonth: 150,
    essential: false,
    via: 'kind',
  },
]

const PREVIEW_YEARLY_BILLS = { count: 1, perYear: 600, perMonth: 50 } as const
const PREVIEW_SUBSCRIPTIONS = { count: 3, perMonth: 45 } as const

/** All questions shown for `circle` while Explore all levels preview mode is active. */
export function exploreCircleQuestions(
  circle: CircleNumber,
  facts: GuidanceFacts,
  gate: boolean
): CircleQuestion[] {
  if (import.meta.env.MODE === 'production') return []
  switch (circle) {
    case 1:
    case 6:
      return []
    case 2:
      return ['support']
    case 3:
      return ['essentials']
    case 4: {
      const out: CircleQuestion[] = []
      if (gate && freeMoneyQuestion(facts.region)) out.push('free-money')
      if (facts.yearlyBills) out.push('yearly-bills')
      out.push('essentials')
      return out
    }
    case 5:
      return ['saved-elsewhere']
    case 7:
      return ['enough']
  }
}

/**
 * Derive an ephemeral preview `GuidanceView` from `base` without mutating real settings,
 * categories, or guidance store state.
 */
export function buildExploreView(base: GuidanceView): GuidanceView {
  if (import.meta.env.MODE === 'production') return base

  const chosenRegion = exploreRegion()
  const region: RegionChoice =
    chosenRegion === 'auto' ? base.region : { region: chosenRegion, reason: 'answer', via: null }

  const changes = exploreAnswers(base.profileId)
  const essentialOverrides = exploreEssentialOverrides(base.profileId)
  const answers = readAnswers(mergeAnswers(base.inputs.answers, changes))
  const inputs: GuidanceInputs = { ...base.inputs, answers }

  const baseFactsAnswers = factsAnswersOf(base.inputs.answers, {
    region: base.region.region,
    currency: base.inputs.currency,
  })
  const nextFactsAnswers = factsAnswersOf(answers, {
    region: region.region,
    currency: base.inputs.currency,
  })

  const rawWindowCategories = [...(base.facts.windowCategories ?? [])]
  const rawSnapshotCategories = [...((base.snapshot.categories ?? []) as KindedCategory[])]

  if (!rawWindowCategories.some((cat) => cat.type === 'income')) {
    rawWindowCategories.push(...PREVIEW_INCOME_CATEGORIES)
  }

  const lookup = categoryLookup(rawSnapshotCategories)
  const hasEligibleExpense = rawWindowCategories.some((cat) => {
    const stored = lookup(cat.id)
    return cat.type === 'expense' && stored !== undefined && takesEssential(stored, lookup)
  })
  if (!hasEligibleExpense) {
    rawWindowCategories.push(...PREVIEW_EXPENSE_CATEGORIES)
    for (const sample of PREVIEW_EXPENSE_CATEGORIES) {
      rawSnapshotCategories.push({ id: sample.id, name: sample.name, type: 'expense' })
    }
  }

  let essentialsDelta = 0
  const windowCategories = rawWindowCategories.map((cat) => {
    const override = essentialOverrides[cat.id]
    if (override === undefined || override === cat.essential) return cat
    if (cat.type === 'expense') {
      essentialsDelta += override ? cat.perMonth : -cat.perMonth
    }
    return { ...cat, essential: override, via: 'chosen' as const }
  })

  const baseSupport = new Set(baseFactsAnswers.supportCategoryIds ?? [])
  const nextSupport = new Set(nextFactsAnswers.supportCategoryIds ?? [])
  let supportDelta = 0
  for (const cat of windowCategories) {
    if (cat.type !== 'income') continue
    const was = baseSupport.has(cat.id)
    const now = nextSupport.has(cat.id)
    if (!was && now) supportDelta += cat.perMonth
    else if (was && !now) supportDelta -= cat.perMonth
  }

  const savedElsewhereDelta =
    (nextFactsAnswers.savedElsewhere ?? 0) - (baseFactsAnswers.savedElsewhere ?? 0)

  const income = base.facts.income ?? 3000
  const ownIncome = Math.max(0, (base.facts.ownIncome ?? income) - supportDelta)
  const spending = base.facts.spending ?? 2200
  const annualSpending = base.facts.annualSpending ?? spending * 12
  const baseEssentials = base.facts.essentials ?? 1400
  const essentials = Math.max(0, baseEssentials + essentialsDelta)
  const liquid = base.facts.averaged ? base.facts.liquid : (base.facts.liquid ?? 3200)
  const cushionMonths =
    essentialsDelta !== 0 && liquid !== null
      ? essentials > 0
        ? liquid / essentials
        : Number.POSITIVE_INFINITY
      : base.facts.averaged
        ? base.facts.cushionMonths
        : (base.facts.cushionMonths ??
          (essentials > 0 && liquid !== null ? liquid / essentials : 2))
  const invested = Math.max(0, base.facts.invested + savedElsewhereDelta)

  const existingKinds = base.facts.spendingByKind
  const hasHousing =
    existingKinds !== undefined &&
    existingKinds !== null &&
    (existingKinds.housing ?? 0) + (existingKinds.utilities ?? 0) > 0
  const spendingByKind = existingKinds
    ? hasHousing
      ? existingKinds
      : { ...existingKinds, housing: 900 }
    : { housing: 900, groceries: 350, eating_out: 150, transport: 200 }

  const facts: GuidanceFacts = {
    ...base.facts,
    region: region.region,
    averaged: true,
    sortedShare: base.facts.sortedShare ?? 95,
    income,
    ownIncome,
    spending,
    annualSpending,
    essentials,
    liquid,
    cushionMonths,
    invested,
    yearlyBills: base.facts.yearlyBills ?? PREVIEW_YEARLY_BILLS,
    subscriptions: base.facts.subscriptions ?? PREVIEW_SUBSCRIPTIONS,
    spendingByKind,
    windowCategories,
    freeMoney: nextFactsAnswers.freeMoney ?? null,
    setsAsideYearly: nextFactsAnswers.setsAsideYearly ?? null,
    enoughPerYear: nextFactsAnswers.enoughPerYear ?? null,
  }

  const gate = true
  const placement = placeCircle(facts, { freeMoney: gate })
  const rows = ledgerRows(placement, facts, base.words)
  const status = ledgerStatus(placement, facts, base.words)
  const next = nextStepOf({ placement, facts, orientation: null, words: base.words })
  const nextOnceHidden = nextStepOnceHidden({
    placement,
    facts,
    orientation: null,
    words: base.words,
  })

  return {
    ...base,
    snapshot: { ...base.snapshot, categories: rawSnapshotCategories } as AchievementsSnapshot,
    inputs,
    gate,
    region,
    facts,
    placement,
    rows,
    status,
    next,
    nextOnceHidden,
  }
}
