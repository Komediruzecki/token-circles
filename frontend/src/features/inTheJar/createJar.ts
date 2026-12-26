import { batch, createMemo, createSignal } from 'solid-js'
import { findAvailableEntries } from '../whereItWent/data/findEntries'
import { readProfileSnapshot } from '../whereItWent/data/readProfile'
import { JAR, MAX_JAR_TOKENS } from './column/plan'
import { jarCopy } from './copy'
import { buildJarSources } from './data/jarSources'
import { readMoneySnapshot } from './data/readMoney'
import { clearJarDraft, loadJarDraftWithMeta, saveJarDraft } from './draft'
import { detectEurRegion } from './goods'
import { layoutJar } from './layout'
import { isFourDigitYear, MAX_JAR_LAYERS, MAX_LAYER_LABEL_CHARS } from './model'
import { jarInputFromPreset } from './presets'
import type { ThemeId } from '../../core/themes'
import type { EntriesSource, KeptHandoff } from '../publicCards/types'
import type { AvailableProfile, EntriesAvailability } from '../whereItWent/data/findEntries'
import type { HeldJarScale } from './column/plan'
import type { PourBurst } from './column/types'
import type { JarRealSources } from './data/jarSources'
import type {
  BuiltinGoodId,
  GoodId,
  JarDisplayMode,
  JarInput,
  JarLayer,
  JarSourceKind,
} from './model'
import type { JarPresetId } from './presets'

export interface JarRealState {
  availability: EntriesAvailability | null
  loading: boolean
  error: string | null
  active: boolean
  profileId: number | null
  profileCurrency: string | null
  sources: JarRealSources | null
  selectedGoalId: number | null
}

let layerSeq = 100

export function createJarStore(opts?: {
  theme?: ThemeId
  currency?: string
  source?: EntriesSource
  onThemeChange?: (next: ThemeId) => void
  onCurrencyChange?: (next: string) => void
  onClearHandoffs?: () => void
}) {
  const restored = loadJarDraftWithMeta()
  const eurRegion = detectEurRegion()

  const initialInput: JarInput = restored
    ? {
        ...restored.input,
        theme: opts?.theme ?? restored.input.theme,
      }
    : jarInputFromPreset('six-years', {
        theme: opts?.theme ?? 'dark',
        currency: opts?.currency ?? 'EUR',
      })

  const [input, setInput] = createSignal<JarInput>(initialInput)
  const [isExample, setIsExample] = createSignal<boolean>(restored === null)
  const [fromReal, setFromReal] = createSignal<boolean>(false)
  const [activePreset, setActivePreset] = createSignal<JarPresetId | null>(
    restored === null ? 'six-years' : null
  )
  const [savedCustom, setSavedCustom] = createSignal<JarInput | null>(
    restored ? initialInput : null
  )
  const [held, setHeld] = createSignal<HeldJarScale | null>(null)
  const [bursts, setBursts] = createSignal<PourBurst[]>([])
  const [burstSeq, setBurstSeq] = createSignal(0)
  const [activeLayerId, setActiveLayerId] = createSignal<string | null>(
    initialInput.layers[initialInput.layers.length - 1]?.id ?? null
  )
  const appliedHandoffIds = new Set<string>(restored?.appliedHandoffIds ?? [])
  let readSeq = 0

  const [realState, setRealState] = createSignal<JarRealState>({
    availability: opts?.source?.availability() ?? null,
    loading: false,
    error: null,
    active: false,
    profileId: opts?.source?.profileId() ?? null,
    profileCurrency: null,
    sources: null,
    selectedGoalId: null,
  })

  const activeLayerIndex = (): number => {
    const layers = input().layers
    if (layers.length === 0) return 0
    const id = activeLayerId()
    if (id) {
      const idx = layers.findIndex((l) => l.id === id)
      if (idx >= 0) return idx
    }
    return layers.length - 1
  }

  const setActiveLayerIndex = (index: number) => {
    const layers = input().layers
    const clamped = Math.max(0, Math.min(layers.length - 1, index))
    setActiveLayerId(layers[clamped]?.id ?? null)
  }

  /** Never persist real profile data (even after one edit) or unmodified examples to sessionStorage. */
  const persistIfCustom = (next: JarInput, example = isExample(), derivedFromReal = fromReal()) => {
    if (next.realSource === null && !example && !derivedFromReal) {
      setSavedCustom(next)
      saveJarDraft(next, [...appliedHandoffIds])
    }
  }

  /** First real edit of an example clears the other layers' amounts while keeping their labels. */
  const prepareForTyping = (cur: JarInput, editedLayerId?: string): JarInput => {
    if (activePreset() !== null) setActivePreset(null)
    if (!isExample()) return cur
    setIsExample(false)
    return {
      ...cur,
      layers: cur.layers.map((l) => (l.id === editedLayerId ? l : { ...l, cents: 0 })),
      singleCents: cur.singleMode ? 0 : null,
      goal: null,
      deficitNote: null,
      deficitNoteHidden: null,
      realSource: null,
    }
  }

  const layout = (columnHeight: number = JAR.h) => layoutJar(input(), columnHeight, held())
  const primaryLayout = createMemo(() => layoutJar(input(), JAR.h, held()))
  const copy = createMemo(() => jarCopy(input(), primaryLayout(), isExample(), eurRegion))

  /** Hold unit and token thickness while editing so the stack rises into headspace instead of rescaling. */
  const holdScale = () => {
    const plan = primaryLayout().plan
    if (plan.unit !== null && plan.unit > 0 && plan.thick > 0) {
      setHeld({ unit: plan.unit, thick: plan.thick })
    } else {
      setHeld(null)
    }
  }

  const releaseScale = () => {
    setHeld(null)
  }

  const checkHeldRefit = (next: JarInput) => {
    const curHeld = held()
    if (!curHeld || next.display === 'shares') return
    const visible = next.singleMode
      ? [
          { id: 'single', label: next.singleLabel, cents: Math.max(0, next.singleCents ?? 0) },
        ].filter((l) => l.cents > 0)
      : next.layers.filter((l) => l.cents > 0)
    if (visible.length === 0) return
    const totalUnits = visible.reduce((acc, l) => acc + l.cents, 0) / 100
    const n = Math.max(visible.length, Math.round(totalUnits / curHeld.unit))
    const gapsTotal = JAR.gap * (visible.length - 1)
    if (n > MAX_JAR_TOKENS || JAR.foot + n * curHeld.thick + gapsTotal > JAR.h - 4) {
      const refit = layoutJar(next, JAR.h, null)
      if (refit.plan.unit !== null && refit.plan.thick > 0) {
        setHeld({ unit: refit.plan.unit, thick: refit.plan.thick })
      } else {
        setHeld(null)
      }
    }
  }

  const setTheme = (theme: ThemeId) => {
    setInput((cur) => {
      if (cur.theme === theme) return cur
      const next = { ...cur, theme }
      persistIfCustom(next)
      return next
    })
    opts?.onThemeChange?.(theme)
  }

  const setDisplay = (display: JarDisplayMode) => {
    setInput((cur) => {
      const next = { ...cur, display }
      persistIfCustom(next)
      return next
    })
  }

  const setCurrency = (currency: string, fromShell = false) => {
    setInput((cur) => {
      if (fromShell && (!isExample() || cur.realSource !== null)) return cur
      if (cur.currency === currency) return cur
      const next = { ...cur, currency }
      persistIfCustom(next)
      return next
    })
    if (!fromShell) opts?.onCurrencyChange?.(currency)
  }

  const applyPreset = (id: JarPresetId) => {
    const cur = input()
    const next = jarInputFromPreset(id, {
      theme: cur.theme,
      currency: id === 'blank' ? cur.currency : undefined,
      display: cur.display,
    })
    appliedHandoffIds.clear()
    opts?.onClearHandoffs?.()
    batch(() => {
      setInput(next)
      setIsExample(id !== 'blank')
      setFromReal(false)
      setActivePreset(id)
      setHeld(null)
      setActiveLayerId(next.layers[next.layers.length - 1]?.id ?? null)
      setRealState((prev) => ({ ...prev, active: false, error: null }))
      if (id === 'blank') clearJarDraft()
    })
  }

  const setSingleMode = (singleMode: boolean) => {
    setInput((cur) => {
      if (cur.singleMode === singleMode) return cur
      const sum = cur.layers.reduce((acc, l) => acc + Math.max(0, l.cents), 0)
      const next: JarInput = {
        ...cur,
        singleMode,
        singleCents: singleMode ? (cur.singleCents ?? sum) : null,
      }
      persistIfCustom(next)
      return next
    })
  }

  const setLayerLabelById = (layerId: string, rawLabel: string) => {
    const clean = rawLabel.slice(0, MAX_LAYER_LABEL_CHARS)
    setInput((cur) => {
      if (cur.singleMode) {
        const next = { ...cur, singleLabel: clean }
        persistIfCustom(next)
        return next
      }
      const next: JarInput = {
        ...cur,
        layers: cur.layers.map((l) => (l.id === layerId ? { ...l, label: clean } : l)),
      }
      persistIfCustom(next)
      return next
    })
  }

  const setLayerLabel = (index: number, rawLabel: string) => {
    const cur = input()
    if (cur.singleMode) {
      setLayerLabelById('single', rawLabel)
      return
    }
    const target = cur.layers[index]
    if (target) setLayerLabelById(target.id, rawLabel)
  }

  /** Sort ascending by year on label blur whenever every layer has a four-digit year label. */
  const sortYearsIfApplicable = () => {
    setInput((cur) => {
      if (cur.singleMode || cur.layers.length < 2) return cur
      if (!cur.layers.every((l) => isFourDigitYear(l.label))) return cur
      const sorted = [...cur.layers].sort(
        (a, b) => Number.parseInt(a.label.trim(), 10) - Number.parseInt(b.label.trim(), 10)
      )
      const changed = sorted.some((l, i) => l.id !== cur.layers[i]?.id)
      if (!changed) return cur
      const next = { ...cur, layers: sorted }
      persistIfCustom(next)
      return next
    })
  }

  const setLayerAmountById = (layerId: string, units: number | null) => {
    const cents = units === null ? 0 : Math.max(0, Math.round(units * 100))
    setInput((cur) => {
      if (cur.singleMode || layerId === 'single') {
        const base = prepareForTyping(cur, 'single')
        const next: JarInput = { ...base, singleCents: cents, realSource: null }
        checkHeldRefit(next)
        persistIfCustom(next, false)
        return next
      }
      const base = prepareForTyping(cur, layerId)
      const next: JarInput = {
        ...base,
        singleCents: null,
        layers: base.layers.map((l) => (l.id === layerId ? { ...l, cents } : l)),
        realSource: null,
      }
      checkHeldRefit(next)
      persistIfCustom(next, false)
      return next
    })
  }

  const setLayerAmount = (index: number, units: number | null) => {
    const cur = input()
    if (cur.singleMode) {
      setLayerAmountById('single', units)
      return
    }
    const target = cur.layers[index]
    if (target) setLayerAmountById(target.id, units)
  }

  /**
   * Quick tactile pour (`+100` / `+1,000`): keeps an active example intact (does NOT wipe sibling
   * layers) and queues a glass token fall burst unless `reducedMotion` is true.
   */
  const pourIntoLayerById = (
    layerId: string | null,
    deltaUnits: number,
    isLarge: boolean,
    reducedMotion: boolean
  ) => {
    const addCents = Math.max(0, Math.round(deltaUnits * 100))
    if (addCents <= 0) return

    let burstVisibleIdx = 0
    setInput((cur) => {
      let next: JarInput
      if (cur.singleMode) {
        const base = cur.singleCents ?? cur.layers.reduce((s, l) => s + l.cents, 0)
        next = { ...cur, singleCents: base + addCents }
        burstVisibleIdx = 0
      } else {
        const targetId =
          (layerId && cur.layers.some((l) => l.id === layerId) ? layerId : null) ??
          cur.layers[cur.layers.length - 1]?.id
        const nextLayers = cur.layers.map((l) =>
          l.id === targetId ? { ...l, cents: l.cents + addCents } : l
        )
        const visibleAfter = nextLayers.filter((l) => l.cents > 0)
        const vIdx = visibleAfter.findIndex((l) => l.id === targetId)
        burstVisibleIdx = vIdx >= 0 ? vIdx : Math.max(0, visibleAfter.length - 1)
        next = {
          ...cur,
          singleCents: null,
          layers: nextLayers,
        }
      }
      checkHeldRefit(next)
      persistIfCustom(next)
      return next
    })

    if (!reducedMotion) {
      const nowMs =
        typeof window !== 'undefined' && typeof window.performance !== 'undefined'
          ? window.performance.now()
          : Date.now()
      setBursts((prev) => [
        ...prev.filter((b) => nowMs - b.startMs < 1100),
        { layerIndex: burstVisibleIdx, startMs: nowMs, isLarge },
      ])
      setBurstSeq((s) => s + 1)
    }
  }

  const pourIntoLayer = (
    index: number,
    deltaUnits: number,
    isLarge: boolean,
    reducedMotion: boolean
  ) => {
    const cur = input()
    if (cur.singleMode) {
      pourIntoLayerById('single', deltaUnits, isLarge, reducedMotion)
      return
    }
    const target = cur.layers[index] ?? cur.layers[cur.layers.length - 1]
    pourIntoLayerById(target?.id ?? null, deltaUnits, isLarge, reducedMotion)
  }

  /**
   * Add a new layer. If an example is currently showing, zero sibling example amounts (keeping
   * their labels) so typing into the new layer never mixes the visitor's money with example money.
   */
  const addLayer = (): string => {
    const cur = input()
    if (cur.layers.length >= MAX_JAR_LAYERS) {
      return cur.layers[cur.layers.length - 1]?.id ?? ''
    }
    let nextLabel = `Layer ${cur.layers.length + 1}`
    if (cur.layers.every((l) => isFourDigitYear(l.label)) && cur.layers.length > 0) {
      const years = cur.layers.map((l) => Number.parseInt(l.label.trim(), 10))
      const maxY = Math.max(...years)
      const minY = Math.min(...years)
      const thisYear = new Date().getFullYear()
      nextLabel = maxY < thisYear ? String(maxY + 1) : String(minY - 1)
    }
    const newLayer: JarLayer = {
      id: `layer-${++layerSeq}`,
      label: nextLabel,
      cents: 0,
    }
    batch(() => {
      setInput((prev) => {
        const cleared = prepareForTyping(prev, newLayer.id)
        const nextLayers = [...cleared.layers, newLayer]
        const shouldSort = nextLayers.every((l) => isFourDigitYear(l.label))
        const finalLayers = shouldSort
          ? [...nextLayers].sort(
              (a, b) => Number.parseInt(a.label.trim(), 10) - Number.parseInt(b.label.trim(), 10)
            )
          : nextLayers
        const next: JarInput = {
          ...cleared,
          singleMode: false,
          singleCents: null,
          layers: finalLayers,
          goal: null,
          realSource: null,
        }
        persistIfCustom(next, false)
        return next
      })
      setActiveLayerId(newLayer.id)
    })
    return newLayer.id
  }

  /**
   * Remove a layer by id. Preserves `isExample` so deleting a year from an example never turns
   * the remaining example years into a non-example total.
   */
  const removeLayerById = (layerId: string) => {
    const cur = input()
    if (cur.singleMode || cur.layers.length <= 1) return
    const removedIdx = cur.layers.findIndex((l) => l.id === layerId)
    if (removedIdx < 0) return
    const nextLayers = cur.layers.filter((l) => l.id !== layerId)
    const fallbackIdx = Math.max(0, Math.min(nextLayers.length - 1, removedIdx))
    batch(() => {
      setActivePreset(null)
      setInput((prev) => {
        const next: JarInput = {
          ...prev,
          singleCents: null,
          layers: nextLayers,
          realSource: null,
        }
        persistIfCustom(next)
        return next
      })
      if (activeLayerId() === layerId) {
        setActiveLayerId(nextLayers[fallbackIdx]?.id ?? null)
      }
    })
  }

  const removeLayer = (index: number) => {
    const target = input().layers[index]
    if (target) removeLayerById(target.id)
  }

  // Goods & prices
  const setGoodSlot = (slot: 0 | 1, goodId: GoodId) => {
    setInput((cur) => {
      const nextGoods: [GoodId, GoodId] = [cur.goods[0], cur.goods[1]]
      nextGoods[slot] = goodId
      const next: JarInput = {
        ...cur,
        goods: nextGoods,
        showSpendingRow: slot === 1 ? false : cur.showSpendingRow,
      }
      persistIfCustom(next)
      return next
    })
  }

  const setShowSpendingRow = (show: boolean) => {
    setInput((cur) => ({ ...cur, showSpendingRow: show }))
  }

  const setGoodPrice = (goodId: BuiltinGoodId, units: number | null) => {
    const cents = units === null ? null : Math.max(1, Math.round(units * 100))
    setInput((cur) => {
      const next: JarInput = {
        ...cur,
        priceOverrides: { ...cur.priceOverrides, [goodId]: cents },
      }
      persistIfCustom(next)
      return next
    })
  }

  const resetGoodPrice = (goodId: BuiltinGoodId) => {
    setInput((cur) => {
      const overrides = { ...cur.priceOverrides }
      delete overrides[goodId]
      const next: JarInput = { ...cur, priceOverrides: overrides }
      persistIfCustom(next)
      return next
    })
  }

  const setCustomGood = (patch: Partial<JarInput['customGood']>) => {
    setInput((cur) => {
      const next: JarInput = {
        ...cur,
        customGood: { ...cur.customGood, ...patch },
      }
      persistIfCustom(next)
      return next
    })
  }

  /** Apply a Kept handoff from Where It Went (idempotent by handoff.id, respects month vs year & display). */
  const applyKeptHandoff = (handoff: KeptHandoff) => {
    if (appliedHandoffIds.has(handoff.id) || handoff.cents <= 0) return
    appliedHandoffIds.add(handoff.id)
    const yearStr = String(handoff.year)
    const isMonthAdd = handoff.per === 'month'

    const wasExample = isExample()
    batch(() => {
      setIsExample(false)
      setFromReal(false)
      setActivePreset(null)
      setInput((cur) => {
        const currencyMismatch = !wasExample && cur.currency !== handoff.currency
        const baseLayers =
          wasExample || currencyMismatch ? [] : cur.layers.filter((l) => l.cents > 0)
        const existingIdx = baseLayers.findIndex((l) => l.label.trim() === yearStr)
        let nextLayers: JarLayer[]
        if (existingIdx >= 0) {
          nextLayers = baseLayers.map((l, i) =>
            i === existingIdx
              ? { ...l, cents: isMonthAdd ? l.cents + handoff.cents : handoff.cents }
              : l
          )
        } else {
          const combined: JarLayer[] = [
            ...baseLayers,
            { id: `handoff-${yearStr}-${++layerSeq}`, label: yearStr, cents: handoff.cents },
          ]
          if (combined.every((l) => isFourDigitYear(l.label))) {
            combined.sort(
              (a, b) => Number.parseInt(a.label.trim(), 10) - Number.parseInt(b.label.trim(), 10)
            )
          }
          nextLayers = combined.slice(-MAX_JAR_LAYERS)
        }
        if (nextLayers.every((l) => isFourDigitYear(l.label))) {
          nextLayers.sort(
            (a, b) => Number.parseInt(a.label.trim(), 10) - Number.parseInt(b.label.trim(), 10)
          )
        }
        const next: JarInput = {
          ...cur,
          currency: handoff.currency,
          display: handoff.display,
          singleMode: false,
          singleCents: null,
          layers: nextLayers,
          goal: null,
          deficitNote: null,
          deficitNoteHidden: null,
          realSource: null,
        }
        persistIfCustom(next, false, false)
        return next
      })
      setActiveLayerId(input().layers[input().layers.length - 1]?.id ?? null)
    })
  }

  // Real Token Circles data integration
  const discoverEntries = async () => {
    const found = opts?.source ? await opts.source.discover() : await findAvailableEntries()
    const firstId =
      found.kind === 'cloud' || found.kind === 'local' ? (found.profiles[0]?.id ?? null) : null
    setRealState((prev) => ({
      ...prev,
      availability: found,
      profileId: prev.profileId ?? opts?.source?.profileId() ?? firstId,
    }))
  }

  const applyRealSource = (
    kind: JarSourceKind,
    sources: JarRealSources,
    currency: string,
    goalId?: number
  ) => {
    if (kind === 'goal') {
      const picked =
        (goalId !== undefined ? sources.goals.find((g) => g.goal.id === goalId) : null) ??
        sources.goals[0]
      if (!picked) return
      const goalLayerId = `goal-${picked.goal.id}`
      batch(() => {
        setIsExample(false)
        setFromReal(true)
        setActivePreset(null)
        setHeld(null)
        setActiveLayerId(goalLayerId)
        setRealState((prev) => ({ ...prev, active: true, selectedGoalId: picked.goal.id }))
        setInput((cur) => ({
          ...cur,
          currency,
          singleMode: false,
          singleCents: null,
          layers: [
            {
              id: goalLayerId,
              label: picked.goal.name.slice(0, MAX_LAYER_LABEL_CHARS),
              cents: picked.currentCents,
            },
          ],
          goal: picked.goal,
          deficitNote: null,
          deficitNoteHidden: null,
          spendingPerMonthCents: sources.spendingPerMonthCents,
          realSource: 'goal',
        }))
      })
      return
    }

    const opt = sources[kind]
    if (opt.disabledReason || opt.layers.length === 0) return
    batch(() => {
      setIsExample(false)
      setFromReal(true)
      setActivePreset(null)
      setHeld(null)
      setActiveLayerId(opt.layers[opt.layers.length - 1]?.id ?? null)
      setRealState((prev) => ({ ...prev, active: true }))
      setInput((cur) => ({
        ...cur,
        currency,
        singleMode: false,
        singleCents: null,
        layers: opt.layers,
        goal: null,
        deficitNote: opt.deficitNote,
        deficitNoteHidden: opt.deficitNoteHidden,
        spendingPerMonthCents: sources.spendingPerMonthCents,
        realSource: kind,
      }))
    })
  }

  const fillFromProfile = async (requestedProfileId?: number, preferredKind?: JarSourceKind) => {
    const st = realState()
    const avail = st.availability ?? opts?.source?.availability() ?? null
    if (!avail || (avail.kind !== 'cloud' && avail.kind !== 'local')) return
    const pid = requestedProfileId ?? st.profileId ?? avail.profiles[0]?.id
    if (pid === undefined || pid === null) return

    const seq = ++readSeq
    setRealState((prev) => ({ ...prev, loading: true, error: null }))
    try {
      const [entriesSnap, moneySnap] = opts?.source
        ? await Promise.all([opts.source.entries(pid), opts.source.money(pid)])
        : await Promise.all([
            readProfileSnapshot(avail.kind, pid),
            readMoneySnapshot(avail.kind, pid),
          ])
      if (seq !== readSeq) return
      opts?.source?.setProfileId(pid)
      const sources = buildJarSources(entriesSnap, moneySnap)

      const order: JarSourceKind[] = preferredKind
        ? [preferredKind, 'keptByYear', 'allSaved', 'cash', 'invested', 'goal']
        : ['keptByYear', 'allSaved', 'cash', 'invested', 'goal']

      let chosen: JarSourceKind | null = null
      for (const k of order) {
        if (k === 'goal') {
          if (sources.goals.length > 0) {
            chosen = 'goal'
            break
          }
        } else if (!sources[k].disabledReason) {
          chosen = k
          break
        }
      }

      batch(() => {
        setRealState((prev) => ({
          ...prev,
          loading: false,
          error:
            chosen === null
              ? 'No positive balances or finished years found in this profile.'
              : null,
          profileId: pid,
          profileCurrency: entriesSnap.currency,
          sources,
          active: chosen !== null,
        }))
        if (chosen) {
          applyRealSource(chosen, sources, entriesSnap.currency)
        }
      })
    } catch {
      if (seq !== readSeq) return
      setRealState((prev) => ({
        ...prev,
        loading: false,
        error: "Couldn't read your Token Circles data. Try again.",
      }))
    }
  }

  const selectRealSource = (kind: JarSourceKind, goalId?: number) => {
    const st = realState()
    if (!st.sources) return
    applyRealSource(kind, st.sources, st.profileCurrency ?? input().currency, goalId)
  }

  const clearRealData = () => {
    const draft = savedCustom()
    if (draft) {
      batch(() => {
        setIsExample(false)
        setFromReal(false)
        setActivePreset(null)
        setHeld(null)
        setActiveLayerId(draft.layers[draft.layers.length - 1]?.id ?? null)
        setRealState((prev) => ({ ...prev, active: false, error: null }))
        setInput({ ...draft, theme: input().theme, display: input().display, realSource: null })
      })
      return
    }
    setRealState((prev) => ({ ...prev, active: false, error: null }))
    applyPreset('six-years')
  }

  const profiles = createMemo<AvailableProfile[]>(() => {
    const av = realState().availability ?? opts?.source?.availability() ?? null
    return av && (av.kind === 'cloud' || av.kind === 'local') ? av.profiles : []
  })

  return {
    input,
    isExample,
    fromReal,
    activePreset,
    eurRegion,
    primaryLayout,
    layout,
    copy,
    held,
    holdScale,
    releaseScale,
    bursts,
    burstSeq,
    activeLayerId,
    setActiveLayerId,
    activeLayerIndex,
    setActiveLayerIndex,
    realState,
    profiles,
    setTheme,
    setDisplay,
    setCurrency,
    applyPreset,
    setSingleMode,
    setLayerLabel,
    setLayerLabelById,
    sortYearsIfApplicable,
    setLayerAmount,
    setLayerAmountById,
    pourIntoLayer,
    pourIntoLayerById,
    addLayer,
    removeLayer,
    removeLayerById,
    setGoodSlot,
    setShowSpendingRow,
    setGoodPrice,
    resetGoodPrice,
    setCustomGood,
    applyKeptHandoff,
    discoverEntries,
    fillFromProfile,
    selectRealSource,
    clearRealData,
  }
}

export type JarStore = ReturnType<typeof createJarStore>
