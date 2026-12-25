// @vitest-environment jsdom
/**
 * A switch that is on is the logo's mark, drawn from the logo's own numbers: the owner may change the
 * logo, and no switch may keep the old one. Here the mark is another one.
 */
import { render } from 'solid-js/web'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../Logo', () => ({
  MARK: {
    orbit: 40,
    ring: { r: 30, stroke: 3, dash: '100 20', turn: 0 },
    core: 20,
    satellite: { x: 0, y: 36, r: 9 },
  },
}))

const { default: SwitchFace } = await import('../SwitchFace')

describe('a switch and the logo', () => {
  it('has the core, the satellite and the gap of whatever the logo is', () => {
    const host = document.createElement('div')
    const dispose = render(() => <SwitchFace on />, host)
    const [ring, core, satellite] = [...host.querySelectorAll('circle')]
    const of = (circle: Element, name: string) => Number(circle.getAttribute(name))
    // The new mark's satellite is right under its centre, and its core fills two thirds of its ring.
    expect(of(satellite, 'cx')).toBeCloseTo(0, 1)
    expect(of(satellite, 'cy')).toBeGreaterThan(of(ring, 'r') * 0.9)
    expect(of(core, 'r') / of(ring, 'r')).toBeCloseTo(20 / 30, 0)
    // The ring starts past the satellite, so its gap lies round it.
    expect(parseFloat(ring.style.getPropertyValue('--turned'))).toBeCloseTo(360 + 90 + 28, 0)
    dispose()
  })
})
