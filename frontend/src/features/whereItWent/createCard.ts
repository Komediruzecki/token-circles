import { batch, createMemo, createSignal } from 'solid-js'
import { aggregateProfileEntries, availablePeriods } from './data/aggregate'
import { findAvailableEntries } from './data/findEntries'
import { readProfileSnapshot } from './data/readProfile'
import { loadDraft, saveDraft } from './draft'
import { layoutCard, leadOf } from './model'
import { cardInputFromPreset, createBlankGroups } from './presets'
import type { ThemeId } from '../../core/themes'
import type { EntriesSource } from '../publicCards/types'
import type { AvailableProfile, EntriesAvailability } from './data/findEntries'
import type { ProfileSnapshot } from './data/readProfile'
import type { TokenFaceSpec } from './faces'
import type { CardInput, DisplayMode, GroupEntry, GroupingMode, Per, PeriodMode } from './model'
import type { PresetId } from './presets'

export interface RealDataState {
  availability: EntriesAvailability | null
  loading: boolean
  error: string | null
  active: boolean
  profileId: number | null
  snapshot: ProfileSnapshot | null
  months: string[]
  years: number[]
  selectedMonth: string
  selectedYear: number
}

export function createCardStore(defaults?: {
  period?: PeriodMode
  theme?: ThemeId
  currency?: string
  source?: EntriesSource
  onThemeChange?: (next: ThemeId) => void
  onCurrencyChange?: (next: string) => void
}) {
  const initialBase = createBlankGroups()
  const restored = loadDraft(initialBase)

  const initialInput: CardInput = restored
    ? {
        period: restored.period ?? defaults?.period ?? 'both',
        currency: restored.currency ?? defaults?.currency ?? 'EUR',
        theme: defaults?.theme ?? restored.theme ?? 'dark',
        display: restored.display ?? 'amounts',
        grouping: 'groups',
        income: restored.income ?? { typed: null, real: null },
        groups: restored.groups ?? initialBase,
        realPeriod: null,
      }
    : cardInputFromPreset('balanced', {
        period: defaults?.period,
        theme: defaults?.theme,
        currency: defaults?.currency,
      })

  const [input, setInput] = createSignal<CardInput>(initialInput)
  const [isExample, setIsExample] = createSignal<boolean>(restored === null)
  const [activePreset, setActivePreset] = createSignal<PresetId | null>(
    restored === null ? 'balanced' : null
  )
  const [savedCustom, setSavedCustom] = createSignal<CardInput | null>(
    restored ? initialInput : null
  )
  const [openGroupIndex, setOpenGroupIndex] = createSignal<number>(0)
  const [waveTick, setWaveTick] = createSignal<{ seq: number; immediate: boolean }>({
    seq: 0,
    immediate: true,
  })
  let readSeq = 0

  const [realState, setRealState] = createSignal<RealDataState>({
    availability: defaults?.source?.availability() ?? null,
    loading: false,
    error: null,
    active: false,
    profileId: defaults?.source?.profileId() ?? null,
    snapshot: null,
    months: [],
    years: [],
    selectedMonth: '',
    selectedYear: new Date().getFullYear(),
  })

  const bumpWave = (immediate: boolean) => {
    setWaveTick((prev) => ({ seq: prev.seq + 1, immediate }))
  }

  const persistIfCustom = (next: CardInput, example = isExample()) => {
    if (!next.realPeriod && !example) {
      setSavedCustom(next)
      saveDraft(next)
    }
  }

  /** Replace example values cleanly on the visitor's first real edit, keeping each field's cadence. */
  const prepareForTyping = (cur: CardInput): CardInput => {
    if (activePreset() !== null) {
      setActivePreset(null)
    }
    if (!isExample()) return cur
    setIsExample(false)
    const prevPerByGroup = new Map(cur.groups.map((g) => [g.key, g.typed?.per]))
    return {
      ...cur,
      income: {
        typed: cur.income.typed ? { cents: null, per: cur.income.typed.per } : null,
        real: null,
      },
      groups: createBlankGroups().map((g) => {
        const per = prevPerByGroup.get(g.key)
        return per ? { ...g, typed: { cents: null, per } } : g
      }),
      realPeriod: null,
    }
  }

  const primaryLayout = createMemo(() => {
    const cur = input()
    return layoutCard(cur, leadOf(cur.period))
  })

  const secondaryLayout = createMemo(() => {
    const cur = input()
    if (cur.period !== 'both' || cur.realPeriod === null) return null
    return layoutCard(cur, 'year')
  })

  /** Unified 9-slot face catalogue indexed directly by row.tone so row re-ordering never shifts atlas indices. */
  const faceCatalogue = createMemo<{
    faces: TokenFaceSpec[]
    indexOf: (id: string) => number
  }>(() => {
    const slots: TokenFaceSpec[] = Array.from({ length: 9 }, (_, i) => ({ id: `empty:${i}` }))
    const idx = new Map<string, number>()
    const register = (row: { face: TokenFaceSpec; tone: number }) => {
      if (row.tone >= 0 && row.tone < 9) {
        slots[row.tone] = row.face
        idx.set(row.face.id, row.tone)
      }
    }
    for (const row of primaryLayout().rows) register(row)
    const sec = secondaryLayout()
    if (sec) {
      for (const row of sec.rows) {
        if (!idx.has(row.face.id)) register(row)
      }
    }
    return {
      faces: slots,
      indexOf: (id: string) => idx.get(id) ?? -1,
    }
  })

  const applyPreset = (id: PresetId) => {
    const cur = input()
    const next = cardInputFromPreset(id, {
      period: cur.period,
      theme: cur.theme,
      currency: id === 'blank' ? cur.currency : undefined,
      display: cur.display,
    })
    batch(() => {
      setInput(next)
      setIsExample(id !== 'blank')
      setActivePreset(id)
      setRealState((prev) => ({ ...prev, active: false, error: null }))
      bumpWave(true)
    })
  }

  const restoreCustomDraft = () => {
    const draft = savedCustom()
    if (!draft) return
    const cur = input()
    const restoredInput: CardInput = {
      ...draft,
      theme: cur.theme,
      display: cur.display,
      realPeriod: null,
    }
    batch(() => {
      setIsExample(false)
      setActivePreset(null)
      setRealState((prev) => ({ ...prev, active: false, error: null }))
      setInput(restoredInput)
      bumpWave(true)
    })
  }

  const hasCustomDraft = createMemo(() => savedCustom() !== null)

  const setPeriod = (period: PeriodMode) => {
    batch(() => {
      setInput((cur) => {
        const next = { ...cur, period }
        persistIfCustom(next)
        return next
      })
      bumpWave(true)
    })
  }

  const setCurrency = (currency: string, fromShell = false) => {
    setInput((cur) => {
      if (fromShell && cur.realPeriod !== null) return cur
      if (cur.currency === currency) return cur
      const next = { ...cur, currency }
      persistIfCustom(next)
      return next
    })
    if (!fromShell) defaults?.onCurrencyChange?.(currency)
  }

  const setTheme = (theme: ThemeId) => {
    setInput((cur) => {
      if (cur.theme === theme) return cur
      const next = { ...cur, theme }
      persistIfCustom(next)
      return next
    })
    defaults?.onThemeChange?.(theme)
  }

  const setDisplay = (display: DisplayMode) => {
    setInput((cur) => {
      const next = { ...cur, display }
      persistIfCustom(next)
      return next
    })
  }

  const setIncomeAmount = (units: number | null) => {
    batch(() => {
      setInput((cur) => {
        const base = prepareForTyping(cur)
        const per: Per = base.income.typed?.per ?? (base.period === 'year' ? 'year' : 'month')
        const cents = units === null ? null : Math.max(0, Math.round(units * 100))
        const next: CardInput = {
          ...base,
          income: {
            ...base.income,
            typed: cents === null && base.income.real !== null ? null : { cents, per },
          },
        }
        persistIfCustom(next, false)
        return next
      })
      bumpWave(false)
    })
  }

  const convertExampleCents = (
    cents: number | null | undefined,
    fromPer: Per,
    toPer: Per
  ): number | null => {
    if (cents === null || cents === undefined) return null
    if (fromPer === toPer) return cents
    return toPer === 'year' ? Math.round(cents * 12) : Math.round(cents / 12)
  }

  const setIncomePer = (per: Per) => {
    batch(() => {
      setInput((cur) => {
        if (isExample()) {
          const prevPer = cur.income.typed?.per ?? 'month'
          const nextCents = convertExampleCents(cur.income.typed?.cents, prevPer, per)
          return {
            ...cur,
            income: { ...cur.income, typed: { cents: nextCents, per } },
          }
        }
        const cents = cur.income.typed?.cents ?? null
        const next: CardInput = {
          ...cur,
          income: { ...cur.income, typed: { cents, per } },
        }
        persistIfCustom(next)
        return next
      })
      bumpWave(true)
    })
  }

  const undoIncomeOverride = () => {
    batch(() => {
      setInput((cur) => ({
        ...cur,
        income: { ...cur.income, typed: null },
      }))
      bumpWave(true)
    })
  }

  const updateGroup = (
    groupKey: string,
    updater: (g: GroupEntry) => GroupEntry,
    immediate = false
  ) => {
    batch(() => {
      setInput((cur) => {
        const base = prepareForTyping(cur)
        const groups = base.groups.map((g) => (g.key === groupKey ? updater(g) : g))
        const next: CardInput = { ...base, groups }
        persistIfCustom(next, false)
        return next
      })
      bumpWave(immediate)
    })
  }

  const setGroupAmount = (groupKey: string, units: number | null) => {
    updateGroup(
      groupKey,
      (g) => {
        const per: Per = g.typed?.per ?? (input().period === 'year' ? 'year' : 'month')
        const cents = units === null ? null : Math.max(0, Math.round(units * 100))
        return {
          ...g,
          typed: cents === null && g.real !== null ? null : { cents, per },
        }
      },
      false
    )
  }

  const setGroupPer = (groupKey: string, per: Per) => {
    if (isExample()) {
      batch(() => {
        setInput((cur) => ({
          ...cur,
          groups: cur.groups.map((g) => {
            if (g.key !== groupKey) return g
            const prevPer = g.typed?.per ?? 'month'
            const nextCents = convertExampleCents(g.typed?.cents, prevPer, per)
            return { ...g, typed: { cents: nextCents, per } }
          }),
        }))
        bumpWave(true)
      })
      return
    }
    updateGroup(
      groupKey,
      (g) => ({
        ...g,
        typed: { cents: g.typed?.cents ?? null, per },
      }),
      true
    )
  }

  const undoGroupOverride = (groupKey: string) => {
    updateGroup(
      groupKey,
      (g) => ({
        ...g,
        typed: null,
        items: g.items.map((item) => ({ ...item, typed: { ...item.typed, cents: null } })),
      }),
      true
    )
  }

  const setSubItemAmount = (groupKey: string, itemKey: string, units: number | null) => {
    updateGroup(
      groupKey,
      (g) => ({
        ...g,
        items: g.items.map((item) =>
          item.key === itemKey
            ? {
                ...item,
                typed: {
                  ...item.typed,
                  cents: units === null ? null : Math.max(0, Math.round(units * 100)),
                },
              }
            : item
        ),
      }),
      false
    )
  }

  const setSubItemPer = (groupKey: string, itemKey: string, per: Per) => {
    updateGroup(
      groupKey,
      (g) => ({
        ...g,
        items: g.items.map((item) =>
          item.key === itemKey ? { ...item, typed: { ...item.typed, per } } : item
        ),
      }),
      true
    )
  }

  const addCustomSubItem = (groupKey: string, rawLabel: string): string | null => {
    const label = rawLabel.trim()
    if (!label) return null
    const slug = `${groupKey}:custom:${Date.now().toString(36)}`
    updateGroup(
      groupKey,
      (g) => ({
        ...g,
        items: [
          ...g.items,
          {
            key: slug,
            label,
            icon: g.icon,
            typed: { cents: null, per: input().period === 'year' ? 'year' : 'month' },
            custom: true,
          },
        ],
      }),
      false
    )
    return slug
  }

  // Real data hydration
  const discoverEntries = async () => {
    const found = defaults?.source ? await defaults.source.discover() : await findAvailableEntries()
    const firstId =
      found.kind === 'cloud' || found.kind === 'local' ? (found.profiles[0]?.id ?? null) : null
    setRealState((prev) => ({
      ...prev,
      availability: found,
      profileId: prev.profileId ?? defaults?.source?.profileId() ?? firstId,
    }))
  }

  const applyAggregated = (
    snapshot: ProfileSnapshot,
    month: string,
    year: number,
    grouping: GroupingMode
  ) => {
    const cur = input()
    const agg = aggregateProfileEntries(snapshot.entries, snapshot.categories, snapshot.currency, {
      month,
      year,
      lead: leadOf(cur.period),
    })
    const targetGroups = grouping === 'categories' ? agg.categories : agg.groups
    batch(() => {
      setIsExample(false)
      setActivePreset(null)
      setOpenGroupIndex(0)
      setInput({
        ...cur,
        currency: snapshot.currency,
        grouping,
        income: { typed: null, real: agg.income },
        groups: targetGroups,
        realPeriod: agg.realPeriod,
      })
      bumpWave(true)
    })
  }

  const fillFromEntries = async (requestedProfileId?: number) => {
    const st = realState()
    const avail = st.availability
    if (!avail || (avail.kind !== 'cloud' && avail.kind !== 'local')) return
    const pid = requestedProfileId ?? st.profileId ?? avail.profiles[0]?.id
    if (pid === undefined || pid === null) return

    const seq = ++readSeq
    setRealState((prev) => ({ ...prev, loading: true, error: null }))
    try {
      const snapshot = defaults?.source
        ? await defaults.source.entries(pid)
        : await readProfileSnapshot(avail.kind, pid)
      if (seq !== readSeq) return
      defaults?.source?.setProfileId(pid)
      const periods = availablePeriods(snapshot.entries)
      batch(() => {
        setRealState((prev) => ({
          ...prev,
          loading: false,
          error: null,
          active: true,
          profileId: pid,
          snapshot,
          months: periods.months,
          years: periods.years,
          selectedMonth: periods.defaultMonth,
          selectedYear: periods.defaultYear,
        }))
        applyAggregated(snapshot, periods.defaultMonth, periods.defaultYear, input().grouping)
      })
    } catch {
      if (seq !== readSeq) return
      setRealState((prev) => ({
        ...prev,
        loading: false,
        error: "Couldn't read your entries. Try again.",
      }))
    }
  }

  const selectRealMonth = (month: string) => {
    const st = realState()
    if (!st.snapshot) return
    const yr = Number.parseInt(month.slice(0, 4), 10) || st.selectedYear
    batch(() => {
      setRealState((prev) => ({ ...prev, selectedMonth: month, selectedYear: yr }))
      applyAggregated(st.snapshot!, month, yr, input().grouping)
    })
  }

  const selectRealYear = (year: number) => {
    const st = realState()
    if (!st.snapshot) return
    const now = new Date()
    const curYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
    const monthInYear =
      st.months.find((m) => m.startsWith(`${year}-`) && m < curYm) ??
      st.months.find((m) => m.startsWith(`${year}-`)) ??
      st.selectedMonth
    batch(() => {
      setRealState((prev) => ({ ...prev, selectedYear: year, selectedMonth: monthInYear }))
      applyAggregated(st.snapshot!, monthInYear, year, input().grouping)
    })
  }

  const setGrouping = (grouping: GroupingMode) => {
    const st = realState()
    if (!st.active || !st.snapshot) {
      setInput((cur) => ({ ...cur, grouping }))
      return
    }
    applyAggregated(st.snapshot, st.selectedMonth, st.selectedYear, grouping)
  }

  const clearRealData = () => {
    if (hasCustomDraft()) {
      restoreCustomDraft()
      return
    }
    setRealState((prev) => ({ ...prev, active: false, error: null }))
    applyPreset('balanced')
  }

  const profiles = createMemo<AvailableProfile[]>(() => {
    const avail = realState().availability
    return avail && (avail.kind === 'cloud' || avail.kind === 'local') ? avail.profiles : []
  })

  return {
    input,
    isExample,
    activePreset,
    hasCustomDraft,
    restoreCustomDraft,
    openGroupIndex,
    setOpenGroupIndex,
    waveTick,
    bumpWave,
    primaryLayout,
    secondaryLayout,
    faceCatalogue,
    realState,
    profiles,
    applyPreset,
    setPeriod,
    setCurrency,
    setTheme,
    setDisplay,
    setIncomeAmount,
    setIncomePer,
    undoIncomeOverride,
    setGroupAmount,
    setGroupPer,
    undoGroupOverride,
    setSubItemAmount,
    setSubItemPer,
    addCustomSubItem,
    discoverEntries,
    fillFromEntries,
    selectRealMonth,
    selectRealYear,
    setGrouping,
    clearRealData,
  }
}

export type CardStore = ReturnType<typeof createCardStore>
