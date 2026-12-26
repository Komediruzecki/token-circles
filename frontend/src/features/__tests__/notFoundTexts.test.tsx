/** Page not found in words: each text in English, and no plain word left in the test language. */
import { describe, expect, it } from 'vitest'
import { draw, noPlainWordIsLeft, play, setTheStage, words } from '../../__tests__/scenes'
import NotFound from '../NotFound'
import type { Scene } from '../../__tests__/scenes'

const SCENES: readonly Scene[] = [['an address without a page', {}, () => draw(() => <NotFound />)]]

setTheStage({ now: new Date(2026, 11, 13, 12) })

describe('in English', () => {
  it('says what happened, and the two ways on', async () => {
    await play(SCENES, 'an address without a page')
    expect(words()).toMatchInlineSnapshot(`
      [
        "404",
        "44",
        "Page not found",
        "The page you're looking for has drifted out of orbit.",
        "Back to Dashboard",
        "Go back",
      ]
    `)
  })
})

noPlainWordIsLeft(SCENES, [])
