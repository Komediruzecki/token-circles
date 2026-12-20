/**
 * A slider's scale: the values its positions stand for.
 *
 * A slider over money is a list of steps, not a line from 0 to a maximum. Most people save a few
 * hundred a month, so up to 500 each step is 10; past that the steps grow, and at the end of the
 * track sits a fixed, realistic maximum. The `<input type="range">` runs over the positions
 * (0, 1, 2 ...), one per value, so every arrow press is one step and every step takes the same
 * travel under a finger.
 *
 * The maximum is fixed. It used to follow the value (one and a half times it), and that ran away:
 * past two thirds of the travel each move of a drag raised the maximum under the finger, so the
 * next move went further, and a held thumb raced from 10,000 to 100,000 a month. A value larger
 * than the scale is typed into the field beside the slider; the thumb then rests at the end and
 * the value stays as typed.
 */

/** One stretch of a scale: from the previous band's end (or the scale's start) up to `to`. */
export interface ScaleBand {
  /** Where the band ends, included. */
  to: number
  /** The distance between two of its values. */
  step: number
  /** How far PageUp and PageDown go in it: to the next multiple of this. */
  page: number
}

export interface SliderScale {
  readonly values: readonly number[]
  readonly min: number
  readonly max: number
  /** The last position: the `max` of the range input. */
  readonly last: number
  readonly start: number
  readonly bands: readonly ScaleBand[]
}

/**
 * A scale from `start` through each band in turn. Every band's edges and page are whole numbers
 * of its step, so PageUp and PageDown land on values of the scale.
 */
export function bandedScale(start: number, bands: readonly ScaleBand[]): SliderScale {
  const values = [start]
  let from = start
  for (const band of bands) {
    const span = band.to - from
    if (span <= 0 || from % band.step !== 0 || span % band.step !== 0) {
      throw new Error(`band to ${band.to} does not divide into steps of ${band.step}`)
    }
    if (band.page % band.step !== 0) {
      throw new Error(`band to ${band.to}: page ${band.page} is not whole steps of ${band.step}`)
    }
    for (let v = from + band.step; v <= band.to; v += band.step) values.push(v)
    from = band.to
  }
  return {
    values,
    min: start,
    max: from,
    last: values.length - 1,
    start,
    bands,
  }
}

/** The value at a position, rounded to the nearest one and kept on the scale. */
export function valueAt(scale: SliderScale, position: number): number {
  const i = Number.isFinite(position) ? Math.round(position) : 0
  return scale.values[Math.min(scale.last, Math.max(0, i))]!
}

/**
 * Where the thumb rests for a value: the position of the nearest value on the scale. A value past
 * either end rests at that end. The value itself is not changed.
 */
export function positionOf(scale: SliderScale, value: number): number {
  if (!Number.isFinite(value) || value <= scale.min) return 0
  if (value >= scale.max) return scale.last
  let lo = 0
  let hi = scale.last
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (scale.values[mid]! <= value) lo = mid
    else hi = mid
  }
  return value - scale.values[lo]! < scale.values[hi]! - value ? lo : hi
}

/**
 * Where PageUp (`direction` 1) or PageDown (-1) goes from a value: the next round amount of the
 * band it is in, such as 300 from 200, or 750 from 500. A value typed past the end it would move
 * towards is left as it is; from past the other end it comes back onto the scale.
 */
export function pageStep(scale: SliderScale, value: number, direction: 1 | -1): number {
  if (direction > 0 && value >= scale.max) return value
  if (direction < 0 && value <= scale.min) return value
  const v = Math.min(scale.max, Math.max(scale.min, value))
  let from = scale.start
  for (const band of scale.bands) {
    if (direction > 0 ? v < band.to : v <= band.to) {
      const next =
        direction > 0
          ? Math.min(band.to, (Math.floor(v / band.page) + 1) * band.page)
          : Math.max(from, (Math.ceil(v / band.page) - 1) * band.page)
      return valueAt(scale, positionOf(scale, next))
    }
    from = band.to
  }
  return v
}

/**
 * Monthly amounts put away: a retirement contribution, a compound interest top-up, an emergency
 * fund top-up. 5,000 a month is 60,000 a year, more than nearly anyone saves; a larger amount goes
 * in the field.
 */
export const MONTHLY_SAVING_SCALE = bandedScale(0, [
  { to: 500, step: 10, page: 100 },
  { to: 2000, step: 25, page: 250 },
  { to: 5000, step: 50, page: 500 },
])

/** A household's monthly spending, for the emergency fund. */
export const MONTHLY_SPENDING_SCALE = bandedScale(0, [
  { to: 2000, step: 25, page: 250 },
  { to: 5000, step: 50, page: 500 },
  { to: 10000, step: 250, page: 1000 },
])

/** Money already set aside for emergencies: a year of 5,000 a month at the end. */
export const EMERGENCY_SAVINGS_SCALE = bandedScale(0, [
  { to: 2000, step: 50, page: 500 },
  { to: 10000, step: 250, page: 1000 },
  { to: 30000, step: 500, page: 2500 },
  { to: 60000, step: 1000, page: 5000 },
])

/** A first sum invested, for compound interest. */
export const INITIAL_INVESTMENT_SCALE = bandedScale(0, [
  { to: 5000, step: 100, page: 1000 },
  { to: 25000, step: 500, page: 5000 },
  { to: 100000, step: 2500, page: 10000 },
])

/** A home's price, for rent or buy. */
export const HOME_PRICE_SCALE = bandedScale(50000, [
  { to: 500000, step: 5000, page: 25000 },
  { to: 1000000, step: 10000, page: 50000 },
  { to: 2000000, step: 25000, page: 100000 },
])

/** A down payment on a home, for rent or buy. */
export const DOWN_PAYMENT_SCALE = bandedScale(0, [
  { to: 50000, step: 1000, page: 5000 },
  { to: 200000, step: 5000, page: 25000 },
  { to: 500000, step: 10000, page: 50000 },
  { to: 1000000, step: 25000, page: 100000 },
])
