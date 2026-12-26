import { formatNumber } from '../../../../shared/i18n/format'
import { formatMoneyWhole } from '../whereItWent/copy'
import {
  customGoodDisplay,
  formatGoodCount,
  formatGoodCountFigure,
  formatUnitPrice,
  goodSpecOf,
  resolveGoodPriceCents,
} from './goods'
import type { GoodId, JarInput, JarLayerLayout, JarLayoutModel } from './model'

export interface JarGoodsRowCopy {
  slot: 0 | 1
  kind: 'good' | 'spending' | 'stat'
  goodId?: GoodId
  /** Secondary caption (e.g. "Bread, €2.50 a loaf" or "Best year"). */
  left: string
  /** Primary count / value (e.g. "19,280 loaves" or "2024, 34% of total"). */
  right: string
  /** Large primary figure for landscape / portrait / phone stacked layout. */
  landscapeBig: string
  /** Secondary caption under landscapeBig. */
  landscapeSub: string
  /** True when the good has no price yet and should be omitted from exported cards. */
  needsPrice: boolean
}

export interface JarLayerCopy {
  id: string
  label: string
  value: string
  ariaLabel: string
  /** True for the non-editable Goal target leader line. */
  isGoalRef?: boolean
}

export interface JarCopy {
  headline: string
  subline: string
  footerLeft: string
  footerRight: string
  layers: JarLayerCopy[]
  /** Rows shown on the live page (includes "Set a price" prompts if needed). */
  pageRows: JarGoodsRowCopy[]
  /** Rows painted onto the exported card (omits unpriced goods, never leaks amounts when hidden). */
  cardRows: JarGoodsRowCopy[]
  /** Which physical object stands on the card floor (null in Hide amounts or when empty). */
  scaleObject: GoodId | null
  altText: string
  shareText: string
  fileSlug: string
  redditComment: string
}

function formatRunwayMonths(totalCents: number, monthlyCents: number): string {
  if (monthlyCents <= 0 || totalCents <= 0) return '0 months'
  const raw = totalCents / monthlyCents
  if (raw >= 100) {
    const whole = Math.floor(raw)
    return `${formatNumber(whole)} months`
  }
  const halves = Math.floor(raw * 2)
  if (halves <= 0) return 'less than half a month'
  if (halves === 1) return 'half a month'
  const whole = Math.floor(halves / 2)
  const half = halves % 2 === 1
  if (half) return `${whole}\u00BD months`
  return `${whole} ${whole === 1 ? 'month' : 'months'}`
}

function formatRunwayFigure(totalCents: number, monthlyCents: number): string {
  if (monthlyCents <= 0 || totalCents <= 0) return '0'
  const raw = totalCents / monthlyCents
  if (raw >= 100) return formatNumber(Math.floor(raw))
  const halves = Math.floor(raw * 2)
  if (halves <= 0) return '<\u00BD'
  if (halves === 1) return '\u00BD'
  const whole = Math.floor(halves / 2)
  return halves % 2 === 1 ? `${whole}\u00BD` : String(whole)
}

function formatTokenUnit(unitCents: number, currency: string): string {
  if (unitCents >= 100 && unitCents % 100 === 0) {
    return formatMoneyWhole(unitCents, currency)
  }
  return formatUnitPrice(unitCents, currency)
}

function buildGoodRow(
  slot: 0 | 1,
  id: GoodId,
  input: JarInput,
  totalCents: number,
  eurRegion: 'EUR' | 'EUR_DE' | 'EUR_HR'
): JarGoodsRowCopy {
  const priceCents = resolveGoodPriceCents(id, input, eurRegion)
  const meta =
    id === 'custom'
      ? customGoodDisplay(input.customGood)
      : (() => {
          const spec = goodSpecOf(id)
          return {
            name: spec.name,
            singular: spec.singular,
            plural: spec.plural,
            perLabel: spec.perLabel,
          }
        })()

  if (priceCents === null) {
    return {
      slot,
      kind: 'good',
      goodId: id,
      left: meta.name,
      right: 'Set a price',
      landscapeBig: '',
      landscapeSub: '',
      needsPrice: true,
    }
  }

  const priceText = formatUnitPrice(priceCents, input.currency)
  const countText = formatGoodCount(totalCents, priceCents, meta.singular, meta.plural)
  const fig = formatGoodCountFigure(totalCents, priceCents)
  const unitWord = countText.includes('half') ? '' : ` ${fig === '1' ? meta.singular : meta.plural}`

  return {
    slot,
    kind: 'good',
    goodId: id,
    left: `${meta.name}, ${priceText} ${meta.perLabel}`,
    right: countText,
    landscapeBig: countText.includes('half a ') ? countText : `${fig}${unitWord}`,
    landscapeSub: `${meta.name}, ${priceText} ${meta.perLabel}`,
    needsPrice: false,
  }
}

function layerValueText(
  layer: JarLayerLayout,
  input: JarInput,
  hidden: boolean,
  totalCents: number
): string {
  if (hidden) return `${layer.share}%`
  if (totalCents <= 0) return formatMoneyWhole(0, input.currency)
  return formatMoneyWhole(layer.amountCents, input.currency)
}

function buildFileSlug(layout: JarLayoutModel): string {
  if (layout.isYearStack && layout.sinceYear !== null && layout.toYear !== null) {
    return layout.sinceYear === layout.toYear
      ? `in-the-jar-${layout.sinceYear}`
      : `in-the-jar-${layout.sinceYear}-${layout.toYear}`
  }
  if (layout.layers.length === 1) {
    const clean = layout.layers[0]!.label.toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
    if (clean) return `in-the-jar-${clean}`
  }
  return 'in-the-jar'
}

/**
 * Single source of truth for every visible string on the In the Jar page, canvas, exports, alt
 * text, file name, and Reddit comment. Enforces Hide amounts with zero numeric leaks.
 */
export function jarCopy(
  input: JarInput,
  layout: JarLayoutModel,
  isExample: boolean,
  eurRegion: 'EUR' | 'EUR_DE' | 'EUR_HR' = 'EUR'
): JarCopy {
  const hidden = input.display === 'shares'
  const footerRight = 'tokencircles.com'
  const fileSlug = buildFileSlug(layout)

  if (layout.isEmpty) {
    return {
      headline: 'Empty jar',
      subline: 'Add an amount to fill the glass',
      footerLeft: 'In the Jar',
      footerRight,
      layers: [],
      pageRows: [],
      cardRows: [],
      scaleObject: null,
      altText: 'Empty In the Jar glass column',
      shareText: 'Made with Token Circles (tokencircles.com/in-the-jar)',
      fileSlug,
      redditComment: 'Made with Token Circles (https://tokencircles.com/in-the-jar).',
    }
  }

  let headline: string
  let subline: string

  if (hidden) {
    if (input.goal && layout.goalPct !== null) {
      headline = `${layout.goalPct}% of the way`
      subline = input.goal.name
    } else if (layout.isYearStack && layout.sinceYear !== null) {
      headline = `${layout.layers.length} ${layout.layers.length === 1 ? 'year' : 'years'}`
      subline = `kept since ${layout.sinceYear}`
    } else if (layout.layers.length === 1) {
      headline = layout.layers[0]!.label
      subline = 'Shares only'
    } else {
      headline = `${layout.layers.length} layers`
      subline = 'Shares only'
    }
  } else {
    headline = formatMoneyWhole(layout.totalCents, input.currency)
    if (input.goal) {
      const targetText = formatMoneyWhole(input.goal.targetCents, input.currency)
      subline = `${input.goal.name}, of ${targetText}`
    } else if (layout.isYearStack && layout.sinceYear !== null) {
      subline = `kept since ${layout.sinceYear}`
    } else if (input.realSource === 'cash') {
      subline = 'cash and savings today'
    } else if (input.realSource === 'invested') {
      subline = 'invested today'
    } else if (input.realSource === 'allSaved') {
      subline = 'cash and invested today'
    } else if (layout.layers.length === 1) {
      subline = layout.layers[0]!.label.toLowerCase()
    } else {
      subline = `${layout.layers.length} layers`
    }
  }

  let layers: JarLayerCopy[]
  if (input.goal && layout.goalPct !== null && layout.layers.length > 0) {
    const savedVal = `${layout.goalPct}%`
    const goalVal = hidden ? '100%' : formatMoneyWhole(input.goal.targetCents, input.currency)
    layers = [
      {
        id: layout.layers[0]!.id,
        label: 'Saved',
        value: savedVal,
        ariaLabel: `Saved, ${savedVal}. Edit`,
      },
      {
        id: 'goal-target',
        label: 'Goal',
        value: goalVal,
        ariaLabel: `Goal, ${goalVal}`,
        isGoalRef: true,
      },
    ]
  } else {
    layers = layout.layers.map((layer) => {
      const val = layerValueText(layer, input, hidden, layout.totalCents)
      return {
        id: layer.id,
        label: layer.label,
        value: val,
        ariaLabel: `${layer.label}, ${val}. Edit`,
      }
    })
  }

  const pageRows: JarGoodsRowCopy[] = []

  if (hidden) {
    if (!input.goal && layout.bestLayer && layout.layers.length > 1) {
      pageRows.push({
        slot: 0,
        kind: 'stat',
        left: layout.isYearStack ? 'Best year' : 'Largest layer',
        right: `${layout.bestLayer.label}, ${layout.bestLayer.share}% of total`,
        landscapeBig: `${layout.bestLayer.share}% in ${layout.bestLayer.label}`,
        landscapeSub: layout.isYearStack ? 'Best year' : 'Largest layer',
        needsPrice: false,
      })
    }
    if (input.spendingPerMonthCents && input.spendingPerMonthCents > 0) {
      const runway = formatRunwayMonths(layout.totalCents, input.spendingPerMonthCents)
      const fig = formatRunwayFigure(layout.totalCents, input.spendingPerMonthCents)
      pageRows.push({
        slot: 1,
        kind: 'spending',
        left: 'Your spending',
        right: runway,
        landscapeBig: runway.includes('half a') ? runway : `${fig} months`,
        landscapeSub: 'Of your spending',
        needsPrice: false,
      })
    }
  } else {
    // Both rows remain goods (even for goals, since Saved % sits on the leader line)
    pageRows.push(buildGoodRow(0, input.goods[0], input, layout.totalCents, eurRegion))
    if (input.showSpendingRow && input.spendingPerMonthCents && input.spendingPerMonthCents > 0) {
      const perMo = formatMoneyWhole(input.spendingPerMonthCents, input.currency)
      const runway = formatRunwayMonths(layout.totalCents, input.spendingPerMonthCents)
      const fig = formatRunwayFigure(layout.totalCents, input.spendingPerMonthCents)
      pageRows.push({
        slot: 1,
        kind: 'spending',
        left: `Your spending, ${perMo} a month`,
        right: runway,
        landscapeBig: runway.includes('half a') ? runway : `${fig} months`,
        landscapeSub: `Your spending, ${perMo} a month`,
        needsPrice: false,
      })
    } else {
      pageRows.push(buildGoodRow(1, input.goods[1], input, layout.totalCents, eurRegion))
    }
  }

  const cardRows = pageRows.filter((r) => !r.needsPrice)

  // Nothing stands on the floor in Hide amounts mode (Section 3.6)
  const firstGood = hidden
    ? null
    : (cardRows.find((r) => r.kind === 'good')?.goodId ?? input.goods[0] ?? null)
  const scaleObject: GoodId | null = firstGood

  const unitLabel = hidden
    ? '1 token = 2%'
    : layout.unitCents !== null
      ? `1 token = ${formatTokenUnit(layout.unitCents, input.currency)}`
      : 'In the Jar'
  const footerLeft = isExample ? `Example card, ${unitLabel}` : unitLabel

  const altParts = [`In the Jar: ${headline}, ${subline}.`]
  for (const row of cardRows) {
    altParts.push(`${row.left}: ${row.right}.`)
  }
  const altText = altParts.join(' ')

  const commentLines: string[] = [
    `**In the Jar: ${headline}** (${subline})`,
    '',
    ...layers
      .slice()
      .reverse()
      .map((l) => `- ${l.label}: ${l.value}`),
  ]
  if (cardRows.length > 0) {
    commentLines.push('', ...cardRows.map((r) => `- ${r.left}: ${r.right}`))
  }
  commentLines.push(
    '',
    'Made in the browser with Token Circles (https://tokencircles.com/in-the-jar).'
  )

  return {
    headline,
    subline,
    footerLeft,
    footerRight,
    layers,
    pageRows,
    cardRows,
    scaleObject,
    altText,
    shareText: `In the Jar: ${headline} (${subline}). Made with Token Circles (tokencircles.com/in-the-jar)`,
    fileSlug,
    redditComment: commentLines.join('\n'),
  }
}
