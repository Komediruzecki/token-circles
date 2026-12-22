import { largestRemainder } from '../whereItWent/allocate'
import { BUCKET_ALLOYS, layerOxidations } from './ageing'
import {
  DISC_HEIGHT_UNITS,
  HEADSPACE_UNITS,
  isFourDigitYear,
  MIN_LAYER_HEIGHT_UNITS,
  SOLID_BASE_UNITS,
} from './model'
import type { Tone } from '../whereItWent/model'
import type { JarInput, JarLayer, JarLayerLayout, JarLayoutModel, LayerMix } from './model'

/**
 * Compute proportional layer content heights inside a column of total height `H`.
 * Layers share `H - 34 - 20 - 22n` in proportion to `cents`; any positive layer below 30 units
 * clamps to 30 and the remaining layers re-share the leftover height iteratively.
 */
export function layerHeights(
  centsList: readonly number[],
  columnHeight: number,
  heldScaleCents?: number | null
): number[] {
  const n = centsList.length
  if (n === 0) return []
  const maxRoom = Math.max(
    n * MIN_LAYER_HEIGHT_UNITS,
    columnHeight - SOLID_BASE_UNITS - HEADSPACE_UNITS - DISC_HEIGHT_UNITS * n
  )
  const total = centsList.reduce((acc, c) => acc + Math.max(0, c), 0)
  if (total <= 0) {
    return centsList.map(() => MIN_LAYER_HEIGHT_UNITS)
  }

  let targetRoom = maxRoom
  if (heldScaleCents && heldScaleCents > 0) {
    const ratio = total / heldScaleCents
    targetRoom = Math.max(n * MIN_LAYER_HEIGHT_UNITS, Math.min(maxRoom * 1.04, maxRoom * ratio))
  }

  const heights = new Array<number>(n).fill(0)
  const fixed = new Array<boolean>(n).fill(false)
  let remainingRoom = targetRoom
  let remainingTotal = total

  for (let pass = 0; pass < n; pass++) {
    let clampedAny = false
    for (let i = 0; i < n; i++) {
      if (fixed[i]) continue
      const share = remainingTotal > 0 ? Math.max(0, centsList[i]!) / remainingTotal : 1 / n
      const h = share * remainingRoom
      if (h < MIN_LAYER_HEIGHT_UNITS) {
        heights[i] = MIN_LAYER_HEIGHT_UNITS
        fixed[i] = true
        remainingRoom -= MIN_LAYER_HEIGHT_UNITS
        remainingTotal -= Math.max(0, centsList[i]!)
        clampedAny = true
      }
    }
    if (!clampedAny) break
  }

  const freeCount = fixed.filter((f) => !f).length
  for (let i = 0; i < n; i++) {
    if (fixed[i]) continue
    const share =
      remainingTotal > 0 ? Math.max(0, centsList[i]!) / remainingTotal : 1 / Math.max(1, freeCount)
    heights[i] = Math.max(MIN_LAYER_HEIGHT_UNITS, share * Math.max(0, remainingRoom))
  }

  return heights
}

/**
 * Choose fill mix for each layer:
 * - `notes`: the largest layer if it holds >= 28% and there are at least 2 layers
 * - `some`: other layers from 14%, and any single layer
 * - `coins`: the rest
 */
export function layerMixes(centsList: readonly number[]): LayerMix[] {
  const n = centsList.length
  if (n === 0) return []
  if (n === 1) return ['some']
  const total = centsList.reduce((acc, c) => acc + Math.max(0, c), 0)
  if (total <= 0) return centsList.map(() => 'coins')

  let maxIdx = 0
  for (let i = 1; i < n; i++) {
    if (centsList[i]! > centsList[maxIdx]!) maxIdx = i
  }
  const hasNotes = centsList[maxIdx]! / total >= 0.28

  return centsList.map((c, idx) => {
    const share = Math.max(0, c) / total
    if (hasNotes && idx === maxIdx) return 'notes'
    if (share >= 0.14) return 'some'
    return 'coins'
  })
}

/** Active layers shown in the column (collapsing to one layer when `singleMode` is on). */
export function activeLayersOf(input: JarInput): JarLayer[] {
  if (input.singleMode) {
    const sum = input.layers.reduce((acc, l) => acc + Math.max(0, l.cents), 0)
    const cents = input.singleCents !== null ? Math.max(0, input.singleCents) : sum
    return [
      {
        id: 'single',
        label: input.singleLabel.trim() || 'Saved',
        cents,
      },
    ]
  }
  return input.layers
}

/**
 * Full pure layout for the Core Sample column at height `columnHeight` (default 556 landscape).
 */
export function layoutJar(
  input: JarInput,
  columnHeight = 556,
  heldScaleCents?: number | null
): JarLayoutModel {
  const raw = activeLayersOf(input)
  const visible = raw.filter((l) => l.cents > 0)
  const totalCents = visible.reduce((acc, l) => acc + l.cents, 0)
  const isEmpty = totalCents <= 0 || visible.length === 0

  if (isEmpty) {
    return {
      layers: [],
      totalCents: 0,
      isEmpty: true,
      isYearStack: false,
      sinceYear: null,
      toYear: null,
      bestLayer: null,
      columnHeight,
      goalTargetY: null,
      goalPct: null,
      fillRatio: 0,
    }
  }

  const centsList = visible.map((l) => l.cents)
  const labels = visible.map((l) => l.label)
  const isYearStack = labels.every(isFourDigitYear)
  const years = isYearStack ? labels.map((l) => Number.parseInt(l.trim(), 10)) : []
  const sinceYear = isYearStack ? Math.min(...years) : null
  const toYear = isYearStack ? Math.max(...years) : null

  const shares = largestRemainder(centsList, 100)
  const heights = layerHeights(centsList, columnHeight, heldScaleCents)
  const mixes = layerMixes(centsList)
  const oxidations = layerOxidations(labels)

  let cursor = SOLID_BASE_UNITS
  const layers: JarLayerLayout[] = visible.map((layer, idx) => {
    const discBottom = cursor
    const discTop = discBottom + DISC_HEIGHT_UNITS
    const contentBottom = discTop
    const h = heights[idx]!
    const contentTop = contentBottom + h
    const midY = contentBottom + h * 0.5
    cursor = contentTop
    const alloyTone: Tone = BUCKET_ALLOYS[idx % BUCKET_ALLOYS.length]!
    return {
      id: layer.id,
      label: layer.label,
      cents: layer.cents,
      share: shares[idx] ?? 0,
      height: h,
      discBottom,
      discTop,
      contentBottom,
      contentTop,
      midY,
      mix: mixes[idx]!,
      oxidation: oxidations[idx] ?? 0,
      alloyTone,
      isYear: isYearStack,
    }
  })

  let bestLayer: JarLayerLayout | null = null
  for (const l of layers) {
    if (!bestLayer || l.cents > bestLayer.cents) bestLayer = l
  }

  const maxTop = columnHeight - HEADSPACE_UNITS
  const fillRatio =
    heldScaleCents && heldScaleCents > 0
      ? totalCents / heldScaleCents
      : Math.min(1, (cursor - SOLID_BASE_UNITS) / Math.max(1, maxTop - SOLID_BASE_UNITS))

  let goalTargetY: number | null = null
  let goalPct: number | null = null
  if (input.goal && input.goal.targetCents > 0) {
    const rawPct = (totalCents / input.goal.targetCents) * 100
    goalPct = Math.round(rawPct)
    const usable = maxTop - (SOLID_BASE_UNITS + DISC_HEIGHT_UNITS)
    if (totalCents <= input.goal.targetCents) {
      // Target ring near top of usable glass, content rises toward it
      const frac = Math.max(0.08, totalCents / input.goal.targetCents)
      // Re-scale single goal layer so ring sits at maxTop and fill sits at frac
      if (layers.length === 1) {
        const l0 = layers[0]!
        const targetH = Math.max(MIN_LAYER_HEIGHT_UNITS, usable * frac)
        l0.height = targetH
        l0.contentTop = l0.contentBottom + targetH
        l0.midY = l0.contentBottom + targetH * 0.5
        goalTargetY = l0.contentBottom + usable
      } else {
        goalTargetY = maxTop
      }
    } else {
      // Past target: fill reaches top, brass target ring sits proportionally lower inside column
      const ringFrac = Math.max(0.15, Math.min(0.92, input.goal.targetCents / totalCents))
      const base = layers[0]!.contentBottom
      goalTargetY = base + (cursor - base) * ringFrac
    }
  }

  return {
    layers,
    totalCents,
    isEmpty: false,
    isYearStack,
    sinceYear,
    toYear,
    bestLayer,
    columnHeight,
    goalTargetY,
    goalPct,
    fillRatio,
  }
}
