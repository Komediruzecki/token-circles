/**
 * The orb's fitting math (orbFit.ts): every corner of every line inside the ring, with room.
 */
import { describe, expect, it } from 'vitest'
import { fitOrb, stackRadius } from '../orbFit'
import type { Line, OrbFitInput } from '../orbFit'

describe('stackRadius', () => {
  it('is half the diagonal of a single line', () => {
    expect(stackRadius([{ width: 60, height: 80 }], 0)).toBeCloseTo(50)
  })

  it('measures each line from the centre of the whole stack, gaps included', () => {
    // Stack 20 + 4 + 16 = 40 high, centred: the top line spans -20..0, the bottom 4..20.
    const lines = [
      { width: 80, height: 20 },
      { width: 30, height: 16 },
    ]
    expect(stackRadius(lines, 4)).toBeCloseTo(Math.hypot(40, 20))
  })

  it('lets a narrow line far from the centre need more room than a wide one near it', () => {
    const lines = [
      { width: 20, height: 40 },
      { width: 70, height: 10 },
      { width: 20, height: 40 },
    ]
    // The wide line sits at -5..5: hypot(35, 5) = 35.4. The narrow ones reach 45 from the centre.
    expect(stackRadius(lines, 0)).toBeCloseTo(Math.hypot(10, 45))
  })

  it('is zero for nothing', () => {
    expect(stackRadius([], 2)).toBe(0)
  })
})

/** The step's question over the amount, the count under it: 12 px mono, as the app draws them. */
const ASK: Line = { width: 75, height: 15 }
const COUNT: Line = { width: 26, height: 15 }
/** A display-face amount: about 0.6 em per character, 1.2 em high. */
const amount = (chars: number): Line => ({ width: 0.6 * chars, height: 1.2 })

/** The usual ring: 132 px across, its inner edge 55 px out. */
const base = (chars: number): OrbFitInput => ({
  amountPerPx: amount(chars),
  amountSizes: [20, 16, 14, 12],
  above: [ASK],
  below: [COUNT],
  gap: 2,
  clear: 6,
  baseInner: 55,
})

function room(input: OrbFitInput, fit: { amountPx: number; inner: number }): number {
  const a = input.amountPerPx
  const lines = [
    ...input.above,
    { width: a.width * fit.amountPx, height: a.height * fit.amountPx },
    ...input.below,
  ]
  return fit.inner - stackRadius(lines, input.gap)
}

describe('fitOrb', () => {
  it('keeps a short amount at the largest size in the usual ring', () => {
    expect(fitOrb(base(6))).toEqual({ amountPx: 20, inner: 55 })
  })

  it('steps the amount down the ramp before it grows the ring', () => {
    const fit = fitOrb(base(11))
    expect(fit.inner).toBe(55)
    expect(fit.amountPx).toBeLessThan(20)
    expect(fit.amountPx).toBeGreaterThanOrEqual(12)
  })

  it('grows the ring when the amount does not fit even at 12 px', () => {
    const fit = fitOrb(base(24))
    expect(fit.amountPx).toBe(12)
    expect(fit.inner).toBeGreaterThan(55)
    expect(room(base(24), fit)).toBeGreaterThanOrEqual(6)
  })

  it('grows the ring for a label drawn larger than asked (text zoom)', () => {
    const zoomed: OrbFitInput = {
      ...base(6),
      above: [{ width: ASK.width * 2, height: ASK.height * 2 }],
      below: [{ width: COUNT.width * 2, height: COUNT.height * 2 }],
    }
    const fit = fitOrb(zoomed)
    expect(fit.inner).toBeGreaterThan(55)
    expect(room(zoomed, fit)).toBeGreaterThanOrEqual(6)
  })

  it('always leaves every corner the clear space, and never goes below 12 px', () => {
    for (let chars = 1; chars <= 30; chars++) {
      const input = base(chars)
      const fit = fitOrb(input)
      expect(fit.amountPx, `${chars} characters`).toBeGreaterThanOrEqual(12)
      expect(room(input, fit), `${chars} characters`).toBeGreaterThanOrEqual(6)
    }
  })

  it('fits the amount as measured at each size, not as scaled from one', () => {
    // 20 glyphs that scale to 144 px at 12 px, but are drawn 152 px wide there (hinting).
    const scaled = base(20)
    const drawn: OrbFitInput = {
      ...scaled,
      amountAt: (px) => ({ width: px === 12 ? 152 : 12 * px, height: 1.2 * px }),
    }
    const fit = fitOrb(drawn)
    expect(fit.amountPx).toBe(12)
    expect(fit.inner).toBeGreaterThan(fitOrb(scaled).inner)
    const lines = [ASK, { width: 152, height: 14.4 }, COUNT]
    expect(fit.inner - stackRadius(lines, 2)).toBeGreaterThanOrEqual(6)
  })

  it('does not fit the reported layout: one 12 px line under the amount, 37 px inner edge', () => {
    // "CONFIRM · 3/3" was drawn at 8 px to squeeze in, and still touched the ring.
    const old: OrbFitInput = {
      ...base(6),
      amountSizes: [18],
      above: [],
      below: [{ width: 107, height: 15 }],
      baseInner: 37,
    }
    expect(fitOrb(old).inner).toBeGreaterThan(37)
  })
})
