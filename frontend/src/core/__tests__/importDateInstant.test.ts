/**
 * An import cell that is an instant with an offset (2026-12-19T23:30:00Z) is dated the day it
 * falls on in the importing person's zone, the same in both runtimes (shared/importDate.ts). The
 * app reads it in the device's zone, which is the person's: its local parts. The Worker's clock
 * is UTC, so it passes the person's zone. Kiritimati is UTC+14, Zagreb UTC+1 in December.
 */
import { afterAll, describe, expect, it } from 'vitest'
import { readImportDate } from '../../../../shared/importDate'

const hostZone = process.env.TZ
afterAll(() => {
  if (hostZone === undefined) delete process.env.TZ
  else process.env.TZ = hostZone
})

const ZAGREB = 'Europe/Zagreb'
const KIRITIMATI = 'Pacific/Kiritimati'

/** Each cell, and the day it is in each zone. */
const CELLS: Array<[string, Record<string, string>]> = [
  // 23:30 UTC: 00:30 on the 20th in Zagreb, 13:30 on the 20th on Kiritimati.
  ['2026-12-19T23:30:00Z', { [ZAGREB]: '2026-12-20', [KIRITIMATI]: '2026-12-20' }],
  // 11:30 UTC: 12:30 on the 19th in Zagreb, 01:30 on the 20th on Kiritimati.
  ['2026-12-19T11:30:00.250Z', { [ZAGREB]: '2026-12-19', [KIRITIMATI]: '2026-12-20' }],
  // 23:30 at UTC-5 is 04:30 UTC on the 20th.
  ['2026-12-19T23:30:00-05:00', { [ZAGREB]: '2026-12-20', [KIRITIMATI]: '2026-12-20' }],
  // 23:30 at UTC+1 is 22:30 UTC on the 19th: still the 19th in Zagreb.
  ['2026-12-19 23:30:00+0100', { [ZAGREB]: '2026-12-19', [KIRITIMATI]: '2026-12-20' }],
]

/** The day the app reads, with the device in `zone`. */
function inTheApp(cell: string, zone: string): string {
  process.env.TZ = zone
  return readImportDate(cell)
}

/** The day the Worker reads, on its UTC clock, for a person in `zone`. */
function onTheWorker(cell: string, zone: string): string {
  process.env.TZ = 'UTC'
  return readImportDate(cell, zone)
}

describe('an instant in an import cell', () => {
  for (const zone of [ZAGREB, KIRITIMATI]) {
    it(`is the same day in both runtimes for a person in ${zone}`, () => {
      for (const [cell, days] of CELLS) {
        expect(inTheApp(cell, zone), `${cell} in the app`).toBe(days[zone])
        expect(onTheWorker(cell, zone), `${cell} on the Worker`).toBe(days[zone])
      }
    })
  }

  it('reads a date and time with no offset as written, in any zone', () => {
    for (const zone of [ZAGREB, KIRITIMATI]) {
      expect(inTheApp('2026-12-19T23:30:00', zone)).toBe('2026-12-19')
      expect(onTheWorker('2026-12-19T23:30:00', zone)).toBe('2026-12-19')
    }
  })

  it('keeps a date with no time, and refuses a year out of range, whatever the zone', () => {
    expect(onTheWorker('2026-12-19', KIRITIMATI)).toBe('2026-12-19')
    expect(onTheWorker('1850-01-01T12:00:00Z', ZAGREB)).toBe('')
  })
})
