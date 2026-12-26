import { largestRemainder } from '../whereItWent/allocate'
import { JAR, planJar } from './column/plan'
import { isFourDigitYear } from './model'
import type { HeldJarScale } from './column/plan'
import type { JarInput, JarLayer, JarLayerLayout, JarLayoutModel } from './model'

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
 * Full pure layout for the glass token jar, delegated to `planJar` so token counts,
 * thickness, layer bounds, goal line, and pour schedule share one source of truth.
 */
export function layoutJar(
  input: JarInput,
  columnHeight: number = JAR.h,
  held?: HeldJarScale | null
): JarLayoutModel {
  const raw = activeLayersOf(input)
  const visible = raw.filter((l) => l.cents > 0)
  const totalCents = visible.reduce((acc, l) => acc + l.cents, 0)
  const isEmpty = totalCents <= 0 || visible.length === 0
  const goalCents = input.goal && input.goal.targetCents > 0 ? input.goal.targetCents : null

  const plan = planJar(visible, {
    shares: input.display === 'shares',
    goalCents,
    held: held ?? null,
  })

  if (isEmpty) {
    return {
      layers: [],
      plan,
      totalCents: 0,
      isEmpty: true,
      isYearStack: false,
      sinceYear: null,
      toYear: null,
      bestLayer: null,
      columnHeight,
      goalTargetY: plan.goal?.y ?? null,
      goalPct: goalCents ? 0 : null,
      unit: null,
      unitCents: null,
    }
  }

  const labels = visible.map((l) => l.label)
  const isYearStack = !goalCents && labels.every(isFourDigitYear)
  const years = isYearStack ? labels.map((l) => Number.parseInt(l.trim(), 10)) : []
  const sinceYear = isYearStack ? Math.min(...years) : null
  const toYear = isYearStack ? Math.max(...years) : null

  const shares = largestRemainder(
    plan.layers.map((l) => l.amountCents),
    100
  )

  const layers: JarLayerLayout[] = plan.layers.map((pl, idx) => ({
    id: pl.id,
    label: pl.label,
    amountCents: pl.amountCents,
    cents: pl.amountCents,
    share: shares[idx] ?? 0,
    tokens: pl.n,
    bottom: pl.y,
    top: pl.y + pl.h,
    midY: pl.y + pl.h * 0.5,
    age: pl.age,
    isYear: isYearStack,
  }))

  let bestLayer: JarLayerLayout | null = null
  for (const l of layers) {
    if (!bestLayer || l.amountCents > bestLayer.amountCents) bestLayer = l
  }

  const goalPct = goalCents ? Math.round((totalCents / goalCents) * 100) : null

  return {
    layers,
    plan,
    totalCents,
    isEmpty: false,
    isYearStack,
    sinceYear,
    toYear,
    bestLayer,
    columnHeight: plan.h,
    goalTargetY: plan.goal?.y ?? null,
    goalPct,
    unit: plan.unit,
    unitCents: plan.unitCents,
  }
}
