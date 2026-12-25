import { render } from 'solid-js/web'
import { afterEach, describe, expect, it } from 'vitest'
import { FACE_SRC, MARK_SIZE } from '../../core/achievements/badgeMarks'
import { ACHIEVEMENTS } from '../../core/achievements/definitions'
import { showBadges } from '../../core/badgeView'
import BadgeCoin from '../../features/progress/BadgeCoin'
import { BADGE_GLYPHS, GLYPH_OFFSET } from '../badgeGlyphs'
import BadgeMedallion from '../BadgeMedallion'
import type { JSX } from 'solid-js'
import type { AchievementId } from '../../core/achievements/definitions'

let host: HTMLDivElement
let dispose: (() => void) | undefined
afterEach(() => {
  dispose?.()
  host?.remove()
  showBadges('special')
})
const mount = (el: () => JSX.Element): HTMLDivElement => {
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(el, host)
  return host
}
const unmount = () => {
  dispose?.()
  host.remove()
}

/** Every badge, earned and not, at every size it is drawn at, in BadgeMedallion and BadgeCoin. */
const everyBadge = () => (
  <>
    {ACHIEVEMENTS.map((a) => (
      <>
        <BadgeMedallion id={a.id} size={26} />
        <BadgeMedallion id={a.id} size={48} />
        <BadgeMedallion id={a.id} size={96} lit={false} />
        <BadgeCoin id={a.id} earned />
        <BadgeCoin id={a.id} earned={false} small />
      </>
    ))}
  </>
)

describe('BadgeMedallion', () => {
  it('places the glyph by its measured ink, not by its box', () => {
    // clean-sweep's sparkles sit low and to the left in their box, so the mark is moved back to the
    // middle of the badge. The numbers come from scripts/measure-badge-glyphs.
    const [dx, dy] = GLYPH_OFFSET['clean-sweep']!
    const markup = (id: AchievementId) => mount(() => <BadgeMedallion id={id} />).innerHTML
    expect(markup('clean-sweep')).toContain(`translate(${dx - 24} ${dy - 24})`)
    unmount()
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
    expect(el.querySelector('svg > circle')).not.toBeNull()
    unmount()
    const earned = mount(() => <BadgeMedallion id="first-entry" />).firstElementChild as HTMLElement
    expect(earned.dataset.lit).toBe('true')
    expect(earned.querySelector('.tc-seal')).not.toBeNull()
    expect(earned.querySelector('svg > circle')).toBeNull()
  })

  it('is a seal with its glyph on it, as on Progress', () => {
    for (const id of ['a-year', 'perfect-year'] as const) {
      const el = mount(() => <BadgeMedallion id={id} />)
      expect(el.querySelector('.tc-seal'), id).not.toBeNull()
      expect(el.querySelector('img'), id).toBeNull()
      expect(el.querySelector('svg')!.innerHTML, id).toContain(BADGE_GLYPHS[id].slice(0, 24))
      unmount()
    }
  })

  it('draws its glyph at half the seal or more, so a 48 px one can be read', () => {
    const SEAL = 270
    expect((MARK_SIZE.tiny.glyph * 48) / SEAL).toBeGreaterThanOrEqual(0.5)
    expect(MARK_SIZE.inline.glyph).toBeGreaterThan(MARK_SIZE.tiny.glyph)
  })
})

describe('every badge', () => {
  it('draws no number and no text, in either view', () => {
    for (const view of ['special', 'classic'] as const) {
      showBadges(view)
      const el = mount(everyBadge)
      expect(el.querySelectorAll('svg').length, view).toBe(ACHIEVEMENTS.length * 5)
      expect(el.querySelector('text, tspan, foreignObject'), view).toBeNull()
      expect(el.textContent, view).toBe('')
      unmount()
    }
  })

  it('in the special view is a plain seal, and asks for no glass', () => {
    const el = mount(everyBadge)
    expect(el.querySelectorAll('img')).toHaveLength(0)
    expect(el.querySelectorAll('.tc-seal')).toHaveLength(ACHIEVEMENTS.length * 3)
  })

  it("in the classic view wears its own band's glass once earned, and the empty ring before", () => {
    showBadges('classic')
    for (const a of ACHIEVEMENTS) {
      const el = mount(() => (
        <>
          <BadgeMedallion id={a.id} />
          <BadgeCoin id={a.id} earned />
          <BadgeMedallion id={a.id} lit={false} />
          <BadgeCoin id={a.id} earned={false} small />
        </>
      ))
      const [medal, coin, ringed, empty] = [...el.children] as HTMLElement[]
      for (const earned of [medal!, coin!]) {
        expect(earned.querySelector('img')?.getAttribute('src'), a.id).toBe(FACE_SRC[a.band])
        expect(earned.querySelector('.tc-seal'), a.id).toBeNull()
        expect(earned.dataset.view).toBe('classic')
      }
      for (const notYet of [ringed!, empty!]) {
        expect(notYet.querySelector('img'), a.id).toBeNull()
        expect(notYet.querySelector('svg > circle'), a.id).not.toBeNull()
      }
      unmount()
    }
  })

  it('changes view on the page at once, in both kinds, when another is chosen', () => {
    const el = mount(() => (
      <>
        <BadgeMedallion id="first-budget" />
        <BadgeCoin id="ten-years" earned />
      </>
    ))
    expect(el.querySelectorAll('img')).toHaveLength(0)
    showBadges('classic')
    expect([...el.querySelectorAll('img')].map((img) => img.getAttribute('src'))).toEqual([
      FACE_SRC.beginnings,
      FACE_SRC.legacy,
    ])
    showBadges('special')
    expect(el.querySelectorAll('img')).toHaveLength(0)
    expect(el.querySelectorAll('.tc-seal')).toHaveLength(2)
  })
})
