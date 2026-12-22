/**
 * The cash flow drawing's geometry: sources on the left, the period's total in the middle,
 * categories on the right, and ribbons between them. One SVG unit is one CSS pixel (the drawing
 * is laid out at the width it is shown at), so its 12-unit labels are 12 px on screen.
 *
 * The height follows what it holds: each row is at least two lines of label tall, so no label or
 * amount is cut, and an opened "N more" makes the drawing taller instead of squeezing it. Bars stay
 * in proportion to their amounts; a row taller than its bar only adds space around it.
 *
 * Pure, so the boxes are tested without a browser (cashFlowLayout.test.ts).
 */
import { textWidth } from '../../components/charts'
import type { FlowItem, FlowSides } from '../../../../shared/cashFlow'

/** Below this width the card shows two ranked lists instead of the drawing. */
export const FLOW_MIN_WIDTH = 600
export const FLOW_LABEL_FONT = 12

const NODE_W = 12
/** Two lines of label: the name, then the amount. */
const ROW_H = 36
const GAP = 8
/** The height the whole total takes in the middle. */
const BASE = 220
/** Room above the middle bar for its label. */
const TOP = 30
const BOTTOM = 8
const LABEL_PAD = 8
const MIN_BAR = 3

export interface FlowNodeBox {
  item: FlowItem
  side: 'left' | 'right'
  x: number
  y: number
  h: number
  /** The height of its ribbon where it meets the middle bar. */
  midH: number
  ribbon: string
  /** The name as drawn, cut to its column with an ellipsis when it is too long. */
  label: string
  amountText: string
  labelX: number
  anchor: 'start' | 'end'
  nameY: number
  amountY: number
}

export interface CashFlowLayout {
  W: number
  H: number
  nodeW: number
  midX: number
  midY: number
  midH: number
  midLabel: string
  midLabelY: number
  nodes: FlowNodeBox[]
}

/** The text cut to `maxWidth` px at the label size, with an ellipsis when anything was cut. */
export function fitLabel(text: string, maxWidth: number, weight: 400 | 500 | 600 = 500): string {
  if (textWidth(text, FLOW_LABEL_FONT, weight) <= maxWidth) return text
  let cut = text
  while (cut.length > 1 && textWidth(`${cut.trimEnd()}…`, FLOW_LABEL_FONT, weight) > maxWidth) {
    cut = cut.slice(0, -1)
  }
  return `${cut.trimEnd()}…`
}

function ribbon(x0: number, y0: number, h0: number, x1: number, y1: number, h1: number): string {
  const mx = (x0 + x1) / 2
  const f = (n: number) => n.toFixed(1)
  return `M${x0} ${f(y0)} C${mx} ${f(y0)} ${mx} ${f(y1)} ${x1} ${f(y1)} L${x1} ${f(y1 + h1)} C${mx} ${f(y1 + h1)} ${mx} ${f(y0 + h0)} ${x0} ${f(y0 + h0)} Z`
}

export function cashFlowLayout(
  sides: FlowSides,
  opts: { width: number; money: (cents: number) => string; middleLabel: string }
): CashFlowLayout {
  const W = Math.max(FLOW_MIN_WIDTH, Math.floor(opts.width))
  const total = Math.max(1, sides.totalCents)
  const k = BASE / total
  const maxLabel = Math.round(W * 0.24)

  const columnWidth = (items: readonly FlowItem[]) =>
    Math.min(
      maxLabel,
      Math.max(
        40,
        ...items.map((i) =>
          Math.max(
            textWidth(i.name, FLOW_LABEL_FONT, 500),
            textWidth(opts.money(i.cents), FLOW_LABEL_FONT, 600)
          )
        )
      )
    )
  const leftLabelW = columnWidth(sides.left)
  const rightLabelW = columnWidth(sides.right)
  const leftX = leftLabelW + LABEL_PAD
  const rightX = W - rightLabelW - LABEL_PAD - NODE_W
  const midX = Math.round((leftX + NODE_W + rightX) / 2 - NODE_W / 2)

  const bar = (i: FlowItem) => Math.max(MIN_BAR, i.cents * k)
  const columnHeight = (items: readonly FlowItem[]) =>
    items.reduce((t, i) => t + Math.max(ROW_H, bar(i)), 0) + GAP * Math.max(0, items.length - 1)
  const content = Math.max(BASE, columnHeight(sides.left), columnHeight(sides.right))
  const H = Math.ceil(TOP + content + BOTTOM)
  const midY = TOP + (content - BASE) / 2
  const midH = BASE

  const nodes: FlowNodeBox[] = []
  const place = (items: readonly FlowItem[], side: 'left' | 'right') => {
    let y = TOP + (content - columnHeight(items)) / 2
    let m = midY
    const x = side === 'left' ? leftX : rightX
    for (const item of items) {
      const h = bar(item)
      const row = Math.max(ROW_H, h)
      const top = y + (row - h) / 2
      const mh = item.cents * k
      const centre = y + row / 2
      nodes.push({
        item,
        side,
        x,
        y: top,
        h,
        midH: mh,
        ribbon:
          side === 'left'
            ? ribbon(leftX + NODE_W, top, h, midX, m, mh)
            : ribbon(midX + NODE_W, m, mh, rightX, top, h),
        label: fitLabel(item.name, side === 'left' ? leftLabelW : rightLabelW),
        amountText: opts.money(item.cents),
        labelX: side === 'left' ? leftX - LABEL_PAD : rightX + NODE_W + LABEL_PAD,
        anchor: side === 'left' ? 'end' : 'start',
        nameY: centre - 3,
        amountY: centre + 13,
      })
      m += mh
      y += row + GAP
    }
  }
  place(sides.left, 'left')
  place(sides.right, 'right')

  return {
    W,
    H,
    nodeW: NODE_W,
    midX,
    midY,
    midH,
    midLabel: fitLabel(opts.middleLabel, rightX - leftX - 2 * NODE_W - 2 * LABEL_PAD, 600),
    midLabelY: midY - 10,
    nodes,
  }
}
