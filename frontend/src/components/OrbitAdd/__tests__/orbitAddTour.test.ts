import { describe, expect, it } from 'vitest'
import { SPOTLIGHT_TOURS } from '../../../core/spotlightStore'
import { ADD_BUTTON_TARGET, addButtonStep, HEADER_ADD_ANCHORS } from '../orbitAddTour'

/**
 * The tours with the add button drawn: the seven steps on a header add point at the button and
 * say what to press; every other step reads as written.
 */

const steps = SPOTLIGHT_TOURS.flatMap((tour) => tour.steps)
const anchorOf = (selector: string) => /^\[data-tour="([a-z0-9-]+)"\]$/.exec(selector)?.[1] ?? ''

describe('the tour steps with the add button drawn', () => {
  it('finds each of the seven header adds in the tours, once', () => {
    const found = steps
      .map((s) => anchorOf(s.targetSelector))
      .filter((a) => HEADER_ADD_ANCHORS.includes(a))
    expect([...found].sort()).toEqual([...HEADER_ADD_ANCHORS].sort())
  })

  it('points each at the add button, tip above it, and says what to press there', () => {
    const read = steps
      .filter((s) => HEADER_ADD_ANCHORS.includes(anchorOf(s.targetSelector)))
      .map((s) => {
        const shown = addButtonStep(s)
        return [
          anchorOf(s.targetSelector),
          shown.targetSelector,
          shown.placement,
          shown.description,
        ]
      })
    const target = ADD_BUTTON_TARGET
    expect(read).toEqual([
      [
        'transactions-add',
        target,
        'top',
        'Press the add button at the bottom right. It opens the quick entry.',
      ],
      [
        'accounts-add',
        target,
        'top',
        'Press the add button at the bottom right, then Add account.',
      ],
      ['goals-add', target, 'top', 'Press the add button at the bottom right, then Add goal.'],
      ['loans-add', target, 'top', 'Press the add button at the bottom right, then Add loan.'],
      ['bills-add', target, 'top', 'Press the add button at the bottom right, then Add bill.'],
      [
        'categories-add',
        target,
        'top',
        'Press the add button at the bottom right, then Add category.',
      ],
      [
        'retirement-add',
        target,
        'top',
        'Press the add button at the bottom right, then Add retirement goal.',
      ],
    ])
  })

  it('keeps their pages, and the anchor they have their titles by', () => {
    for (const s of steps.filter((s) => HEADER_ADD_ANCHORS.includes(anchorOf(s.targetSelector)))) {
      const shown = addButtonStep(s)
      expect(s.anchor).toBe(anchorOf(s.targetSelector))
      expect([shown.anchor, shown.requiredPage]).toEqual([s.anchor, s.requiredPage])
    }
  })

  it('leaves every other step as it is', () => {
    const others = steps.filter((s) => !HEADER_ADD_ANCHORS.includes(anchorOf(s.targetSelector)))
    expect(others.length).toBe(steps.length - HEADER_ADD_ANCHORS.length)
    for (const s of others) expect(addButtonStep(s)).toBe(s)
  })
})
