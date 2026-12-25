/**
 * Add transaction's keypad: a tapped digit's ring leaves the key and settles into the progress ring. It
 * is only ever on its way: nothing of it stays in the sheet, and a digit from the keyboard, a key that
 * changes nothing and reduced motion send none.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GuidedOrbit } from '../GuidedOrbit'
import styles from '../GuidedOrbit.module.css'
import type { QuickEntryList } from '../../core/quickEntryLists'
import type * as DividerMotion from '../dividerMotion'

const motion = vi.hoisted(() => ({ reduced: false }))
vi.mock('../dividerMotion', async (original) => ({
  ...(await original<typeof DividerMotion>()),
  reducedMotion: () => motion.reduced,
}))

function ready<T>(): QuickEntryList<T> {
  return {
    items: () => [],
    status: () => 'ready',
    profileId: () => 1,
    isCurrent: () => true,
    reload: vi.fn(),
  }
}

let host: HTMLDivElement
let dispose: () => void
let arrive: () => void
const animate = vi.fn(() => ({
  finished: new Promise<void>((resolve) => {
    arrive = resolve
  }),
}))

beforeEach(() => {
  motion.reduced = false
  animate.mockClear()
  Element.prototype.animate = animate as unknown as typeof Element.prototype.animate
  localStorage.setItem('currentProfileId', '1')
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(
    () => (
      <GuidedOrbit
        isOpen={() => true}
        onClose={() => {}}
        categories={ready()}
        accounts={ready()}
        onSave={() => {}}
      />
    ),
    host
  )
})

afterEach(() => {
  dispose()
  host.remove()
  localStorage.clear()
  Reflect.deleteProperty(Element.prototype, 'animate')
})

const rings = () => host.querySelectorAll(`.${styles.feed}`).length
/** A press on a key: `detail` is 1 from a finger or a mouse, 0 from the keyboard. */
const press = (name: string, detail = 1) =>
  host
    .querySelector(`button[aria-label="${name}"]`)!
    .dispatchEvent(new MouseEvent('click', { bubbles: true, detail }))

describe('a digit on the keypad', () => {
  it('sends its ring to the progress ring, and nothing of it stays', async () => {
    press('7')
    expect(rings()).toBe(1)
    arrive()
    await vi.waitFor(() => {
      expect(rings()).toBe(0)
    })
  })

  it('sends none from the keyboard, for a key that changes nothing, or for Delete', () => {
    press('7', 0)
    expect(rings()).toBe(0)
    press('.')
    press('.')
    press('Delete')
    expect(animate).toHaveBeenCalledTimes(1)
  })

  it('sends none with reduced motion', () => {
    motion.reduced = true
    press('7')
    expect(rings()).toBe(0)
  })
})
