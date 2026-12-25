import { describe, expect, it } from 'vitest'
import { THEMED } from '../../../__tests__/themeCss'
import { metalOf } from '../coinRoll'

describe('the coins of what is kept', () => {
  it.each(THEMED)('are a metal of the colour $id keeps for it', ({ tokens }) => {
    const metal = metalOf(tokens.get('--kept')!)
    expect(metal, 'a #rrggbb colour').not.toBeNull()
    const [shadow, body, lit] = metal!
    const hex = body.map((channel) => channel.toString(16).padStart(2, '0')).join('')
    expect(`#${hex}`).toBe(tokens.get('--kept')!.toLowerCase())
    for (const i of [0, 1, 2] as const) {
      expect(shadow[i]).toBeLessThan(body[i])
      expect(lit[i]).toBeGreaterThan(body[i])
      expect(lit[i]).toBeLessThanOrEqual(255)
    }
  })

  it('read with the spaces a stylesheet leaves round it, and nothing else', () => {
    expect(metalOf(' #5aa3fe ')?.[1]).toEqual([90, 163, 254])
    for (const other of ['', '#fff', 'azure', 'rgb(1, 2, 3)']) expect(metalOf(other)).toBeNull()
  })
})
