/**
 * What sits behind the open fan (orbitAddGeometry.ts, ORBIT_ADD.backdrop): the even dimming, and
 * with soft focus a layer over it that blurs the page round the fan. One line picks between them;
 * how each looks is measured in the browser (tests/redesign/orbit-add-backdrop.spec.ts).
 */
import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerPageAdds } from '../../../core/pageAddsRegistry'
import { OrbitAdd } from '../OrbitAdd'
import type * as Geometry from '../orbitAddGeometry'
import type { OrbitAddBackdrop } from '../orbitAddGeometry'

const picked = vi.hoisted(() => ({ backdrop: 'soft-focus' as OrbitAddBackdrop }))
vi.mock('../orbitAddGeometry', async (importOriginal) => {
  const original = await importOriginal<typeof Geometry>()
  return {
    ...original,
    ORBIT_ADD: new Proxy(original.ORBIT_ADD, {
      get: (target, key, receiver) =>
        key === 'backdrop' ? picked.backdrop : Reflect.get(target, key, receiver),
    }),
  }
})

let host: HTMLDivElement | null = null
let unmount: (() => void) | null = null
let unregister: (() => void) | null = null

beforeEach(() => {
  unregister = registerPageAdds('bills', { bill: () => {}, subscription: () => {} })
})

afterEach(() => {
  unmount?.()
  host?.remove()
  unregister?.()
  unmount = null
  host = null
  picked.backdrop = 'soft-focus'
})

function openFan() {
  const [page] = createSignal('bills' as const)
  host = document.createElement('div')
  document.body.appendChild(host)
  unmount = render(() => <OrbitAdd page={page} onAddTransaction={() => {}} />, host)
  document
    .querySelector('[data-test-id="orbit-add-btn"]')!
    .dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-test-id="${id}"]`)

describe('behind the open fan', () => {
  it('with soft focus, dims the page and lays the soft focus over the dimming, under the chips', () => {
    openFan()
    const scrim = byTestId('orbit-add-scrim')!
    const soft = byTestId('orbit-add-soft-focus')!
    expect(scrim).not.toBeNull()
    expect(soft).not.toBeNull()
    expect(soft.getAttribute('aria-hidden')).toBe('true')
    // After the dimming, before the menu: drawn over the one and under the other.
    expect(scrim.compareDocumentPosition(soft) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const menu = byTestId('orbit-add-menu')!
    expect(soft.compareDocumentPosition(menu) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // Its reach and mask, from the fan's box.
    const fan = byTestId('orbit-add-fan')!
    expect(fan.style.getPropertyValue('--fx')).toMatch(/^\d+px$/)
    expect(fan.style.getPropertyValue('--fy')).toMatch(/^\d+px$/)
    expect(fan.style.getPropertyValue('--oa-focus-stops')).toContain('rgba(0, 0, 0, 1.0000) 0.00%')
    expect(fan.style.getPropertyValue('--oa-focus-stops')).toContain(
      'rgba(0, 0, 0, 0.0000) 100.00%'
    )
  })

  it('with the dimming alone, dims the page and draws no soft focus', () => {
    picked.backdrop = 'dim'
    openFan()
    expect(byTestId('orbit-add-scrim')).not.toBeNull()
    expect(byTestId('orbit-add-soft-focus')).toBeNull()
  })
})
