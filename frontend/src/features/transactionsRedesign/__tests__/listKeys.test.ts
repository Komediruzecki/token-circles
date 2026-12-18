/**
 * Where an arrow key goes on the phone list (listKeys.ts): read from the list's items, so a day
 * header is stepped over and a stretch let go is waited for, not taken for the list's top.
 */
import { describe, expect, it } from 'vitest'
import { stepTarget } from '../listKeys'

const items = [
  { key: 'g:1', kind: 'gap' },
  { key: 'h:2026-11-28', kind: 'day' },
  { key: 'r:1', kind: 'row' },
  { key: 'r:2', kind: 'row' },
  { key: 'h:2026-11-27', kind: 'day' },
  { key: 'r:3', kind: 'row' },
]

describe('a step on the phone list', () => {
  it('steps over a day header to the next row', () => {
    expect(stepTarget(items, 'r:2', 1)).toEqual({ kind: 'row', index: 5, key: 'r:3' })
    expect(stepTarget(items, 'r:3', -1)).toEqual({ kind: 'row', index: 3, key: 'r:2' })
  })

  it('waits for a stretch let go above the first loaded row, instead of leaving the list', () => {
    expect(stepTarget(items, 'r:1', -1)).toEqual({ kind: 'gap', index: 0 })
  })

  it('finds nothing past the last row, or before the first when nothing was let go', () => {
    expect(stepTarget(items, 'r:3', 1)).toEqual({ kind: 'none' })
    expect(stepTarget(items.slice(1), 'r:1', -1)).toEqual({ kind: 'none' })
  })
})
