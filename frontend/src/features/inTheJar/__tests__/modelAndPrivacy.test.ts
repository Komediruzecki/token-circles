import { describe, expect, it } from 'vitest'
import {
  amountCenters,
  estimateUiTextWidth,
  fitLeaderRows,
  LANDSCAPE_STAGE,
  phoneStageGeometry,
  PORTRAIT_STAGE,
} from '../column/geometry'
import { JAR } from '../column/plan'
import { AT, LOOP, poseAt } from '../column/pour'
import { JAR_LOOP_DURATION_MS, jarGifSchedule } from '../column/timeline'
import { jarCopy } from '../copy'
import { formatGoodCount } from '../goods'
import { layoutJar } from '../layout'
import { jarInputFromPreset } from '../presets'
import type { JarInput } from '../model'

describe('In the Jar glass token layout, goods, stepped pour, and Hide amounts privacy', () => {
  it('computes exact default shares, token counts, and purchasing power counts', () => {
    const inp = jarInputFromPreset('six-years')
    const layout = layoutJar(inp, JAR.h)
    expect(layout.layers.map((l) => l.share)).toEqual([7, 11, 9, 34, 16, 23])
    expect(layout.layers.map((l) => l.tokens)).toEqual([3, 5, 4, 17, 8, 11])
    expect(layout.unit).toBe(1000)

    const copy = jarCopy(inp, layout, true)
    expect(copy.footerLeft).toBe('Example card, 1 token = €1,000')
    expect(copy.altText).not.toMatch(/Core Sample/i)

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

  it('keeps leader labels separated by at least minLabelGap across landscape, portrait, and phone', () => {
    const inp = jarInputFromPreset('six-years')
    const layout = layoutJar(inp, JAR.h)

    for (const stage of [
      LANDSCAPE_STAGE,
      PORTRAIT_STAGE,
      phoneStageGeometry(390),
      phoneStageGeometry(320),
    ]) {
      const ys = amountCenters(layout, stage)
      expect(ys).toHaveLength(6)
      for (let i = 1; i < ys.length; i++) {
        expect(ys[i - 1]! - ys[i]!).toBeGreaterThanOrEqual(stage.minLabelGap - 0.01)
      }
    }
  })

  it('fits long 16-char layer names with large amounts cleanly while leaving the example card unchanged', () => {
    const exampleInp = jarInputFromPreset('six-years')
    const exampleLayout = layoutJar(exampleInp, JAR.h)
    const exampleCopy = jarCopy(exampleInp, exampleLayout, true)

    for (const stage of [LANDSCAPE_STAGE, PORTRAIT_STAGE, phoneStageGeometry(390)]) {
      const exFit = fitLeaderRows(exampleCopy.layers, stage, estimateUiTextWidth)
      expect(exFit.labelFontSize).toBe(stage.labelFontSize)
      expect(exFit.amountFontSize).toBe(stage.amountFontSize)
      expect(exFit.amountRight).toBe(stage.amountRight)
      expect(exFit.labels).toEqual(exampleCopy.layers.map((l) => l.label))
    }

    const longRows = [
      { label: 'House downpaymnt', value: '€1,234,567' },
      { label: 'Emergency buffer', value: '€987,654' },
      { label: '2026', value: '€16,500' },
    ]
    const stages = [
      { name: 'landscape', stage: LANDSCAPE_STAGE, minGap: 12 },
      { name: 'portrait', stage: PORTRAIT_STAGE, minGap: 12 },
      { name: 'phone-390', stage: phoneStageGeometry(390), minGap: 8 },
      { name: 'phone-360', stage: phoneStageGeometry(360), minGap: 8 },
      { name: 'phone-320', stage: phoneStageGeometry(320), minGap: 8 },
    ] as const

    for (const { name, stage, minGap } of stages) {
      const fit = fitLeaderRows(longRows, stage, estimateUiTextWidth)
      expect(fit.labelFontSize, name).toBeGreaterThanOrEqual(stage.minLabelFontSize)
      expect(fit.labelFontSize, name).toBeLessThanOrEqual(stage.labelFontSize)
      expect(fit.amountFontSize, name).toBeLessThanOrEqual(stage.amountFontSize)
      expect(fit.amountRight, name).toBeLessThanOrEqual(stage.maxAmountRight)

      const labelX = stage.leaderEndX + fit.labelFontSize * 0.5
      for (let i = 0; i < longRows.length; i++) {
        const lw = estimateUiTextWidth(fit.labels[i]!, 400, fit.labelFontSize)
        const aw = estimateUiTextWidth(longRows[i]!.value, 500, fit.amountFontSize)
        const gap = fit.amountRight - aw - (labelX + lw)
        expect(gap, `${name} row ${i}`).toBeGreaterThanOrEqual(minGap - 0.01)
      }
    }
  })

  it('uses Saved % and Goal leaders while keeping both goods rows in goal mode', () => {
    const inp: JarInput = {
      ...jarInputFromPreset('rainy-day'),
      layers: [{ id: 'g', label: 'Summer trip', cents: 865_000 }],
      singleMode: false,
      singleCents: null,
      goal: { id: 1, name: 'Summer trip', targetCents: 1_200_000 },
    }
    const layout = layoutJar(inp, JAR.h)
    const copy = jarCopy(inp, layout, false)
    expect(copy.layers.map((l) => [l.label, l.value])).toEqual([
      ['Saved', '72%'],
      ['Goal', '€12,000'],
    ])
    expect(copy.cardRows.every((r) => r.kind === 'good')).toBe(true)
    expect(copy.cardRows).toHaveLength(2)

    const sharesInp: JarInput = { ...inp, display: 'shares' }
    const sharesLayout = layoutJar(sharesInp, JAR.h)
    const sharesCopy = jarCopy(sharesInp, sharesLayout, false)
    expect(sharesCopy.headline).toBe('72% of the way')
    expect(sharesCopy.layers.map((l) => [l.label, l.value])).toEqual([
      ['Saved', '72%'],
      ['Goal', '100%'],
    ])
    expect(sharesCopy.footerLeft).toBe('1 token = 2%')
    expect(sharesCopy.scaleObject).toBeNull()
  })

  it('runs a deterministic 93-frame 8,000 ms seamless loop whose figures stay real running sums', () => {
    const schedule = jarGifSchedule()
    expect(schedule).toHaveLength(93)
    expect(schedule.reduce((s, f) => s + f.delayMs, 0)).toBe(JAR_LOOP_DURATION_MS)

    const inp = jarInputFromPreset('six-years')
    const layout = layoutJar(inp, JAR.h)
    const validSums = new Set([310_000, 850_000, 1_280_000, 2_930_000, 3_700_000, 4_820_000])

    const f0 = poseAt(layout.plan, 0)
    const f8000 = poseAt(layout.plan, LOOP)
    expect(f8000).toEqual(f0)

    const fEmpty = poseAt(layout.plan, AT.leave + 50)
    expect(fEmpty.tokens.every((t) => t.alpha === 0)).toBe(true)
    expect(fEmpty.head).toBe(0)
    expect(fEmpty.goods).toBe(0)

    for (let ms = 0; ms <= LOOP; ms += 50) {
      const p = poseAt(layout.plan, ms)
      if (p.head > 0.01) {
        expect(validSums.has(p.runningCents)).toBe(true)
      }
      if (p.prevRunningCents !== null) {
        expect(validSums.has(p.prevRunningCents)).toBe(true)
      }
    }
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
      const layout = layoutJar(inp, JAR.h)
      const copy = jarCopy(inp, layout, false)

      expect(copy.scaleObject).toBeNull()
      expect(copy.footerLeft).toBe('1 token = 2%')
      expect(layout.plan.tokens).toHaveLength(50)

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
