import { render } from 'solid-js/web'
import { afterEach, describe, expect, it } from 'vitest'
import { MARK, MARK_SIZE } from '../../core/achievements/badgeMarks'
import { ACHIEVEMENTS } from '../../core/achievements/definitions'
import { BADGE_GLYPHS, GLYPH_OFFSET } from '../badgeGlyphs'
import BadgeMedallion from '../BadgeMedallion'
import type { JSX } from 'solid-js'
import type { AchievementId } from '../../core/achievements/definitions'

let host: HTMLDivElement
let dispose: (() => void) | undefined
afterEach(() => {
  dispose?.()
  host?.remove()
})
const mount = (el: () => JSX.Element): HTMLDivElement => {
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(el, host)
  return host
}

describe('BadgeMedallion', () => {
  it('has a glyph for every badge', () => {
    for (const a of ACHIEVEMENTS) expect(BADGE_GLYPHS[a.id], a.id).toMatch(/<(path|circle|rect)/)
  })
  it('only carries centring offsets for badges that exist', () => {
    // A typo'd key here is silent: the lookup misses and the glyph quietly renders off centre.
    const ids = new Set(ACHIEVEMENTS.map((a) => a.id))
    for (const id of Object.keys(GLYPH_OFFSET)) expect(ids.has(id as never), id).toBe(true)
  })
  it('places the glyph by its measured ink, not by its box', () => {
    // clean-sweep's sparkles sit low and to the left in their box, so the mark is moved back to the
    // middle of the badge. The numbers come from scripts/measure-badge-glyphs.
    const [dx, dy] = GLYPH_OFFSET['clean-sweep']!
    const markup = (id: AchievementId) => mount(() => <BadgeMedallion id={id} />).innerHTML
    expect(markup('clean-sweep')).toContain(`translate(${dx - 24} ${dy - 24})`)
    dispose?.()
    host.remove()
    // A glyph with no entry is drawn on the box centre, unshifted.
    expect(GLYPH_OFFSET['perfect-year']).toBeUndefined()
    expect(markup('perfect-year')).toContain('translate(-24 -24)')
  })
  it('takes its size, and says when it is not earned yet', () => {
    const el = mount(() => <BadgeMedallion id="a-year" size={96} lit={false} />)
      .firstElementChild as HTMLElement
    expect(el.dataset.lit).toBe('false')
    expect(el.style.getPropertyValue('--size')).toBe('96px')
    // An empty ring round its mark, in the colour of the words beside it: a white mark at a third of its
    // strength was 1.1:1 on paper.
    expect(el.querySelector('.tc-seal')).toBeNull()
    expect(el.querySelector('circle')).not.toBeNull()
    expect(el.querySelector('text')!.textContent).toBe('12')
    dispose?.()
    host.remove()
    const earned = mount(() => <BadgeMedallion id="first-entry" />).firstElementChild as HTMLElement
    expect(earned.dataset.lit).toBe('true')
    expect(earned.querySelector('.tc-seal')).not.toBeNull()
    expect(earned.querySelector('circle')).toBeNull()
  })
  it('is a seal with its number or its glyph on it, as on Progress', () => {
    const seen = (id: AchievementId) => {
      const el = mount(() => <BadgeMedallion id={id} />)
      const parts = {
        seal: el.querySelector('.tc-seal') !== null,
        picture: el.querySelector('img') !== null,
        number: el.querySelector('text')?.textContent ?? null,
        glyph: el.querySelector('svg')!.innerHTML.includes(BADGE_GLYPHS[id].slice(0, 12)),
      }
      dispose?.()
      host.remove()
      return parts
    }
    expect(seen('a-year')).toEqual({ seal: true, picture: false, number: '12', glyph: false })
    expect(seen('perfect-year')).toEqual({ seal: true, picture: false, number: null, glyph: true })
  })
  it('shows its glyph beside a line of text, where a number would be under 12 px', () => {
    const el = mount(() => <BadgeMedallion id="a-year" size={26} />)
    expect(el.querySelector('text')).toBeNull()
    expect(el.querySelector('svg')!.innerHTML).toContain(BADGE_GLYPHS['a-year'].slice(0, 12))
  })
  it('draws its mark at half the seal or more, so a 48 px one can be read', () => {
    const SEAL = 270
    expect((MARK_SIZE.tiny.glyph * 48) / SEAL).toBeGreaterThanOrEqual(0.5)
    for (const mark of Object.values(MARK)) {
      const width = MARK_SIZE.tiny.number[mark.length]! * 0.58 * mark.length
      expect(width / SEAL, mark).toBeLessThan(0.7)
    }
    expect(MARK_SIZE.tiny.number[2]).toBeGreaterThan(MARK_SIZE.small.number[2])
  })
})
