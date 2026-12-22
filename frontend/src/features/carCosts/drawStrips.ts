/** Two months beside each other in dashes of one size, as the road has them. */
import { shares } from '../../../../shared/carCosts/model'

/** A month in whole units of the currency. */
export interface Month {
  paid: number
  lost: number
}

/** The room a dash takes at least, and at most: closer they run together, wider they read as gaps. */
const NARROW = 6
const WIDE = 14
/** Of the room, what the dash itself takes. */
const DASH = 0.62
/** Tarmac before the first dash and after the last. */
export const EDGE = 3

/** 1, 2, 5, 10, 20, 50 and so on: the first of them a strip of `most` fits `room` dashes with. */
function sizeOf(most: number, room: number): number {
  let step = 1
  for (;;) {
    for (const size of [step, step * 2, step * 5]) if (most / size <= room) return size
    step *= 10
  }
}

export interface Strips {
  /** What one dash stands for, in whole units of the currency. */
  perDash: number
  pitch: number
  dash: number
  /** Each month in dashes, its paid ones first. */
  rows: Month[]
}

export function drawStrips(months: readonly Month[], width: number): Strips {
  const most = Math.max(0, ...months.map((month) => month.paid + month.lost))
  const room = Math.max(8, Math.floor((width - 2 * EDGE) / NARROW))
  const perDash = sizeOf(most, room)
  const rows = months.map(({ paid, lost }) => {
    const [whole, open] = shares(
      [paid / perDash, lost / perDash],
      Math.round((paid + lost) / perDash)
    )
    return { paid: whole, lost: open }
  })
  const longest = Math.max(1, ...rows.map((row) => row.paid + row.lost))
  const pitch = Math.min(WIDE, (width - 2 * EDGE) / longest)
  return { perDash, pitch, dash: pitch * DASH, rows }
}
