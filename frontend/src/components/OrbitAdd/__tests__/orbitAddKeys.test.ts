/**
 * The keys of the open add fan (components/OrbitAdd/orbitAddKeys.ts). The chips run from the top
 * one round to "Add transaction" on the left.
 */
import { describe, expect, it } from 'vitest'
import { fanKey } from '../orbitAddKeys'

describe('fanKey', () => {
  it('moves toward Add transaction with Down or Left, and back with Up or Right', () => {
    expect(fanKey('ArrowDown', 0, 3)).toEqual({ kind: 'move', to: 1 })
    expect(fanKey('ArrowLeft', 1, 3)).toEqual({ kind: 'move', to: 2 })
    expect(fanKey('ArrowUp', 2, 3)).toEqual({ kind: 'move', to: 1 })
    expect(fanKey('ArrowRight', 1, 3)).toEqual({ kind: 'move', to: 0 })
  })

  it('does not wrap: an arrow at either end stays where it is', () => {
    expect(fanKey('ArrowDown', 2, 3)).toEqual({ kind: 'move', to: 2 })
    expect(fanKey('ArrowLeft', 1, 2)).toEqual({ kind: 'move', to: 1 })
    expect(fanKey('ArrowUp', 0, 3)).toEqual({ kind: 'move', to: 0 })
    expect(fanKey('ArrowRight', 0, 2)).toEqual({ kind: 'move', to: 0 })
  })

  it('jumps to the top chip with Home and to Add transaction with End', () => {
    expect(fanKey('Home', 2, 3)).toEqual({ kind: 'move', to: 0 })
    expect(fanKey('End', 0, 3)).toEqual({ kind: 'move', to: 2 })
    expect(fanKey('End', 0, 2)).toEqual({ kind: 'move', to: 1 })
  })

  it('from the button, with no chip in focus, enters at the top chip, and at the ends with Home and End', () => {
    for (const arrow of ['ArrowDown', 'ArrowLeft', 'ArrowUp', 'ArrowRight']) {
      expect(fanKey(arrow, -1, 3), arrow).toEqual({ kind: 'move', to: 0 })
    }
    expect(fanKey('Home', -1, 2)).toEqual({ kind: 'move', to: 0 })
    expect(fanKey('End', -1, 3)).toEqual({ kind: 'move', to: 2 })
  })

  it('picks with Enter or Space', () => {
    expect(fanKey('Enter', 1, 3)).toEqual({ kind: 'pick' })
    expect(fanKey(' ', 0, 2)).toEqual({ kind: 'pick' })
  })

  it('closes with Escape or Tab', () => {
    expect(fanKey('Escape', 1, 3)).toEqual({ kind: 'close' })
    expect(fanKey('Tab', 0, 3)).toEqual({ kind: 'close' })
  })

  it('leaves every other key alone', () => {
    for (const key of ['a', 'PageDown', 'Shift', 'F1', 'Backspace']) {
      expect(fanKey(key, 0, 3), key).toBeNull()
    }
  })
})
