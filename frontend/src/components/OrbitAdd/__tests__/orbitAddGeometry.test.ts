/**
 * The add button's round menu (orbitAddGeometry.ts): its choices stand round the plus, clear of the
 * button and of each other, its disc holds every one of them with no more room than it needs, and a
 * finger that slides from the button means the choice it slides towards.
 */
import { describe, expect, it } from 'vitest'
import { MAX_PAGE_ADDS } from '../../../core/pageAdds'
import { choiceAt, menuRadius, ORBIT_ADD, places } from '../orbitAddGeometry'

const { buttonSize, buttonOffset, width: phone } = ORBIT_ADD.phone
const { width, height } = ORBIT_ADD.choice
/** The widest a word gets, "Subscription", with its room. */
const WORD = 98
/** With "Add transaction", which every menu ends in. */
const COUNTS = Array.from({ length: MAX_PAGE_ADDS }, (_, i) => i + 2)

describe.each(COUNTS)('%i choices round the plus', (count) => {
  const at = places(count)

  it('stand on one orbit, from straight above it round to its left', () => {
    expect(at).toHaveLength(count)
    for (const { x, y } of at) {
      expect(Math.hypot(x, y)).toBeCloseTo(ORBIT_ADD.reach, 0)
      expect(x).toBeLessThan(0)
      expect(y).toBeLessThan(0)
    }
    expect(at.map(({ x }) => x)).toEqual([...at.map(({ x }) => x)].sort((a, b) => b - a))
    expect(at.map(({ y }) => y)).toEqual([...at.map(({ y }) => y)].sort((a, b) => a - b))
  })

  it('are clear of each other and of the button, also with a long word next to a short one', () => {
    for (let i = 1; i < count; i++) {
      const across = Math.abs(at[i].x - at[i - 1].x) - (width + WORD) / 2
      const down = Math.abs(at[i].y - at[i - 1].y) - height
      expect(Math.max(across, down), `${i - 1} and ${i}`).toBeGreaterThanOrEqual(0)
    }
    for (const { x, y } of at) {
      const across = Math.abs(x) - (WORD + buttonSize) / 2
      const down = Math.abs(y) - (height + buttonSize) / 2
      expect(Math.max(across, down)).toBeGreaterThan(8)
    }
  })

  it('all lie inside the disc, rounded corners and all, and the farthest one sets its size', () => {
    const sizes = at.map((_, i) => ({ width: i % 2 ? WORD : width, height }))
    const radius = menuRadius(sizes, buttonSize)
    const { corner } = ORBIT_ADD.choice
    const reach = at.map(({ x, y }, i) =>
      Math.max(
        ...[-1, 1].flatMap((sx) =>
          [-1, 1].map(
            (sy) =>
              Math.hypot(
                x + sx * (sizes[i].width / 2 - corner),
                y + sy * (sizes[i].height / 2 - corner)
              ) + corner
          )
        )
      )
    )
    expect(Math.max(...reach)).toBeLessThanOrEqual(radius - ORBIT_ADD.margin)
    expect(Math.max(...reach)).toBeGreaterThan(radius - ORBIT_ADD.margin - 1)
  })

  it('are meant by a finger that slides towards them, and by none that stays or turns away', () => {
    for (const [i, { x, y }] of at.entries()) {
      expect(choiceAt(x / 3, y / 3, count)).toBe(i)
      expect(choiceAt(x, y, count)).toBe(i)
      expect(choiceAt((x / ORBIT_ADD.reach) * 12, (y / ORBIT_ADD.reach) * 12, count)).toBe(-1)
    }
    expect(choiceAt(40, 40, count)).toBe(-1)
    expect(choiceAt(0, 60, count)).toBe(-1)
  })
})

it('leaves part of the page in sight beside the menu on a 390 px phone', () => {
  const radius = menuRadius(
    [WORD, WORD, WORD].map((width) => ({ width, height })),
    buttonSize
  )
  expect(phone - buttonOffset - buttonSize / 2 - radius).toBeGreaterThan(60)
})
