/**
 * The Retirement chart names each lifestyle in its own colour (--chart-lifestyle-1 to -4), as text
 * on the card. Text needs 4.5:1 (WCAG 1.4.3), on the card and on the secondary ground. Each colour
 * must also stay distinct from the projection line it is drawn beside, which takes --primary.
 */
import { describe, expect, it } from 'vitest'
import { contrast, THEMED } from './themeCss'

describe.each(THEMED)('lifestyle colours on the Retirement chart in $id', ({ tokens }) => {
  const names = [1, 2, 3, 4].map((n) => `--chart-lifestyle-${n}`)

  it.each(names)('%s reads as text on the card and on the secondary ground', (name) => {
    expect(contrast(tokens, name, '--card-bg')).toBeGreaterThanOrEqual(4.5)
    expect(contrast(tokens, name, '--bg-secondary')).toBeGreaterThanOrEqual(4.5)
  })

  it("are four different colours, none of them the line's", () => {
    const values = names.map((name) => tokens.get(name)?.toLowerCase())
    expect(new Set(values).size).toBe(4)
    expect(values).not.toContain(tokens.get('--primary')?.toLowerCase())
  })
})
