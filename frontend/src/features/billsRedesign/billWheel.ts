/**
 * Where everything on the wheel of bills stands (RecurringOrbit.tsx), in px from the wheel's centre,
 * with 0 degrees to the right and 90 down.
 *
 * The groups share one orbit. The one that comes to rest where the wheel opens, at the bottom on a phone
 * and at the right on a wide card, brings its bills out onto a wider orbit. Up to four stand there on a
 * phone, each with its name under it, and up to six beside their names on a wide card; past that the last
 * place counts the rest. Drawn at the card's own width, not scaled to it, so a word is as large as any
 * other on the page and a circle is a finger's size.
 */

/** From this width the wheel opens to the right, its bills' names beside them. */
export const WIDE_FROM = 500

/** From this size of the text (1 is as designed, 2 is twice as large) the wheel holds less. */
const LARGE_FROM = 1.15

/** The most bills that stand on their orbit, a "+3" for the others included: as many as can be named. */
export function mostBills(width: number, text = 1): number {
  const large = text >= LARGE_FROM
  if (width >= WIDE_FROM) return large ? 4 : 6
  if (large) return width >= 330 ? 3 : 2
  return width >= 300 ? 4 : 3
}

/** A line of a name or an amount, px. */
const LINE = 16
const GAP = 5
const DEG = 180 / Math.PI

export interface WheelShape {
  wide: boolean
  /** Where the open group rests. */
  rest: number
  /** The groups' orbit and the bills'. */
  inner: number
  outer: number
  /** The smallest and the largest group. */
  groupR: readonly [number, number]
  /** The widest a group's name gets. */
  groupWord: number
  /** The room for the bills' names, on a wide card: they stand beside them. */
  beside: number
  /** A line of a name or an amount. With large text the groups on the ring are not named: the open one
      is in the middle, and the list under the wheel names them all. */
  line: number
  large: boolean
  /** How far the wheel itself reaches: what a finger turns it by. */
  face: number
  width: number
  height: number
  /** The wheel's centre in that box. */
  cx: number
  cy: number
}

export interface BillPlace {
  x: number
  y: number
  r: number
  /** The widest its name gets, and the most lines it takes. */
  word: number
  lines: 1 | 2
}

const NARROW = { inner: 84, outer: 156, groupR: [20, 26], bill: 22, few: 24 } as const
const WIDE = { inner: 96, outer: 184, groupR: [22, 30], bill: 22, tilt: 54, left: 152 } as const
/** What a bill's name needs beside it, most of the time: the wheel is centred with it. */
const USUAL_WORD = 130

/**
 * Where the bills hang on a phone, in degrees from straight down: far enough apart that a name of two
 * words stands under each, and no further out than leaves the outer names on the screen.
 */
function narrowFan(count: number, half: number): number[] {
  const { outer } = NARROW
  const most = Math.asin(Math.min(1, (half - 39) / outer)) * DEG
  if (count < 2) return [0]
  if (count === 2) return [-24, 24]
  if (count === 3) return [-Math.min(46, most), 0, Math.min(46, most)]
  const out = Math.min(52, most)
  // Four side by side on a narrow phone; on a wider one the outer two hang high enough to clear the
  // names of the inner two, which can stand further apart.
  const mid = out > 51 ? 20.5 : out / 3
  return [-out, -mid, mid, out]
}

/** The widest a name gets on a phone, and whether it may take two lines. */
function narrowWord(
  fan: number[],
  index: number,
  half: number,
  line: number
): { word: number; lines: 1 | 2 } {
  const { outer, few } = NARROW
  const at = fan.map((a) => ({ x: outer * Math.sin(a / DEG), y: outer * Math.cos(a / DEG) }))
  const { x, y } = at[index]
  const words = few + GAP
  const others = at.filter((_, i) => i !== index)
  // Up to a neighbour at its height, whose name is as wide; and clear of a circle hanging lower.
  const room = others.map((o) => {
    if (Math.abs(o.y - y) < 2 * line + 2) return Math.abs(o.x - x) - 4
    return o.y > y && o.y - few < y + words + 2 * line ? 2 * (Math.abs(o.x - x) - few - 2) : 180
  })
  const lines = others.some((o) => o.y > y) && others.every((o) => o.y <= y || o.y - y >= 3 * line)
  return {
    word: Math.floor(Math.min(180, 2 * (half - Math.abs(x)), ...room)),
    lines: lines ? 2 : 1,
  }
}

/** How far the wheel on a phone reaches up: the highest circle with its name, or one passing on a turn. */
function narrowTop(groups: number): number {
  const { inner, groupR } = NARROW
  const at = Array.from({ length: groups }, (_, i) => -Math.sin((90 + (i * 360) / groups) / DEG))
  return Math.ceil(
    Math.max(inner + groupR[1], Math.max(...at) * inner + groupR[1] + LINE + GAP) + GAP
  )
}

export function wheelShape(width: number, groups: number, text = 1): WheelShape {
  const line = LINE * text
  const large = text >= LARGE_FROM
  if (width >= WIDE_FROM) {
    const { inner, outer, groupR, bill, left } = WIDE
    const beside = left + outer + bill + 2 * GAP
    const room = width - beside - GAP
    const left0 = Math.max(0, Math.round((room - Math.min(room, USUAL_WORD * text)) / 2))
    const half = outer * Math.sin(WIDE.tilt / DEG) + bill + GAP
    return {
      wide: true,
      rest: 0,
      inner,
      outer,
      groupR,
      groupWord: 110,
      beside: Math.min(190 * text, room - left0),
      line,
      large,
      face: inner + groupR[1] + 6,
      width,
      height: Math.ceil(2 * half),
      cx: left0 + left,
      cy: Math.ceil(half),
    }
  }
  const { inner, outer, groupR, few } = NARROW
  const cy = groups > 1 ? narrowTop(groups) : 44
  return {
    wide: false,
    rest: 90,
    inner,
    outer,
    groupR,
    groupWord: 92,
    beside: 0,
    line,
    large,
    face: inner + groupR[1] + 6,
    width,
    height: Math.ceil(cy + outer + few + GAP + 2 * line + 2),
    cx: Math.round(width / 2),
    cy,
  }
}

/** A group's radius: its area goes with what it costs a month. */
export function groupRadius(shape: WheelShape, monthly: number, largest: number): number {
  const [least, most] = shape.groupR
  const part = Math.sqrt(Math.min(1, Math.max(0, monthly) / Math.max(1, largest)))
  return Math.round((least + part * (most - least)) * 2) / 2
}

/** The groups' angle at a turn of the wheel. */
export const groupAngle = (index: number, groups: number, turn: number) =>
  (index * 360) / groups + turn

/** The turn that brings a group to rest, the short way round from where the wheel is. */
export function turnTo(turn: number, index: number, groups: number, rest: number): number {
  const off = rest - groupAngle(index, groups, turn)
  return turn + ((((off + 180) % 360) + 360) % 360) - 180
}

/** The group nearest to where the wheel opens. */
export function nearestGroup(turn: number, groups: number, rest: number): number {
  const at = Math.round(((rest - turn) * groups) / 360)
  return ((at % groups) + groups) % groups
}

/**
 * How far the wheel turns, in degrees, as a finger goes from (x, y) by (dx, dy). On the ring it goes with
 * the finger; held near the middle, where a ring has no direction, right and down turn it forwards. So a
 * swipe any way turns it.
 */
export function turnBy(x: number, y: number, dx: number, dy: number, inner: number): number {
  const far = x * x + y * y
  return (far < 40 * 40 ? (dx + dy) / inner : (x * dy - y * dx) / far) * DEG
}

/** A name goes above a group in the upper half and under it in the lower, out of the middle's way. */
export const namedAbove = (angle: number) => Math.sin(angle / DEG) < -0.25

/** Where the open group's bills stand: from left to right on a phone, from top to bottom on a wide card. */
export function billPlaces(shape: WheelShape, count: number): BillPlace[] {
  const { wide, outer, rest, beside, line } = shape
  const half = shape.width / 2
  const step = Math.min(26, (2 * WIDE.tilt) / Math.max(1, count - 1))
  const fan = wide
    ? Array.from({ length: count }, (_, i) => (i - (count - 1) / 2) * step)
    : narrowFan(count, half).slice(0, count)
  const r = wide ? WIDE.bill : count > 2 ? NARROW.bill : NARROW.few
  return fan.map((off, i) => {
    const angle = (wide ? rest + off : rest - off) / DEG
    return {
      x: Math.round(outer * Math.cos(angle) * 10) / 10,
      y: Math.round(outer * Math.sin(angle) * 10) / 10,
      r,
      ...(wide ? { word: beside, lines: 1 as const } : narrowWord(fan, i, half, line)),
    }
  })
}

/** Where a name is drawn, px from the wheel's centre. */
export interface NameBox {
  left: number
  right: number
  top: number
  bottom: number
}

/** How far an orbit keeps from a name, and the length under which a piece of it between a circle and a
    name is only a stub. */
const CLEAR = 4
const STUB = 18

/**
 * What is drawn of an orbit between two angles, as arcs: it leaves room for every name that stands on
 * it, and ends at the circle where no more than a stub would be left in between. A name painted over it
 * would need a ground of its own, and that shows on a card with light on it.
 */
export function orbitArcs(
  radius: number,
  [from, to]: readonly [number, number],
  circles: readonly { x: number; y: number; r: number }[],
  names: readonly NameBox[]
): [number, number][] {
  const steps = Math.max(1, Math.round((to - from) * 2))
  const angle = (i: number) => from + ((to - from) * i) / steps
  const under = (i: number): 'circle' | 'name' | null => {
    const x = radius * Math.cos(angle(i) / DEG)
    const y = radius * Math.sin(angle(i) / DEG)
    if (circles.some((c) => Math.hypot(c.x - x, c.y - y) < c.r - 1)) return 'circle'
    const on = (n: NameBox) =>
      x > n.left - CLEAR && x < n.right + CLEAR && y > n.top - CLEAR && y < n.bottom + CLEAR
    return names.some(on) ? 'name' : null
  }
  const arcs: [number, number][] = []
  let start = -1
  for (let i = 0; i <= steps + 1; i++) {
    const free = i <= steps && under(i) === null
    if (free && start < 0) start = i
    if (free || start < 0) continue
    const besideName =
      (start > 0 && under(start - 1) === 'name') || (i <= steps && under(i) === 'name')
    const length = ((angle(i - 1) - angle(start)) / DEG) * radius
    if (length > (besideName ? STUB : 0)) arcs.push([angle(start), angle(i - 1)])
    start = -1
  }
  return arcs
}

/** An arc round (cx, cy) as an SVG path. */
export function arcPath(cx: number, cy: number, radius: number, [from, to]: [number, number]) {
  const at = (deg: number) =>
    `${(cx + radius * Math.cos(deg / DEG)).toFixed(1)} ${(cy + radius * Math.sin(deg / DEG)).toFixed(1)}`
  return `M ${at(from)} A ${radius} ${radius} 0 ${to - from > 180 ? 1 : 0} 1 ${at(to)}`
}

/** The colours to choose from stand round the middle, the first at the top. */
export function swatchPlace(index: number, count: number): { x: number; y: number } {
  const angle = (-90 + (index * 360) / count) / DEG
  return { x: Math.round(44 * Math.cos(angle)), y: Math.round(44 * Math.sin(angle)) }
}
