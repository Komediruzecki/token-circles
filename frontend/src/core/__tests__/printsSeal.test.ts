/**
 * The seal (shared/prints/seal.ts), the shares it is drawn from (shares.ts), its words
 * (describe.ts) and the shelf's months (core/prints/shelf.ts). Phase 4 prototype tests: the
 * drawing is the same text every time, a month not tracked stays blank, no amount can reach the
 * drawing or its words, and the first print is the "A year" badge's twelve months.
 */
import { describe, expect, it } from 'vitest'
import { SAMPLE_FROM, SAMPLE_SHA256, SAMPLE_SLOTS } from '../../../../shared/fixtures/sealSample'
import { sealSummary } from '../../../../shared/prints/describe'
import { drawSeal, PAPER, sealSector, THEME } from '../../../../shared/prints/seal'
import { sealShares } from '../../../../shared/prints/shares'
import { addMonths, monthReaching } from '../achievements/months'
import { shelfOf } from '../prints/shelf'
import type { SealSlot } from '../../../../shared/prints/seal'

const sha256 = async (text: string): Promise<string> => {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** The point halfway along each curve of a path written as `x y` `c` and one run of `s`. */
function halfway(d: string): [number, number][] {
  const [start, first, rest] = d.split(/[cs]/)
  const numbers = (text: string) => (text.match(/-?(?:\d+\.?\d*|\.\d+)/g) ?? []).map(Number)
  let [x, y] = numbers(start)
  const all = numbers(first)
  const values = numbers(rest)
  const out: [number, number][] = []
  let [ox, oy] = [all[0], all[1]]
  for (let i = -4; i < values.length; i += 4) {
    const [bx, by, nx, ny] = i < 0 ? all.slice(2) : values.slice(i, i + 4)
    out.push([x + (3 * ox + 3 * bx + nx) / 8, y + (3 * oy + 3 * by + ny) / 8])
    ;[ox, oy] = [nx - bx, ny - by]
    ;[x, y] = [x + nx, y + ny]
  }
  return out
}

describe('drawSeal', () => {
  it('draws the same text for the same months, every time and in each detail', async () => {
    for (const detail of ['print', 'screen', 'thumb'] as const) {
      const a = drawSeal(SAMPLE_SLOTS, { palette: PAPER, detail })
      expect(drawSeal(SAMPLE_SLOTS, { palette: PAPER, detail })).toBe(a)
      expect(await sha256(a)).toBe(SAMPLE_SHA256[detail])
    }
  })

  it("draws the page's own detail in curves, at a tenth of a print's weight", () => {
    const plate = drawSeal(SAMPLE_SLOTS, { palette: THEME, detail: 'plate', engraveFrom: 0 })
    expect(drawSeal(SAMPLE_SLOTS, { palette: THEME, detail: 'plate', engraveFrom: 0 })).toBe(plate)
    expect(plate.length).toBeLessThan(60_000)
    expect(drawSeal(SAMPLE_SLOTS, { palette: THEME }).length).toBeGreaterThan(plate.length * 8)
    expect(/NaN|undefined|\de-\d/.test(plate)).toBe(false)

    // The fine ring is 318 + 5 sin(48 a) from the centre: halfway along each curve too.
    const empty = drawSeal(Array(12).fill(null), { palette: THEME, detail: 'plate' })
    const rings = [...empty.matchAll(/ d="M([^"]+)Z"/g)].map((m) => m[1])
    const points = halfway(rings[1])
    expect(points).toHaveLength(48 * 4)
    for (const [x, y] of points) {
      const a = Math.atan2(y - 600, x - 600)
      expect(Math.abs(Math.hypot(x - 600, y - 600) - (318 + 5 * Math.sin(48 * a)))).toBeLessThan(
        0.6
      )
    }
  })

  it('leaves a month not tracked blank: no petal and no band in its slot', () => {
    const half: SealSlot[] = SAMPLE_SLOTS.map((s, i) => (i < 6 ? s : null))
    const svg = drawSeal(half, { palette: THEME, detail: 'screen', engraveFrom: 0 })
    for (let i = 0; i < 12; i++) {
      expect(svg.includes(`data-slot="${i}"`)).toBe(i < 6)
    }
    const empty = drawSeal(Array(12).fill(null), { palette: THEME, detail: 'screen' })
    expect(empty).not.toContain('seal-petal')
    expect(empty).not.toContain('seal-band')
  })

  it('refuses anything but whole-number shares, so an amount wired in throws', () => {
    const withAmount = (spent: number, kept = 0) =>
      SAMPLE_SLOTS.map((s, i) => (i === 3 ? { spent, kept } : s))
    expect(() => drawSeal(withAmount(4817.29), { palette: PAPER })).toThrow(RangeError)
    expect(() => drawSeal(withAmount(4817), { palette: PAPER })).toThrow(RangeError)
    expect(() => drawSeal(withAmount(50, -250), { palette: PAPER })).toThrow(RangeError)
    expect(() => drawSeal(SAMPLE_SLOTS.slice(0, 11), { palette: PAPER })).toThrow(RangeError)
  })

  it('carries no text, title or description: words go beside it, never inside', () => {
    const svg = drawSeal(SAMPLE_SLOTS, { palette: PAPER, detail: 'print' })
    expect(svg).not.toMatch(/<(text|title|desc|foreignObject)\b/)
  })
})

describe('no amount reaches the seal or its words', () => {
  // Five-digit amounts: no coordinate on a 1200-unit plate has five digits in a row, so any run of
  // five is an amount that got through.
  const money = [
    { spent: 98765.43, kept: 12345.67 },
    { spent: 87654.32, kept: -23456.78 },
    { spent: 76543.21, kept: 34567.89 },
    ...Array.from({ length: 9 }, (_, i) => ({
      spent: 65432.1 + i * 1111.11,
      kept: 45678.9 - i * 2222.22,
    })),
  ]
  const amounts = money.flatMap((m) => [m.spent, m.kept]).map((v) => Math.abs(v))

  it('draws from shares that do not change when every amount is scaled', () => {
    const scaled = money.map((m) => ({ spent: m.spent * 7.31, kept: m.kept * 7.31 }))
    expect(sealShares(scaled)).toEqual(sealShares(money))
  })

  it('leaves no amount in the drawing, at any detail, or in its words', () => {
    const slots = sealShares(money)
    const texts = [
      ...(['print', 'screen', 'thumb'] as const).map((detail) =>
        drawSeal(slots, { palette: PAPER, detail, engraveFrom: 0 })
      ),
      sealSummary(slots, '2025-10'),
    ]
    for (const text of texts) {
      expect(text).not.toMatch(/\d{5,}/)
      expect(text).not.toMatch(/[€$£]|\bEUR\b/)
      for (const a of amounts) {
        expect(text).not.toContain(a.toFixed(2))
        expect(text).not.toContain(String(Math.trunc(a)))
      }
    }
  })
})

describe('sealShares', () => {
  it('keeps a month that overspent below zero, however little it overspent', () => {
    const [, tiny] = sealShares([
      { spent: 1000, kept: 900 },
      { spent: 1001, kept: -1 },
    ])
    expect(tiny?.kept).toBe(-1)
  })

  it('scales spending to the heaviest month, in proportion', () => {
    const shares = sealShares([{ spent: 2000, kept: 0 }, { spent: 4000, kept: 0 }, null])
    expect(shares).toEqual([{ spent: 50, kept: 0 }, { spent: 100, kept: 0 }, null])
  })
})

describe('the words', () => {
  it('names the months by how they compare and whether they kept money', () => {
    expect(sealSummary(SAMPLE_SLOTS, SAMPLE_FROM)).toBe(
      'A seal of twelve petals in a woven band, October 2025 to September 2026. August 2026 spent the most, October 2025 the least. The band turns copper for March 2026 and August 2026, which each spent more than came in.'
    )
  })

  /** The first `n` slots filled, each with this spending share; the rest not on the seal. */
  const alike = (n: number, spent: number, kept = (i: number) => 20 + i): SealSlot[] =>
    Array.from({ length: 12 }, (_, i) => (i < n ? { spent, kept: kept(i) } : null))

  it('says the months spent about the same when they share one value, never the most and the least', () => {
    // Three months alike, or two months of 1,000 and 1,004, which both round to 100.
    expect(sealSummary(alike(3, 100), '2026-01')).toBe(
      'A seal with 3 of its 12 petals so far, January 2026 to March 2026. Every month spent about the same. Every month kept money or came out about even.'
    )
    // A flat year: one sentence, not every month listed twice.
    expect(sealSummary(alike(12, 100), '2026-01')).toBe(
      'A seal of twelve petals in a woven band, January 2026 to December 2026. Every month spent about the same. Every month kept money or came out about even.'
    )
  })

  it('names the one month that spent more than came in', () => {
    expect(
      sealSummary(
        alike(3, 100, (i) => (i === 1 ? -20 : 20)),
        '2026-01'
      )
    ).toBe(
      'A seal with 3 of its 12 petals so far, January 2026 to March 2026. Every month spent about the same. The band turns copper for February 2026, which spent more than came in.'
    )
  })

  it('says the months spent nothing when none of them spent anything', () => {
    // Income and transfers only: the heaviest month is 0, so every share is 0.
    const nothing = alike(3, 0, (i) => (i === 0 ? 0 : 50))
    expect(sealSummary(nothing, '2026-01')).toBe(
      'A seal with 3 of its 12 petals so far, January 2026 to March 2026. None of these months spent anything. Every month kept money or came out about even.'
    )
  })

  it('still names the most and the least when only some months tie', () => {
    const slots: SealSlot[] = [
      { spent: 100, kept: 10 },
      { spent: 100, kept: 10 },
      { spent: 40, kept: 10 },
      ...Array<SealSlot>(9).fill(null),
    ]
    expect(sealSummary(slots, '2026-01')).toContain(
      'January and February 2026 spent the most, March 2026 the least.'
    )
  })

  it('names every month tied for the least', () => {
    const spent = [100, 90, 90, 80, 70, 60, 60, 50, 40, 30, 20, 20]
    const slots: SealSlot[] = spent.map((s) => ({ spent: s, kept: 10 }))
    expect(sealSummary(slots, '2026-01')).toContain(
      'January 2026 spent the most, November and December 2026 the least.'
    )
  })
})

describe('shelfOf', () => {
  /** Deterministic sets of tracked months, with gaps, over twelve years. */
  function* trackedSets(): Generator<string[]> {
    let seed = 20261031
    const rnd = () => {
      seed = (seed * 48271) % 2147483647
      return seed / 2147483647
    }
    for (let k = 0; k < 400; k++) {
      const months: string[] = []
      let m = '2014-01'
      for (let i = 0; i < 144; i++) {
        if (rnd() > 0.06 + (k % 5) * 0.02) months.push(m)
        m = addMonths(m, 1)
      }
      yield months
    }
  }

  it('makes the first print the "A year" badge\'s twelve months, for any record', () => {
    for (const tracked of trackedSets()) {
      const reached = monthReaching(tracked, 12)
      const { prints } = shelfOf(tracked)
      if (reached === null) {
        expect(prints).toEqual([])
      } else {
        expect(addMonths(prints[0].from, 11)).toBe(reached)
      }
    }
  })

  it('cuts each run into twelves from its start, and fills the plate from the newest run', () => {
    const run = (from: string, n: number) => Array.from({ length: n }, (_, i) => addMonths(from, i))
    const shelf = shelfOf([...run('2020-03', 15), ...run('2021-09', 26)])
    expect(shelf.prints.map((p) => p.from)).toEqual(['2020-03', '2021-09', '2022-09'])
    expect(shelf.plate).toEqual({ from: '2023-09', months: 2 })
    expect(shelf.last).toBe('2023-10')
    expect(shelfOf([])).toEqual({ prints: [], plate: null, last: null })
  })
})

describe('sealSector', () => {
  it("spans a month's 30 degrees from the hub's rim to the border, clockwise from twelve", () => {
    expect(sealSector(0)).toBe(
      'M600 538L600 32A568 568 0 0 1 884 108.1L631 546.3A62 62 0 0 0 600 538Z'
    )
    // March, the fourth month, starts at three o'clock.
    expect(sealSector(3).startsWith('M662 600L1168 600A568 568 0 0 1 ')).toBe(true)
    // The last one closes the circle where the first began.
    expect(sealSector(11)).toContain('A568 568 0 0 1 600 32L600 538A62 62 0 0 0 ')
  })
})
