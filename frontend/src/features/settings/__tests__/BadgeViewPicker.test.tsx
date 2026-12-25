/**
 * Settings, Appearance, Badges: Special or Classic, with real badges beside it, and the choice drawn
 * at once on every badge on the page.
 */
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it } from 'vitest'
import { FACE_SRC } from '../../../core/achievements/badgeMarks'
import { achievementById } from '../../../core/achievements/definitions'
import { badgeView, showBadges } from '../../../core/badgeView'
import BadgeCoin from '../../progress/BadgeCoin'
import BadgeViewPicker from '../BadgeViewPicker'

let host: HTMLDivElement
let dispose: (() => void) | undefined
afterEach(() => {
  dispose?.()
  host?.remove()
  showBadges('special')
  localStorage.clear()
})
const mount = () => {
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(
    () => (
      <>
        <BadgeViewPicker />
        <div data-test-id="elsewhere">
          <BadgeCoin id="a-year" earned small />
        </div>
      </>
    ),
    host
  )
  return host
}
const radios = (el: HTMLElement) => [...el.querySelectorAll<HTMLInputElement>('input[type=radio]')]

describe('the choice of badges', () => {
  it('is one named group of two, Special chosen first', () => {
    const el = mount()
    const group = el.querySelector('fieldset')!
    expect(group.querySelector('legend')!.textContent).toBe('Badges')
    expect(radios(el).map((r) => [r.parentElement!.textContent, r.name, r.checked])).toEqual([
      ['Special', 'badge-view', true],
      ['Classic', 'badge-view', false],
    ])
    // The app's own switcher, with its sliding plate.
    const track = radios(el)[0]!.parentElement!.parentElement!
    expect(track.className).toMatch(/tc-track/)
    expect(radios(el)[0]!.parentElement!.className).toMatch(/tc-segment/)
    expect(group.textContent).toBe('BadgesSpecialClassic')
  })

  it('shows real badges in the view chosen, and every other badge changes with them', () => {
    const el = mount()
    const samples = el.querySelectorAll('fieldset [role=img]')
    expect(samples.length).toBeGreaterThanOrEqual(3)
    // Named as the badges are, through the texts' layer (settingsAppearanceTexts.test.tsx).
    expect([...samples].map((s) => s.getAttribute('aria-label'))).toEqual(
      (['first-entry', 'saver-x3', 'a-year', 'ten-years'] as const).map(
        (id) => achievementById(id).name
      )
    )
    expect(el.querySelectorAll('img')).toHaveLength(0)

    radios(el)[1]!.click()
    expect(badgeView()).toBe('classic')
    expect(radios(el)[1]!.checked).toBe(true)
    expect(localStorage.getItem('finance-badges')).toBe('classic')
    expect(el.querySelectorAll('fieldset img')).toHaveLength(samples.length)
    const other = el.querySelector('[data-test-id="elsewhere"] img')
    expect(other?.getAttribute('src')).toBe(FACE_SRC.mastery)

    radios(el)[0]!.click()
    expect(badgeView()).toBe('special')
    expect(el.querySelectorAll('img')).toHaveLength(0)
  })
})
