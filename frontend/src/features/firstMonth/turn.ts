/**
 * How the month turns. Its days run round the ring, and the walk stops on seven of them. One turn of
 * the ring, however far, goes one stop on or back, so nobody runs past a screen; a tap goes to the
 * stop nearest to it.
 */
import { DAYS } from './month'

/** The screens, in order, each on its day. The offer comes after the last of them, on the same day. */
export const STEPS = [
  { id: 'start', day: 1 },
  { id: 'statements', day: 4 },
  { id: 'bills', day: 6 },
  { id: 'mail', day: 9 },
  { id: 'left', day: 18 },
  { id: 'car', day: 23 },
  { id: 'kept', day: 31 },
  { id: 'offer', day: 31 },
] as const

export type StepId = (typeof STEPS)[number]['id']

export const OFFER = STEPS.length - 1
/** The last step the ring itself turns to. */
export const LAST_STOP = OFFER - 1

const clamp = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value))

const dayOf = (step: number) => STEPS[clamp(step, 0, OFFER)]!.day

/** The step whose day is nearest. */
export function nearestStop(day: number): number {
  let nearest = 0
  for (let step = 1; step <= LAST_STOP; step++)
    if (Math.abs(dayOf(step) - day) < Math.abs(dayOf(nearest) - day)) nearest = step
  return nearest
}

/** The step whose screen shows while the ring passes `day`. */
export function stopAt(day: number): number {
  let shown = 0
  for (let step = 0; step <= LAST_STOP; step++) if (day >= dayOf(step) - 0.5) shown = step
  return shown
}

/**
 * Where the ring is while a finger has turned it to `raw`, having started on the step `from`: with
 * the finger up to the next stop on either side, and then it gives a little and no more.
 */
export function held(raw: number, from: number): number {
  const least = dayOf(from - 1)
  const most = from < LAST_STOP ? dayOf(from + 1) : DAYS
  const over = Math.max(0, raw - most)
  const under = Math.max(0, least - raw)
  return (
    clamp(raw, least, most) +
    (most < DAYS ? 0.55 * (1 - Math.exp(-over / 2)) : 0) -
    (least > 1 ? 0.4 * (1 - Math.exp(-under / 2)) : 0)
  )
}

/** Less than this, in days, is a finger that moved a little, not a turn. */
const MEANT = 0.8

/** The step a turn ends on, let go at `day` after going `moved` days from the step `from`. */
export function settled(day: number, moved: number, from: number): number {
  const nearest = nearestStop(day)
  if (nearest !== from || Math.abs(moved) <= MEANT) return nearest
  return clamp(from + Math.sign(moved), 0, LAST_STOP)
}

/** The day at an angle of the ring, in radians from three o'clock; the month starts at the top. */
export function dayAt(angle: number): number {
  const turn = Math.PI * 2
  const day = (((angle + Math.PI / 2 + turn) % turn) / turn) * DAYS
  return day < 0.6 ? 1 : day
}

/** How many days a finger went round between two angles, the short way. */
export function daysBetween(from: number, to: number): number {
  const turn = Math.PI * 2
  let by = to - from
  if (by > Math.PI) by -= turn
  if (by < -Math.PI) by += turn
  return (by / turn) * DAYS
}

/** How long the ring takes to turn from one day to another, in ms. */
export const turnTime = (from: number, to: number): number =>
  Math.abs(to - from) < 0.1 ? 0 : clamp(Math.abs(to - from) * 130, 420, 900)
