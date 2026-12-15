/**
 * What the app's entry knows of the add button (core/orbitAdd.ts): the quick entry App provides,
 * the press the button provides for the N key, and fallback header adds when OrbitAdd fails.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  headerAddsShown,
  openQuickEntry,
  pressOrbitAdd,
  provideOrbitAddPress,
  provideQuickEntry,
  setOrbitAddFailed,
} from '../orbitAdd'

const undo: Array<() => void> = []
afterEach(() => {
  for (const release of undo.splice(0)) release()
  setOrbitAddFailed(false)
})

describe('a press for the N key', () => {
  it("is the button's own press once the button has provided it", () => {
    const quick = vi.fn()
    const press = vi.fn()
    undo.push(provideQuickEntry(quick), provideOrbitAddPress(press))
    pressOrbitAdd()
    expect(press).toHaveBeenCalledTimes(1)
    expect(quick).not.toHaveBeenCalled()
  })

  it('opens the quick entry, as the stand-in button does, before the button has loaded', () => {
    const quick = vi.fn()
    undo.push(provideQuickEntry(quick))
    pressOrbitAdd()
    expect(quick).toHaveBeenCalledTimes(1)
  })

  it('falls back to the quick entry once the button has gone, and a stale release takes nothing', () => {
    const quick = vi.fn()
    const first = vi.fn()
    const second = vi.fn()
    undo.push(provideQuickEntry(quick))
    const releaseFirst = provideOrbitAddPress(first)
    const releaseSecond = provideOrbitAddPress(second)
    releaseFirst()
    pressOrbitAdd()
    expect(second).toHaveBeenCalledTimes(1)
    releaseSecond()
    pressOrbitAdd()
    expect(quick).toHaveBeenCalledTimes(1)
    expect(first).not.toHaveBeenCalled()
  })

  it('does nothing when there is no quick entry either', () => {
    expect(() => {
      pressOrbitAdd()
      openQuickEntry()
    }).not.toThrow()
  })
})

describe('the add buttons in the page headers', () => {
  it('stay hidden normally and appear only when the OrbitAdd chunk fails to load', () => {
    expect(headerAddsShown()).toBe(false)
    setOrbitAddFailed(true)
    expect(headerAddsShown()).toBe(true)
    setOrbitAddFailed(false)
    expect(headerAddsShown()).toBe(false)
  })
})
