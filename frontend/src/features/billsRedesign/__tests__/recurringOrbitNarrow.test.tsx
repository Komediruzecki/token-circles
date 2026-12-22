/**
 * The Recurring Orbit on a phone. Drawn as a 680-unit picture scaled to a 336 px card, its 18
 * labels were 5.9 px. Below ORBIT_NARROW_BELOW it is cropped to the satellites' reach, so a unit is
 * about a pixel, and writes each cluster's name under its disc. (For a day it left the names out,
 * and a disc could only be told by the colour of a chip under the orbit.) Invented bills.
 */
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clusterRecurringItems } from '../clusterRecurringItems'
import RecurringOrbit, {
  clusterPos,
  NARROW_HALF,
  narrowNameAt,
  ORBIT_CORE_R,
  ORBIT_CX,
  ORBIT_CY,
} from '../RecurringOrbit'
import type { RecurringRecord } from '../clusterRecurringItems'

const bill = (id: number, name: string, amount: number, category: string): RecurringRecord => ({
  id,
  name,
  amount,
  due_date: '2026-12-20',
  frequency: 'monthly',
  paid: false,
  autopay: false,
  profile_id: 1,
  category_name: category,
  is_active: 1,
})

const MODEL = clusterRecurringItems(
  [
    bill(1, 'Sample Lettings', 900, 'Housing'),
    bill(2, 'Sample Power', 80, 'Utilities'),
    bill(3, 'Sample Stream', 9, 'Subscriptions'),
  ],
  '2026-12-10'
)

let dispose: (() => void) | undefined
let host: HTMLDivElement

afterEach(() => {
  dispose?.()
  host?.remove()
  vi.restoreAllMocks()
})

function mountAt(width: number): SVGSVGElement {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    width,
    height: 300,
    top: 0,
    left: 0,
    right: width,
    bottom: 300,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect)
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(
    () => (
      <RecurringOrbit
        model={MODEL}
        lockedClusterId={null}
        onLockCluster={() => {}}
        onOpenItem={() => {}}
        today="2026-12-10"
      />
    ),
    host
  )
  return host.querySelector<SVGSVGElement>('[data-test-id="recurring-orbit-svg"]')!
}

const texts = (svg: SVGSVGElement) =>
  Array.from(svg.querySelectorAll('text')).map((t) => t.textContent?.trim())

describe('the Recurring Orbit', () => {
  it('on a phone is cropped to about a pixel a unit and names every cluster', () => {
    const svg = mountAt(336)
    expect(svg.getAttribute('data-narrow')).toBe('true')
    expect(svg.getAttribute('viewBox')).toBe('172 62 336 336')
    for (const name of ['Housing', 'Utilities', 'Subscriptions'])
      expect(texts(svg), name).toContain(name)
    // The year's cost, alone: with the count of items in front of it the line ran over the ring.
    expect(svg.querySelector('[data-test-id="orbit-core-sub"]')?.textContent).toMatch(
      /^\S*11[.,]868\S*\/yr$/
    )
  })

  it("sets the core's own label close enough to keep clear of the ring", () => {
    const label = mountAt(336).querySelector('[data-test-id="orbit-core-label"]')!
    expect(label.textContent).toBe('MONTHLY PACE')
    expect(label.getAttribute('class')).toContain('orbitCoreLabelLong')
  })

  // Five clusters is the most the orbit draws. Each name stays inside the crop, off the core ring,
  // off its own disc and off the other names, for the longest name it writes (14 letters).
  it.each([1, 2, 3, 4, 5])('finds room for the names of %i clusters', (count) => {
    const discs = Array.from({ length: count }, (_, i) => {
      const angle = -90 + (i * 360) / count
      return { angle, pos: clusterPos(angle), r: 29 }
    })
    const boxes = discs.map(({ angle, r }) => {
      const at = narrowNameAt(angle, r, 'Transportation')
      return {
        left: at.x - at.half,
        right: at.x + at.half,
        top: at.y - 10,
        bottom: at.y + 3,
      }
    })
    const gapTo = (box: (typeof boxes)[number], x: number, y: number) =>
      Math.hypot(
        x - Math.max(box.left, Math.min(x, box.right)),
        y - Math.max(box.top, Math.min(y, box.bottom))
      )
    boxes.forEach((box, i) => {
      expect(box.left, 'inside the crop').toBeGreaterThanOrEqual(ORBIT_CX - NARROW_HALF)
      expect(box.right, 'inside the crop').toBeLessThanOrEqual(ORBIT_CX + NARROW_HALF)
      expect(box.top, 'inside the crop').toBeGreaterThanOrEqual(ORBIT_CY - NARROW_HALF)
      expect(box.bottom, 'inside the crop').toBeLessThanOrEqual(ORBIT_CY + NARROW_HALF)
      expect(gapTo(box, ORBIT_CX, ORBIT_CY), 'off the core ring').toBeGreaterThan(ORBIT_CORE_R)
      discs.forEach(({ pos, r }) => {
        expect(gapTo(box, pos.x, pos.y), 'off the discs').toBeGreaterThan(r)
      })
      boxes.slice(i + 1).forEach((other) => {
        const apart =
          box.right <= other.left ||
          other.right <= box.left ||
          box.bottom <= other.top ||
          other.bottom <= box.top
        expect(apart, 'off the other names').toBe(true)
      })
    })
  })

  it('on a wider card keeps the whole drawing and its labels', () => {
    const svg = mountAt(600)
    expect(svg.getAttribute('data-narrow')).toBeNull()
    expect(svg.getAttribute('viewBox')).toBe('0 0 680 460')
    expect(texts(svg)).toContain('Housing')
  })
})
