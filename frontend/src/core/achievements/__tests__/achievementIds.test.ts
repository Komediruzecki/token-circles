/**
 * The badge store's records check and order themselves by ACHIEVEMENT_IDS (ids.ts), kept apart from
 * the definitions so the entry chunk holds no badge's words: the two lists must not drift.
 */
import { describe, expect, it } from 'vitest'
import { ACHIEVEMENTS } from '../definitions'
import { ACHIEVEMENT_IDS } from '../ids'

describe('ACHIEVEMENT_IDS', () => {
  it('lists every badge, in the order ACHIEVEMENTS lists them', () => {
    expect(ACHIEVEMENT_IDS).toEqual(ACHIEVEMENTS.map((a) => a.id))
  })
})
