/**
 * What became of money, in every theme: --kept and --spent as marks at 3:1 (WCAG 1.4.11), their
 * text at 4.5:1 (1.4.3), on every ground Progress, Car Costs and Gross to Net are drawn on: the
 * page, a sheet and what floats over either.
 *
 * The two lie side by side: rings on Progress, coins on Gross to Net. So the first is a cool colour
 * and the second a warm one in every theme, far enough apart for colour-blind eyes too.
 */
import { describe, expect, it } from 'vitest'
import { apart, contrast, paint, seenBy, THEMED } from './themeCss'

const GROUNDS = ['--bg', '--card-bg', '--surface-floating']

describe.each(THEMED)('the marks of money in $id', ({ tokens }) => {
  const weak = (names: string[], least: number) =>
    names.flatMap((name) =>
      GROUNDS.map((ground) => [name, ground, contrast(tokens, name, ground)] as const)
        .filter(([, , ratio]) => ratio < least)
        .map(([n, ground, ratio]) => `${n} on ${ground}: ${ratio.toFixed(2)}`)
    )

  it('are seen at 3:1 or more', () => {
    expect(weak(['--kept', '--spent'], 3)).toEqual([])
  })

  it('are cool for kept and warm for spent, and told apart by every eye', () => {
    const [kept, spent] = ['--kept', '--spent'].map((name) => paint(`var(${name})`, tokens)!)
    // Warm: more red than blue. Cool: no redder than it is blue or green.
    expect(spent[0]).toBeGreaterThan(spent[2] + 60)
    expect(kept[0]).toBeLessThan(Math.max(kept[1], kept[2]))
    expect(apart(kept, spent)).toBeGreaterThan(12)
    for (const eyes of ['deutan', 'protan'] as const)
      expect(apart(seenBy(eyes, kept), seenBy(eyes, spent)), eyes).toBeGreaterThan(8)
  })

  it('stay the pair where the circles and the seal draw them', () => {
    const same = (one: string, two: string) => {
      expect(paint(`var(${one})`, tokens), one).toEqual(paint(`var(${two})`, tokens))
    }
    same('--circle-now', '--spent')
    same('--seal-band', '--kept')
    same('--seal-copper', '--spent')
  })

  it('read as text at 4.5:1 or more', () => {
    expect(
      weak(['--kept-text', '--spent-text', '--danger-text', '--text', '--text-secondary'], 4.5)
    ).toEqual([])
  })
})
