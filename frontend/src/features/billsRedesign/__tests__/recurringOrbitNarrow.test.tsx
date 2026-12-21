/**
 * The Recurring Orbit on a phone. Drawn as a 680-unit picture scaled to a 336 px card, its 18
 * labels were 5.9 px. Below ORBIT_NARROW_BELOW it draws the ring alone, cropped to the satellites'
 * reach so a unit is about a pixel, and leaves the names to the chips under it. Measured in
 * Chromium at 390 px: 7 labels, the smallest 12 px, none overlapping. Invented bills.
 */
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clusterRecurringItems } from '../clusterRecurringItems'
import RecurringOrbit from '../RecurringOrbit'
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
  it('on a phone draws the ring alone, cropped so its labels are about a pixel a unit', () => {
    const svg = mountAt(336)
    expect(svg.getAttribute('data-narrow')).toBe('true')
    expect(svg.getAttribute('viewBox')).toBe('172 62 336 336')
    expect(texts(svg)).not.toContain('Housing')
    expect(svg.querySelector('[data-test-id="orbit-core-sub"]')).toBeNull()
    // The chips under it name each cluster and its amount.
    expect(host.querySelector('[data-test-id="orbit-cluster-chips"]')?.textContent).toContain(
      'Housing'
    )
  })

  it('on a wider card keeps the whole drawing and its labels', () => {
    const svg = mountAt(600)
    expect(svg.getAttribute('data-narrow')).toBeNull()
    expect(svg.getAttribute('viewBox')).toBe('0 0 680 460')
    expect(texts(svg)).toContain('Housing')
  })
})
