/**
 * The road: a kilometre drawn as dashes that can be counted.
 *
 * Each dash is one step of what the kilometre costs, a cent for most cars, so the number of dashes
 * is the figure above the road. A dear kilometre takes two, five or more steps to a dash, or nobody
 * would count them; a part that is not a whole number of dashes then ends on a shorter one, and the
 * dashes still make the figure. The parts lie one after another, in the order they are given.
 *
 * Everything here is numbers: Road.tsx draws them.
 */
import { textWidth } from '../../components/charts/labelLayout'

export interface RoadPart {
  key: string
  /** Its share of the kilometre, in steps: whole numbers that make the total. */
  steps: number
  /** What it is called, the longest first. The first that fits is written over the road. */
  names: readonly string[]
  /** Its share in words, written after the name. */
  amount: string
}

export interface Dash {
  key: string
  x: number
  y: number
  /** Degrees. */
  turn: number
  length: number
}

export interface RoadDrawing {
  width: number
  height: number
  /** The tarmac's path. */
  path: string
  /** Steps in a whole dash. */
  perDash: number
  dashes: Dash[]
  /** Where one part ends and the next begins. */
  cuts: { x: number; y: number; turn: number }[]
  labels: { key: string; name: string; amount: string; x: number; y: number }[]
}

/** More dashes than this and counting them is work. */
const MOST_DASHES = 60
/** The road's half width, and the room a name needs above it. */
const HALF = 13
const NAME_ROOM = 27
/** Two dashes start at least this far apart where another run of road can make the room. */
const CLOSE = 17
/** And at most this far on a road of one run, which ends where its dashes do. */
const WIDEST = 28
const SHARE = 0.62
const LABEL_PX = 13
/** A name needs dashes of its own under at least this much of it. */
const WIDEST_NAME = 0.5

/** 1, 2, 5, 10, 20, 50...: the smallest that needs no more than MOST_DASHES. */
export function stepsPerDash(total: number): number {
  let scale = 1
  for (;;) {
    for (const times of [1, 2, 5]) {
      if (total / (times * scale) <= MOST_DASHES) return times * scale
    }
    scale *= 10
  }
}

interface Piece {
  length: number
  at: (along: number) => { x: number; y: number; turn: number }
  path: string
}

/** Straight runs joined by half circles, read left to right, then right to left. */
function pieces(width: number, runs: number, gap: number, top: number): Piece[] {
  const radius = gap / 2
  const inner = HALF + 2
  const out: Piece[] = []
  for (let run = 0; run < runs; run++) {
    const right = run % 2 === 0
    const y = top + run * gap
    const leftEnd = inner + radius
    const rightEnd = width - inner - radius
    const from = run === 0 ? 0 : right ? leftEnd : rightEnd
    const to = run === runs - 1 ? (right ? width : 0) : right ? rightEnd : leftEnd
    out.push({
      length: Math.abs(to - from),
      at: (along) => ({ x: from + (to - from) * along, y, turn: right ? 0 : 180 }),
      path: `${run === 0 ? 'M' : 'L'}${from} ${y}L${to} ${y}`,
    })
    if (run === runs - 1) break
    const side = right ? 1 : -1
    out.push({
      length: Math.PI * radius,
      at: (along) => {
        const angle = Math.PI * (along - 0.5)
        return {
          x: to + side * radius * Math.cos(angle),
          y: y + radius + radius * Math.sin(angle),
          turn: right ? 180 * along : 180 - 180 * along,
        }
      },
      path: `A${radius} ${radius} 0 0 ${right ? 1 : 0} ${to} ${y + gap}`,
    })
  }
  return out
}

export interface RoadSize {
  width: number
  /** The most runs it may take. */
  runs: number
  /** From one run to the next. */
  gap: number
}

export function drawRoad(parts: readonly RoadPart[], size: RoadSize): RoadDrawing {
  const shown = parts.filter((part) => part.steps > 0)
  const total = shown.reduce((sum, part) => sum + part.steps, 0)
  const perDash = stepsPerDash(total)
  const cells = total / perDash
  const top = HALF + NAME_ROOM
  const margin = 8

  const lengthOf = (list: readonly Piece[]) => list.reduce((sum, piece) => sum + piece.length, 0)
  let runs = 1
  let width = size.width
  let list = pieces(width, 1, size.gap, top)
  while (runs < size.runs && (lengthOf(list) - 2 * margin) / cells < CLOSE) {
    runs += 1
    list = pieces(width, runs, size.gap, top)
  }
  // Few dashes make a short road, not one that goes on with nothing on it.
  if (runs === 1 && cells * WIDEST + 2 * margin < width) {
    width = Math.max(2 * HALF, cells * WIDEST + 2 * margin)
    list = pieces(width, 1, size.gap, top)
  }
  const pitch = cells > 0 ? (lengthOf(list) - 2 * margin) / cells : 0

  const at = (distance: number) => {
    let left = distance
    for (const piece of list) {
      if (left <= piece.length) return piece.at(piece.length === 0 ? 0 : left / piece.length)
      left -= piece.length
    }
    return list[list.length - 1].at(1)
  }

  const dashes: Dash[] = []
  const cuts: RoadDrawing['cuts'] = []
  /** The longest straight stretch of each part, where its name can stand. */
  const stretches: { part: RoadPart; y: number; from: number; to: number }[] = []
  let done = 0
  shown.forEach((part, index) => {
    let best: { y: number; from: number; to: number } | null = null
    let current: { y: number; from: number; to: number } | null = null
    for (let left = part.steps; left > 0; left -= perDash) {
      const share = Math.min(1, left / perDash)
      const place = at(margin + pitch * (done + share / 2))
      const length = Math.max(1.5, pitch * share * SHARE)
      dashes.push({ key: part.key, ...place, length })
      done += share
      if (place.turn % 180 !== 0) {
        current = null
        continue
      }
      const [from, to] = [place.x - length / 2, place.x + length / 2]
      current =
        current && current.y === place.y
          ? { y: place.y, from: Math.min(current.from, from), to: Math.max(current.to, to) }
          : { y: place.y, from, to }
      if (!best || current.to - current.from > best.to - best.from) best = current
    }
    if (best) stretches.push({ part, ...best })
    if (index < shown.length - 1) cuts.push(at(margin + pitch * done))
  })

  return {
    width: size.width,
    height: top + (runs - 1) * size.gap + HALF,
    path: list.map((piece) => piece.path).join(''),
    perDash,
    dashes,
    cuts,
    labels: placeNames(stretches, size),
  }
}

/**
 * Names over their dashes, the dearest part first. A name stands on its part's longest straight
 * stretch, and may move along it to clear a neighbour. One much wider than that stretch would stand
 * over other parts' dashes, so it is left out: the list below has every part.
 */
function placeNames(
  stretches: { part: RoadPart; y: number; from: number; to: number }[],
  size: RoadSize
): RoadDrawing['labels'] {
  const placed: (RoadDrawing['labels'][number] & { end: number })[] = []
  // Under a bend the line above curves through the name's place.
  const bend = HALF + 2 + size.gap / 2 - 10
  const free = (y: number, x: number, end: number) =>
    !placed.some((other) => other.y === y && x < other.end + 10 && other.x < end + 10)

  for (const { part, y, from, to } of [...stretches].sort((a, b) => b.part.steps - a.part.steps)) {
    const run = Math.round((y - HALF - NAME_ROOM) / size.gap)
    const least = run > 0 && run % 2 === 0 ? bend : 0
    const most = size.width - (run % 2 === 1 ? bend : 0)
    for (const name of part.names) {
      const wide = textWidth(`${name} ${part.amount}`, LABEL_PX)
      if (to - from < wide * WIDEST_NAME) continue
      const last = Math.min(to, most) - wide
      const spots = [from, last, (from + last) / 2]
      const x = spots
        .map((spot) => Math.max(least, Math.min(spot, most - wide)))
        .find((spot) => free(y, spot, spot + wide))
      if (x === undefined) continue
      placed.push({ key: part.key, name, amount: part.amount, x, y, end: x + wide })
      break
    }
  }
  return placed.map(({ key, name, amount, x, y }) => ({ key, name, amount, x, y: y - HALF - 8 }))
}
