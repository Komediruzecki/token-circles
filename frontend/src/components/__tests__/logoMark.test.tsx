// @vitest-environment jsdom
/**
 * Two LogoMarks on one page may never share a gradient id: if the first mark sits inside a hidden
 * element (such as the shut phone drawer), a shared id leaves every later mark's rings and core
 * unpainted.
 */
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it } from 'vitest'
import { LogoMark } from '../Logo'

let host: HTMLDivElement | undefined
let dispose: (() => void) | undefined

afterEach(() => {
  dispose?.()
  dispose = undefined
  host?.remove()
  host = undefined
})

describe('LogoMark', () => {
  it('gives each instance its own gradient id so two logos on one page never collide', () => {
    host = document.createElement('div')
    document.body.appendChild(host)
    dispose = render(
      () => (
        <>
          <LogoMark size={28} />
          <LogoMark size={32} />
        </>
      ),
      host
    )

    const svgs = [...host.querySelectorAll('svg')]
    expect(svgs).toHaveLength(2)

    const ids = svgs.map((svg) => svg.querySelector('linearGradient')?.getAttribute('id'))
    expect(ids[0]).toBeTruthy()
    expect(ids[1]).toBeTruthy()
    expect(ids[0]).not.toBe(ids[1])

    svgs.forEach((svg, i) => {
      const expected = `url(#${ids[i]})`
      const refs = [...svg.querySelectorAll('[stroke^="url("], [fill^="url("]')].map(
        (el) => el.getAttribute('stroke') ?? el.getAttribute('fill')
      )
      expect(refs).toEqual([expected, expected, expected])
    })
  })
})
