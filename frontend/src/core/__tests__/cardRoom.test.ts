import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { keepRoom, keptRoom } from '../cardRoom'

const KEY = 'dashboard_next_step_room'

beforeEach(() => {
  localStorage.removeItem(KEY)
  vi.stubGlobal('innerWidth', 834)
})
afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.removeItem(KEY)
})

describe("a card's room", () => {
  it('is not known before a card was drawn', () => {
    expect(keptRoom('next_step')).toBeNull()
  })

  it('is the height the card had', () => {
    keepRoom('next_step', 312)
    expect(keptRoom('next_step')).toBe(312)
  })

  it('is not known in a window of another width, where the words wrap differently', () => {
    keepRoom('next_step', 312)
    vi.stubGlobal('innerWidth', 1194)
    expect(keptRoom('next_step')).toBeNull()
  })

  it("is each card's own", () => {
    keepRoom('next_step', 312)
    expect(keptRoom('summary')).toBeNull()
  })

  it('is none at any width where no card stood', () => {
    keepRoom('next_step', 0)
    vi.stubGlobal('innerWidth', 1194)
    expect(keptRoom('next_step')).toBe(0)
  })

  it.each(['{not json', '"275"', '{"width":834}', '{"width":834,"height":-4}', '[]'])(
    'is not known from a value it did not write: %s',
    (value) => {
      localStorage.setItem(KEY, value)
      expect(keptRoom('next_step')).toBeNull()
    }
  )
})
