import { snakeCell } from '../allocate'
import type { CardLayoutModel, TrayCell } from '../model'
import type { TokenPose, TokenSide, TrayFrame } from './types'

export const LOOP_DURATION_MS = 8000
export const GIF_STEP_MS = 50

export interface TimelineFrameSpec {
  timeMs: number
  delayMs: number
}

export interface LoopTimeline {
  readonly durationMs: number
  readonly mode: 'deal' | 'month-year'
  at(timeMs: number): TrayFrame
  gifSchedule(): TimelineFrameSpec[]
}

/** Cubic bezier ease matching `--ease-standard`: cubic-bezier(0.2, 0, 0, 1). */
export function easeStandard(t: number): number {
  const x = Math.max(0, Math.min(1, t))
  // Fast accurate Newton solve for cubic-bezier(0.2, 0, 0, 1)
  let u = x
  for (let i = 0; i < 5; i++) {
    const inv = 1 - u
    const bx = 3 * inv * inv * u * 0.2 + u * u * u
    const dbx = 3 * inv * inv * 0.2 - 6 * inv * u * 0.2 + 3 * u * u
    if (Math.abs(dbx) < 1e-6) break
    u = Math.max(0, Math.min(1, u - (bx - x) / dbx))
  }
  const inv = 1 - u
  return 3 * inv * u * u + u * u * u
}

export function sideFromCell(
  cell: TrayCell,
  layout: CardLayoutModel,
  faceIndexOf: (id: string) => number
): TokenSide {
  if (cell.kind === 'spent' || cell.kind === 'short') {
    const row = layout.rows[cell.rowIndex]
    return {
      kind: cell.kind,
      faceIndex: row ? faceIndexOf(row.face.id) : -1,
      tone: row ? row.tone : 0,
    }
  }
  return {
    kind: cell.kind,
    faceIndex: -1,
    tone: 0,
  }
}

export function sidesEqual(a: TokenSide, b: TokenSide): boolean {
  return a.kind === b.kind && a.faceIndex === b.faceIndex && a.tone === b.tone
}

/** Build the resting 110-slot pose array for a single layout model. */
export function restingPoses(
  layout: CardLayoutModel,
  faceIndexOf: (id: string) => number
): TokenPose[] {
  const poses: TokenPose[] = []
  for (let i = 0; i < 100; i++) {
    const cell = layout.cells[i]!
    const side = sideFromCell(cell, layout, faceIndexOf)
    poses.push({
      col: cell.col,
      row: cell.row,
      visible: true,
      front: side,
      back: side,
      turn: 0,
      dir: cell.row % 2 === 0 ? 1 : -1,
      pop: 1,
    })
  }
  for (let k = 0; k < 10; k++) {
    const over = layout.overflow[k]
    if (over) {
      const side = sideFromCell(over, layout, faceIndexOf)
      poses.push({
        col: over.col,
        row: over.row,
        visible: true,
        front: side,
        back: side,
        turn: 0,
        dir: 1,
        pop: 1,
      })
    } else {
      poses.push({
        col: 10,
        row: 9 - k,
        visible: false,
        front: { kind: 'blank', faceIndex: -1, tone: 0 },
        back: { kind: 'blank', faceIndex: -1, tone: 0 },
        turn: 0,
        dir: 1,
        pop: 0,
      })
    }
  }
  return poses
}

export function restingFrame(
  layout: CardLayoutModel,
  faceIndexOf: (id: string) => number
): TrayFrame {
  return {
    tokens: restingPoses(layout, faceIndexOf),
    rowAlpha: layout.rows.map(() => 1),
    claimAlpha: 1,
    textAlpha: 1,
    activeModel: layout,
    modelBlend: 0,
    secondaryModel: null,
  }
}

/**
 * Create the 8.00s seamless loop timeline.
 * - Deal loop (default): 0..1600 finished, 1600..2500 flip spent back to blank in reverse snake,
 *   2500..3000 100 blank income tokens, 3000..6200 deal groups in order with row fade-ins,
 *   6200..6600 copper + claim land, 6600..8000 finished (identical to 0).
 * - Month <-> Year loop (real entries in Combined mode when mixes differ):
 *   0..2400 month, 2400..3400 differing tokens flip to year, 3400..5800 year,
 *   5800..6800 differing tokens flip back to month, 6800..8000 month.
 */
export function createLoopTimeline(
  primary: CardLayoutModel,
  secondary: CardLayoutModel | null,
  faceIndexOf: (id: string) => number
): LoopTimeline {
  const blankSide: TokenSide = {
    kind: primary.scale === 'income' && !primary.isEmpty ? 'kept' : 'blank',
    faceIndex: -1,
    tone: 0,
  }

  const primarySides = Array.from({ length: 100 }, (_, i) =>
    sideFromCell(primary.cells[i]!, primary, faceIndexOf)
  )
  const secondarySides = secondary
    ? Array.from({ length: 100 }, (_, i) =>
        sideFromCell(secondary.cells[i]!, secondary, faceIndexOf)
      )
    : null

  const hasDiff =
    secondary !== null &&
    secondarySides !== null &&
    (primarySides.some((s, i) => !sidesEqual(s, secondarySides[i]!)) ||
      primary.overflow.length !== secondary.overflow.length)

  if (hasDiff && secondary && secondarySides) {
    const diffIndices: number[] = []
    for (let i = 0; i < 100; i++) {
      if (!sidesEqual(primarySides[i]!, secondarySides[i]!)) diffIndices.push(i)
    }
    const flipDur = 420
    const span = 1000 - flipDur
    const step = diffIndices.length > 1 ? span / (diffIndices.length - 1) : 0
    const orderMap = new Map<number, number>(diffIndices.map((idx, pos) => [idx, pos]))

    const at = (rawMs: number): TrayFrame => {
      const t = ((rawMs % LOOP_DURATION_MS) + LOOP_DURATION_MS) % LOOP_DURATION_MS
      const tokens: TokenPose[] = []

      for (let i = 0; i < 100; i++) {
        const { col, row } = snakeCell(i)
        const dir: 1 | -1 = row % 2 === 0 ? 1 : -1
        const pSide = primarySides[i]!
        const sSide = secondarySides[i]!
        const rank = orderMap.get(i)

        if (rank === undefined) {
          tokens.push({ col, row, visible: true, front: pSide, back: pSide, turn: 0, dir, pop: 1 })
          continue
        }

        const fwdStart = 2400 + rank * step
        const revStart = 5800 + (diffIndices.length - 1 - rank) * step
        let turn = 0
        if (t >= 3400 && t < 5800) {
          turn = 1
        } else if (t >= fwdStart && t < 3400) {
          turn = easeStandard((t - fwdStart) / flipDur)
        } else if (t >= revStart && t < 6800) {
          turn = 1 - easeStandard((t - revStart) / flipDur)
        } else if (t >= 5800 && t < revStart) {
          turn = 1
        }

        tokens.push({ col, row, visible: true, front: pSide, back: sSide, turn, dir, pop: 1 })
      }

      // Overflow column switches cleanly at midpoints (2900 and 6300)
      const useSecondary = t >= 2900 && t < 6300
      const activeLayout = useSecondary ? secondary : primary
      const blend =
        t < 2400 || t >= 6800
          ? 0
          : t >= 3400 && t < 5800
            ? 1
            : t < 3400
              ? easeStandard((t - 2400) / 1000)
              : 1 - easeStandard((t - 5800) / 1000)

      for (let k = 0; k < 10; k++) {
        const over = activeLayout.overflow[k]
        if (over) {
          const side = sideFromCell(over, activeLayout, faceIndexOf)
          tokens.push({
            col: over.col,
            row: over.row,
            visible: true,
            front: side,
            back: side,
            turn: 0,
            dir: 1,
            pop: 1,
          })
        } else {
          tokens.push({
            col: 10,
            row: 9 - k,
            visible: false,
            front: blankSide,
            back: blankSide,
            turn: 0,
            dir: 1,
            pop: 0,
          })
        }
      }

      // Smooth 300ms text fade on each side of the 2900ms and 6300ms Month <-> Year switch points
      let textAlpha = 1
      if (t >= 2600 && t < 2900) {
        textAlpha = 1 - easeStandard((t - 2600) / 300)
      } else if (t >= 2900 && t < 3200) {
        textAlpha = easeStandard((t - 2900) / 300)
      } else if (t >= 6000 && t < 6300) {
        textAlpha = 1 - easeStandard((t - 6000) / 300)
      } else if (t >= 6300 && t < 6600) {
        textAlpha = easeStandard((t - 6300) / 300)
      }

      return {
        tokens,
        rowAlpha: activeLayout.rows.map(() => textAlpha),
        claimAlpha: textAlpha,
        textAlpha,
        activeModel: activeLayout,
        modelBlend: blend,
        secondaryModel: secondary,
      }
    }

    const gifSchedule = (): TimelineFrameSpec[] => {
      const frames: TimelineFrameSpec[] = []
      // Rest 1: 0..2400 (single 2400 ms frame)
      frames.push({ timeMs: 0, delayMs: 2400 })
      // Motion 1: 2400..3400 (20 frames x 50ms)
      for (let t = 2400; t < 3400; t += GIF_STEP_MS) {
        frames.push({ timeMs: t, delayMs: GIF_STEP_MS })
      }
      // Rest 2: 3400..5800 (single 2400 ms frame)
      frames.push({ timeMs: 3400, delayMs: 2400 })
      // Motion 2: 5800..6800 (20 frames x 50ms)
      for (let t = 5800; t < 6800; t += GIF_STEP_MS) {
        frames.push({ timeMs: t, delayMs: GIF_STEP_MS })
      }
      // Rest 3: 6800..8000 (single 1200 ms frame)
      frames.push({ timeMs: 6800, delayMs: 1200 })
      return frames
    }

    return { durationMs: LOOP_DURATION_MS, mode: 'month-year', at, gifSchedule }
  }

  // Deal loop
  const spentIndices: number[] = []
  for (let i = 0; i < 100; i++) {
    if (primarySides[i]!.kind === 'spent') spentIndices.push(i)
  }
  const nSpent = spentIndices.length
  const resetDur = 360
  const resetSpan = 900 - resetDur
  const resetStep = nSpent > 1 ? resetSpan / (nSpent - 1) : 0

  const dealDur = 380
  const dealSpan = 3200 - dealDur
  const dealStep = nSpent > 1 ? dealSpan / (nSpent - 1) : 0

  // Record first/last deal time per row for clean list fade-in with its group.
  const rowFirstTime = primary.rows.map(() => 3000)
  for (let idx = 0; idx < nSpent; idx++) {
    const cellIdx = spentIndices[idx]!
    const rowIdx = primary.cells[cellIdx]!.rowIndex
    if (
      rowIdx >= 0 &&
      idx === spentIndices.findIndex((c) => primary.cells[c]!.rowIndex === rowIdx)
    ) {
      rowFirstTime[rowIdx] = 3000 + idx * dealStep
    }
  }

  const spentRank = new Map<number, number>(spentIndices.map((idx, pos) => [idx, pos]))

  const at = (rawMs: number): TrayFrame => {
    const t = ((rawMs % LOOP_DURATION_MS) + LOOP_DURATION_MS) % LOOP_DURATION_MS
    const tokens: TokenPose[] = []

    for (let i = 0; i < 100; i++) {
      const { col, row } = snakeCell(i)
      const dir: 1 | -1 = row % 2 === 0 ? 1 : -1
      const pSide = primarySides[i]!
      const rank = spentRank.get(i)

      if (rank === undefined) {
        // Kept or blank tokens stay calmly still throughout the deal loop.
        tokens.push({ col, row, visible: true, front: pSide, back: pSide, turn: 0, dir, pop: 1 })
        continue
      }

      // front = spent icon, back = blank income token
      const revRank = nSpent - 1 - rank
      const resetStart = 1600 + revRank * resetStep
      const dealStart = 3000 + rank * dealStep

      let turn = 0
      if (t < 1600 || t >= 6600) {
        turn = 0
      } else if (t >= 2500 && t < 3000) {
        turn = 1
      } else if (t >= 1600 && t < 2500) {
        turn = t < resetStart ? 0 : easeStandard((t - resetStart) / resetDur)
      } else if (t >= 3000 && t < 6600) {
        turn = t < dealStart ? 1 : 1 - easeStandard((t - dealStart) / dealDur)
      }

      tokens.push({ col, row, visible: true, front: pSide, back: blankSide, turn, dir, pop: 1 })
    }

    // Copper overflow column hides during blank phase and lands at 6200..6600.
    let copperPop = 1
    if (t >= 1600 && t < 2000) {
      copperPop = 1 - easeStandard((t - 1600) / 400)
    } else if (t >= 2000 && t < 6200) {
      copperPop = 0
    } else if (t >= 6200 && t < 6600) {
      copperPop = easeStandard((t - 6200) / 400)
    }

    for (let k = 0; k < 10; k++) {
      const over = primary.overflow[k]
      if (over && copperPop > 0.01) {
        const side = sideFromCell(over, primary, faceIndexOf)
        tokens.push({
          col: over.col,
          row: over.row,
          visible: true,
          front: side,
          back: side,
          turn: 0,
          dir: 1,
          pop: copperPop,
        })
      } else {
        tokens.push({
          col: 10,
          row: 9 - k,
          visible: false,
          front: blankSide,
          back: blankSide,
          turn: 0,
          dir: 1,
          pop: 0,
        })
      }
    }

    // Row alphas fade out during reset (1600..2200) and fade back in as each group deals.
    const rowAlpha = primary.rows.map((_, idx) => {
      if (t < 1600 || t >= 6600) return 1
      if (t >= 1600 && t < 2200) return 1 - easeStandard((t - 1600) / 600)
      if (t >= 2200 && t < 3000) return 0
      const start = rowFirstTime[idx] ?? 3000
      if (t < start) return 0
      return easeStandard((t - start) / 280)
    })

    // Claim alpha fades out at 1600..2100 and returns cleanly at 6200..6600.
    let claimAlpha = 1
    if (t >= 1600 && t < 2100) {
      claimAlpha = 1 - easeStandard((t - 1600) / 500)
    } else if (t >= 2100 && t < 6200) {
      claimAlpha = 0
    } else if (t >= 6200 && t < 6600) {
      claimAlpha = easeStandard((t - 6200) / 400)
    }

    return {
      tokens,
      rowAlpha,
      claimAlpha,
      textAlpha: 1,
      activeModel: primary,
      modelBlend: 0,
      secondaryModel: null,
    }
  }

  const gifSchedule = (): TimelineFrameSpec[] => {
    const frames: TimelineFrameSpec[] = []
    // Rest 1: 0..1600 (1 frame)
    frames.push({ timeMs: 0, delayMs: 1600 })
    // Reset motion: 1600..2500 (18 frames x 50ms)
    for (let t = 1600; t < 2500; t += GIF_STEP_MS) {
      frames.push({ timeMs: t, delayMs: GIF_STEP_MS })
    }
    // Rest 2 (100 blank income tokens): 2500..3000 (1 frame)
    frames.push({ timeMs: 2500, delayMs: 500 })
    // Deal + copper + claim motion: 3000..6600 (72 frames x 50ms)
    for (let t = 3000; t < 6600; t += GIF_STEP_MS) {
      frames.push({ timeMs: t, delayMs: GIF_STEP_MS })
    }
    // Rest 3: 6600..8000 (1 frame) -> total 93 frames, 8000 ms exact!
    frames.push({ timeMs: 6600, delayMs: 1400 })
    return frames
  }

  return { durationMs: LOOP_DURATION_MS, mode: 'deal', at, gifSchedule }
}
