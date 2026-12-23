/**
 * The recurring orbit is drawn at its own width from the first paint. It read the width as it was
 * made, before it was in the page, so a phone got the wide drawing first and the narrow one a frame
 * later, and the chips under it jumped.
 */
import { render } from 'solid-js/web'
import { afterEach, expect, it, vi } from 'vitest'
import { clusterRecurringItems } from '../clusterRecurringItems'
import RecurringOrbit from '../RecurringOrbit'
import type { RecurringRecord } from '../clusterRecurringItems'

const RENT = {
  id: 7,
  name: 'Example rent',
  amount: 400,
  due_date: '2026-12-28',
  category_id: 1,
  category_name: 'Housing',
  frequency: 'monthly',
  paid: false,
  autopay: false,
  profile_id: 1,
  type: 'bill',
  is_active: 1,
} as unknown as RecurringRecord

let host: HTMLDivElement
let dispose: (() => void) | undefined

afterEach(() => {
  dispose?.()
  host.remove()
  vi.restoreAllMocks()
})

for (const [width, narrow] of [
  [326, true],
  [640, false],
] as const) {
  it(`at ${width} px is ${narrow ? 'cropped to the ring' : 'drawn whole'} before anything paints`, () => {
    // Layout as a browser gives it: nothing outside the page has a width.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      return { width: this.isConnected ? width : 0 } as DOMRect
    })
    host = document.createElement('div')
    document.body.append(host)
    dispose = render(
      () => (
        <RecurringOrbit
          model={clusterRecurringItems([RENT], '2026-12-23')}
          lockedClusterId={null}
          onLockCluster={() => {}}
          onOpenItem={() => {}}
          onShowAllInList={() => {}}
          today="2026-12-23"
        />
      ),
      host
    )
    expect(host.querySelector('svg')!.hasAttribute('data-narrow')).toBe(narrow)
  })
}
