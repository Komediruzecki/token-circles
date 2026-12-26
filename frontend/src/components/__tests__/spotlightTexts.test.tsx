/**
 * What the guided tours say: each step of each tour, on a page with entries and on one with none yet, the
 * line for a step that has nothing to point at, and the buttons. In English, and with no plain word left in
 * the test language. How a tour finds its place and goes on is held by the other spotlight tests.
 */
import { describe, expect, it } from 'vitest'
import {
  draw,
  holdTime,
  keep,
  later,
  noPlainWordIsLeft,
  one,
  play,
  setTheStage,
  settle,
  strike,
  words,
} from '../../__tests__/scenes'
import {
  endSpotlight,
  nextSpotlightStep,
  SPOTLIGHT_TOURS,
  spotlightActive,
  spotlightStep,
  startTour,
  tourSteps,
} from '../../core/spotlightStore'
import Spotlight from '../Spotlight'
import type { Scene } from '../../__tests__/scenes'

const CARD = '[data-tour-card]'
/** What each step said, in English. */
let steps: string[][] = []

/** Takes a tour to its last step, past every anchor it points at, drawn with entries or `empty`. */
const walk = async (id: string, empty: boolean) => {
  endSpotlight()
  steps = []
  Element.prototype.scrollIntoView = () => {}
  startTour(id)
  await draw(() => (
    <>
      {tourSteps().map((step) => {
        const anchor = document.createElement('div')
        anchor.dataset.tour = /"(.+)"/.exec(step.targetSelector)![1]
        if (empty) anchor.dataset.tourEmpty = 'true'
        return anchor
      })}
      <Spotlight />
    </>
  ))
  for (;;) {
    await settle()
    // A tour ends by itself where its last step has nothing to show.
    if (!spotlightActive()) return
    // The buttons are the same at every step but the last.
    steps.push(words(one(CARD)).slice(0, 3))
    if (spotlightStep() === tourSteps().length - 1) return
    keep(CARD)()
    nextSpotlightStep()
  }
}

const tours = SPOTLIGHT_TOURS.map(({ id }) => id)
const SCENES: readonly Scene[] = [
  ...tours.map((id): Scene => [id, {}, () => walk(id, false)]),
  ...tours.map((id): Scene => [`${id}, with nothing there yet`, {}, () => walk(id, true)]),
  [
    'a step with nothing to point at',
    {},
    async () => {
      endSpotlight()
      holdTime()
      startTour('loans')
      await draw(() => <Spotlight />)
      await later(7000)
    },
  ],
]

setTheStage({ now: new Date(2026, 11, 13, 12) })

describe('in English', () => {
  it.each(tours)('what the tour of %s says', async (id) => {
    await play(SCENES, id)
    const filled = steps
    strike()
    await play(SCENES, `${id}, with nothing there yet`)
    const said = (step: string[]) => step[2]
    expect({
      filled,
      nothingYet: steps.map(said).filter((text, at) => text !== said(filled[at]!)),
    }).toMatchSnapshot()
  })
  it('the buttons, and a step with nothing to point at', async () => {
    await play(SCENES, 'loans')
    const last = words(one(CARD))
    strike()
    await play(SCENES, 'a step with nothing to point at')
    expect({ last, notHere: words(one(CARD)) }).toMatchSnapshot()
  })
})

noPlainWordIsLeft(SCENES, [])
