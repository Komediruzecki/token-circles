/* eslint-disable security/detect-non-literal-fs-filename -- reads noteArt.ts and piles.bin in this package */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { layerOxidations } from '../ageing'
import { amountCenters, LANDSCAPE_STAGE, PORTRAIT_STAGE, refractX } from '../column/geometry'
import {
  parsePilesBinary,
  POUR_COIN_HEIGHT,
  POUR_COIN_RADIUS,
  POUR_HEIGHT_CLASSES,
  POUR_INNER_RADIUS,
  setPileAtlasForTests,
} from '../column/pourData'
import { buildColumnScene, isFrameSettled, poseScene } from '../column/scene'
import { JAR_LOOP_DURATION_MS, jarGifSchedule } from '../column/timeline'
import { jarCopy } from '../copy'
import { formatGoodCount, resolveGoodPriceCents } from '../goods'
import { layerHeights, layerMixes, layoutJar } from '../layout'
import { jarInputFromPreset } from '../presets'
import type { DecodedPileAtlas } from '../column/pourData'
import type { JarInput } from '../model'

describe('In the Jar Core Sample math, physics, refraction, loop, and privacy', () => {
  const defaultCents = [310000, 540000, 430000, 1650000, 770000, 1120000]
  let atlas: DecodedPileAtlas

  beforeAll(() => {
    const bin = readFileSync(resolve(__dirname, '../column/piles.bin'))
    atlas = parsePilesBinary(bin)
    setPileAtlasForTests(atlas)
  })

  it('computes exact proportional layerHeights with 30-unit minimum floor', () => {
    const h556 = layerHeights(defaultCents, 556)
    expect(h556.map((v) => Number(v.toFixed(1)))).toEqual([30, 40.7, 32.4, 124.4, 58.0, 84.4])

    const h516 = layerHeights(defaultCents, 516)
    expect(h516.map((v) => Number(v.toFixed(1)))).toEqual([30, 35.7, 30, 109.2, 51.0, 74.1])

    expect(layerHeights([500000], 556)[0]).toBeCloseTo(480, 1)

    const eight = layerHeights([100, 200, 300, 400, 500, 600, 700, 500000], 556)
    expect(eight).toHaveLength(8)
    for (const h of eight) expect(h).toBeGreaterThanOrEqual(30)
  })

  it('ages oxidation smoothly for year stacks and keeps plain alloys for non-year buckets', () => {
    const ox6 = layerOxidations(['2021', '2022', '2023', '2024', '2025', '2026'])
    expect(ox6.map((v) => Number(v.toFixed(3)))).toEqual([1, 0.844, 0.5, 0.156, 0, 0])

    const ox3 = layerOxidations(['2024', '2025', '2026'])
    expect(ox3.map((v) => Number(v.toFixed(3)))).toEqual([0.624, 0.074, 0])

    expect(layerOxidations(['Cash', 'Invested'])).toEqual([0, 0])
    expect(layerOxidations(['2024', 'Bonus'])).toEqual([0, 0])
  })

  it('assigns notes, some, and coins layer mixes deterministically', () => {
    expect(layerMixes(defaultCents)).toEqual(['coins', 'coins', 'coins', 'notes', 'some', 'some'])
    expect(layerMixes([500000])).toEqual(['some'])
    expect(layerMixes([300000, 700000])).toEqual(['some', 'notes'])
    expect(layerMixes([100, 100, 100, 100, 100, 100, 100, 100])).toEqual([
      'coins',
      'coins',
      'coins',
      'coins',
      'coins',
      'coins',
      'coins',
      'coins',
    ])
  })

  it('computes exact default shares and purchasing power counts', () => {
    const inp = jarInputFromPreset('six-years')
    const layout = layoutJar(inp, 556)
    expect(layout.layers.map((l) => l.share)).toEqual([7, 11, 9, 34, 16, 23])

    expect(formatGoodCount(4820000, 250, 'loaf', 'loaves')).toBe('19,280 loaves')
    expect(formatGoodCount(4820000, 200, 'cookie', 'cookies')).toBe('24,100 cookies')
    expect(formatGoodCount(4820000, 125, 'litre', 'litres')).toBe('38,560 litres')
    expect(formatGoodCount(4820000, 320, 'cup', 'cups')).toBe('15,062 cups')
    expect(formatGoodCount(4820000, 6000, 'week', 'weeks')).toBe('803 weeks')
    expect(formatGoodCount(4820000, 85000, 'month', 'months')).toBe('56\u00BD months')
    expect(formatGoodCount(4900, 200, 'cookie', 'cookies')).toBe('24\u00BD cookies')
    expect(formatGoodCount(125, 250, 'loaf', 'loaves')).toBe('half a loaf')
    expect(formatGoodCount(80, 250, 'loaf', 'loaves')).toBe('less than half a loaf')
  })

  it('matches exact Snell refraction and landscape/portrait amount centres', () => {
    expect(refractX(0.3)).toBeCloseTo(29.4, 1)
    expect(refractX(0.6)).toBeCloseTo(58.5, 1)
    expect(refractX(0.8)).toBeCloseTo(77.4, 1)
    expect(refractX(0.9)).toBeCloseTo(86.5, 1)
    expect(refractX(0.94)).toBeCloseTo(89.9, 1)

    const inp = jarInputFromPreset('six-years')
    const landCenters = amountCenters(layoutJar(inp, LANDSCAPE_STAGE.columnHeight), LANDSCAPE_STAGE)
    expect(landCenters.map((y) => Math.round(y))).toEqual([702, 632, 559, 435, 296, 181])

    const portCenters = amountCenters(layoutJar(inp, PORTRAIT_STAGE.columnHeight), PORTRAIT_STAGE)
    expect(portCenters.map((y) => Math.round(y))).toEqual([948, 859, 771, 623, 458, 322])
  })

  it('keeps every baked height class inside radius 94, above floor, sorted by top, and notes layers coin-free', () => {
    const hh = POUR_COIN_HEIGHT * 0.5
    expect(atlas.heights).toHaveLength(POUR_HEIGHT_CLASSES.length)
    expect(atlas.mixes.coins).toHaveLength(POUR_HEIGHT_CLASSES.length)
    expect(atlas.mixes.notes).toHaveLength(POUR_HEIGHT_CLASSES.length)

    for (const cls of atlas.mixes.coins) {
      expect(cls.coins.length).toBeGreaterThan(50)
      for (let i = 0; i < cls.coins.length; i++) {
        const c = cls.coins[i]!
        const r = Math.hypot(c.x, c.z)
        expect(r).toBeLessThanOrEqual(POUR_INNER_RADIUS + 0.5)
        const sinY = Math.sqrt(Math.max(0, 1 - c.ny * c.ny))
        const bottom = c.y - (POUR_COIN_RADIUS * sinY + hh * Math.abs(c.ny))
        expect(bottom).toBeGreaterThanOrEqual(-1.2)
        if (i > 0) {
          expect(c.top).toBeGreaterThanOrEqual(cls.coins[i - 1]!.top - 0.15)
        }
      }
    }

    // Pure crinkled 5-plate cotton notes layers contain ZERO coins
    for (const cls of atlas.mixes.notes) {
      expect(cls.coins).toHaveLength(0)
      expect(cls.notes.length).toBeGreaterThanOrEqual(20)
    }

    const inp = jarInputFromPreset('six-years')
    const scene = buildColumnScene(layoutJar(inp, 556), 'dark')
    const notesLayer = scene.layers.find((l) => l.mix === 'notes')
    expect(notesLayer).toBeDefined()
    expect(notesLayer!.coins).toHaveLength(0)
    expect(notesLayer!.notes.length).toBeGreaterThanOrEqual(70)
  })

  it('never calls fillText or strokeText in bespoke Circle note art', () => {
    const src = readFileSync(resolve(__dirname, '../column/noteArt.ts'), 'utf8')
    expect(src).not.toMatch(/\b(?:fillText|strokeText)\b/)
  })

  it('runs a deterministic 109-frame 8,000 ms seamless loop whose figures sum to the total in every frame', () => {
    const schedule = jarGifSchedule()
    expect(schedule).toHaveLength(109)
    expect(schedule.reduce((s, f) => s + f.delayMs, 0)).toBe(JAR_LOOP_DURATION_MS)

    const inp = jarInputFromPreset('six-years')
    const layout = layoutJar(inp, 556)
    const prices = inp.goods.map((g) => resolveGoodPriceCents(g, inp, 'EUR'))
    const scene = buildColumnScene(layout, 'dark', { goodPricesCents: prices })

    const f0 = poseScene(scene, 0)
    const f8000 = poseScene(scene, 8000)
    expect(f8000.coins.length).toBe(f0.coins.length)
    expect(f8000.notes.length).toBe(f0.notes.length)
    expect(f8000.displayTotalCents).toBe(f0.displayTotalCents)
    expect(f8000.layerCents).toEqual(f0.layerCents)

    // Empty glass frame (2100..2400 ms) has zero pieces and zero total
    const fEmpty = poseScene(scene, 2250)
    expect(fEmpty.coins).toHaveLength(0)
    expect(fEmpty.notes).toHaveLength(0)
    expect(fEmpty.discs).toHaveLength(0)
    expect(fEmpty.displayTotalCents).toBe(0)
    expect(fEmpty.layerCents.every((c) => c === 0)).toBe(true)
    expect(fEmpty.objectDropY).toBe(0)
    expect(fEmpty.objectAlpha).toBe(1)

    // Every sampled frame across the 8,000 ms loop sums layerCents strictly to displayTotalCents
    for (let ms = 0; ms <= 8000; ms += 100) {
      const f = poseScene(scene, ms)
      const sum = f.layerCents.reduce((a, b) => a + b, 0)
      expect(f.displayTotalCents).toBe(sum)
      expect(f.objectDropY).toBe(0)
      expect(f.objectAlpha).toBe(1)
    }

    // Settled cleanly by 6800 ms (after hero last-coin Euler spin-down)
    const f6800 = poseScene(scene, 6800)
    expect(isFrameSettled(scene, f6800)).toBe(true)
  })

  it('gives every year layer a distinct coin arrangement even when multiple layers share a height class', () => {
    const eightYears: JarInput = {
      ...jarInputFromPreset('six-years'),
      layers: [
        { id: 'y19', label: '2019', cents: 120_000 },
        { id: 'y20', label: '2020', cents: 90_000 },
        { id: 'y21', label: '2021', cents: 310_000 },
        { id: 'y22', label: '2022', cents: 540_000 },
        { id: 'y23', label: '2023', cents: 430_000 },
        { id: 'y24', label: '2024', cents: 650_000 },
        { id: 'y25', label: '2025', cents: 770_000 },
        { id: 'y26', label: '2026', cents: 820_000 },
      ],
    }
    const layout = layoutJar(eightYears, 556)
    const scene = buildColumnScene(layout, 'dark')
    const signatures = new Set<string>()
    for (const layer of scene.layers) {
      if (layer.coins.length === 0) continue
      const sig = layer.coins
        .slice(0, 8)
        .map((c) => `${c.x.toFixed(1)},${c.z.toFixed(1)}`)
        .join('|')
      expect(signatures.has(sig)).toBe(false)
      signatures.add(sig)
    }
    expect(signatures.size).toBeGreaterThanOrEqual(6)
  })

  it('leaks zero amounts, prices, counts, or monthly spending across 300 random jars in Hide amounts mode', () => {
    let seed = 0x1337c0de
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 4294967296
    }

    for (let trial = 0; trial < 300; trial++) {
      const count = 1 + Math.floor(rand() * 6)
      const baseYear = 2020
      const layers = Array.from({ length: count }, (_, idx) => ({
        id: `l-${idx}`,
        label: String(baseYear + idx),
        cents: (1237 + Math.floor(rand() * 48911)) * 100,
      }))
      const spendingCents = (1473 + Math.floor(rand() * 2100)) * 100
      const inp: JarInput = {
        ...jarInputFromPreset('six-years'),
        display: 'shares',
        currency: trial % 3 === 0 ? 'EUR' : trial % 3 === 1 ? 'USD' : 'GBP',
        layers,
        spendingPerMonthCents: trial % 2 === 0 ? spendingCents : null,
        showSpendingRow: trial % 2 === 0,
      }
      const layout = layoutJar(inp, 556)
      const copy = jarCopy(inp, layout, false)

      const allText = [
        copy.headline,
        copy.subline,
        copy.footerLeft,
        copy.footerRight,
        copy.altText,
        copy.shareText,
        copy.fileSlug,
        copy.redditComment,
        ...copy.layers.map((l) => `${l.label} ${l.value} ${l.ariaLabel}`),
        ...copy.pageRows.map((r) => `${r.left} ${r.right} ${r.landscapeBig} ${r.landscapeSub}`),
        ...copy.cardRows.map((r) => `${r.left} ${r.right} ${r.landscapeBig} ${r.landscapeSub}`),
      ].join('\n')

      // Must contain no currency signs, no raw total, no layer amount, no monthly spending, no bread/cookie prices or counts
      expect(allText).not.toMatch(/[€$£]/)
      expect(allText).not.toMatch(/\bloaves\b|\bcookies\b|\blitres\b|\bcups\b/)
      const totalWhole = Math.round(layout.totalCents / 100).toLocaleString('en-US')
      expect(allText).not.toContain(totalWhole)
      if (inp.spendingPerMonthCents) {
        const spWhole = Math.round(inp.spendingPerMonthCents / 100).toLocaleString('en-US')
        expect(allText).not.toContain(spWhole)
      }
    }
  })
})
