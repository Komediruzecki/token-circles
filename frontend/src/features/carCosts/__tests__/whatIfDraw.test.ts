/**
 * The strips and the ruler: what a dash stands for, that the dashes make the months, and that a
 * name never lies over a mark or past the edge.
 */
import { describe, expect, it } from 'vitest'
import { textWidth } from '../../../components/charts/labelLayout'
import { carHash, carTabOf } from '../carRoute'
import { drawRuler, ruleNames as namesOfTheRules } from '../drawRuler'
import { drawStrips, EDGE } from '../drawStrips'
import { change, owningWords, shownOf } from '../whatIfWords'

describe('the strips', () => {
  it('stand for one amount a dash, as fine as the width allows', () => {
    const drawn = drawStrips(
      [
        { paid: 330, lost: 70 },
        { paid: 263, lost: 0 },
      ],
      274
    )
    expect(drawn.perDash).toBe(10)
    expect(drawn.rows).toEqual([
      { paid: 33, lost: 7 },
      { paid: 26, lost: 0 },
    ])
    expect(drawStrips([{ paid: 330, lost: 70 }], 540).perDash).toBe(5)
  })

  it.each([0, 1, 37, 414, 1200, 25_000, 4_860_000, 250_000_000])(
    'fit any width with a month of %i',
    (paid) => {
      for (const width of [200, 270, 640]) {
        const { rows, pitch, dash } = drawStrips([{ paid, lost: 0 }], width)
        expect(rows[0].paid * pitch + 2 * EDGE).toBeLessThanOrEqual(width + 0.01)
        expect(pitch).toBeGreaterThanOrEqual(6)
        expect(pitch - dash).toBeGreaterThan(2)
      }
    }
  )
})

const share = (key: string, percent: number) => ({
  key,
  percent,
  names: key === 'costs' ? ['Costs you', 'Costs'] : ['Leaves your account', 'Leaves'],
  amount: `${percent}%`,
})

describe('the ruler', () => {
  it('goes to a quarter of net pay, and further for a dearer car', () => {
    const labels = (percent: number) =>
      drawRuler([share('costs', percent), share('leaves', 1)], 350).ticks.map((tick) => tick.label)
    expect(labels(12)).toEqual(['0%', '5%', '10%', '15%', '20%', '25%'])
    expect(labels(26).at(-1)).toBe('50%')
    expect(labels(51).at(-1)).toBe('100%')
    expect(labels(130)).toEqual(['0%', '40%', '80%', '120%', '160%', '200%'])
    // Numbers this long have no room for one another.
    expect(labels(90000)).toEqual(['0%', '', '', '', '', '100,000%'])
  })

  it.each([288, 320, 350, 600])('keeps every name clear of marks and edges at %i px', (width) => {
    for (const costs of [0, 0.4, 7.5, 13, 24.8, 49, 180]) {
      for (const leaves of [0, 0.5, 12.2, 14.9, 25, 50, 199]) {
        const { marks, ruleNames, ticks } = drawRuler(
          [share('costs', costs), share('leaves', leaves)],
          width
        )
        const [first, second] = marks.map((mark) => {
          const size = textWidth(`${mark.name} ${mark.amount}`, 13)
          return { from: mark.textX, to: mark.textX + size, x: mark.x, tall: mark.tall }
        })
        for (const { from, to } of [first, second]) {
          expect(from).toBeGreaterThanOrEqual(0)
          expect(to).toBeLessThanOrEqual(width)
        }
        // The taller mark's line passes beside the lower name.
        expect([first.tall, second.tall].sort()).toEqual([false, true])
        const [tall, low] = first.tall ? [first, second] : [second, first]
        expect(tall.x < low.from || tall.x > low.to, `${costs}, ${leaves}`).toBe(true)
        expect(ruleNames[0] + textWidth(namesOfTheRules()[0], 13)).toBeLessThan(ruleNames[1])
        expect(ruleNames[1] + textWidth(namesOfTheRules()[1], 13)).toBeLessThanOrEqual(width)
        expect(ticks[5].x).toBeLessThan(width)
      }
    }
  })
})

describe('the taller mark', () => {
  const marks = (costs: number, leaves: number, width = 350) =>
    drawRuler([share('costs', costs), share('leaves', leaves)], width).marks

  it('is what the car costs, unless its line has no way past the other name', () => {
    expect(marks(7.5, 12.2).map((mark) => mark.tall)).toEqual([true, false])
    expect(marks(7.5, 7.5).map((mark) => mark.tall)).toEqual([true, false])
    expect(marks(12.2, 7.5).map((mark) => mark.tall)).toEqual([false, true])
  })

  it('makes way before a name is cut short', () => {
    expect(marks(8.4, 13.3, 342).map((mark) => mark.name)).toEqual([
      'Costs you',
      'Leaves your account',
    ])
    expect(marks(11, 13, 200).map((mark) => mark.name)).toContain('Leaves')
  })
})

describe('the words', () => {
  it('have a sign for what a choice does to the month', () => {
    expect([136, -40, 0].map((saved) => change(saved, 'EUR'))).toEqual(['−€136', '+€40', '€0'])
  })

  it('say from which distance owning costs less', () => {
    expect(
      [{ from: 231 }, { from: 0 }, { upTo: 1400 }, null].map((owning) => owningWords(owning))
    ).toEqual(['from 231 km a month', 'at any distance', 'up to 1,400 km a month', 'never'])
  })

  it('take each gap from the figures shown, not from the cents behind them', () => {
    const side = (total: number) => ({ total, lost: 0, leaves: 0, worth: null })
    // 10.49 and 9.50 a month are shown as 10 and 10.
    const shown = shownOf({ keep: side(1049 * 12), instead: side(950 * 12), today: null }, 1)
    expect([shown.keep.month, shown.instead.month, shown.month]).toEqual([10, 10, 0])
    expect(shown.total).toBe(126 - 114)
  })
})

describe('the addresses', () => {
  it('name a tab, and keep the query they had', () => {
    expect(
      ['#carCosts', '#carCosts/what-if', '#carCosts/afford?period=2026-12'].map(carTabOf)
    ).toEqual(['costs', 'what-if', 'afford'])
    expect(carTabOf('#carCosts/elsewhere')).toBe('costs')
    expect(carTabOf('#loans/12/compare')).toBeNull()
    expect(carHash('afford', '#carCosts?period=2026-12')).toBe('#carCosts/afford?period=2026-12')
    expect(carHash('costs', '#carCosts/afford')).toBe('#carCosts')
  })
})
