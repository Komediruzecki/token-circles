/**
 * What the app's entry knows of the add button (core/orbitAdd.ts): the quick entry App provides,
 * the press the button provides for the N key, and whether the page headers draw their adds.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  headerAddsShown,
  openQuickEntry,
  pressOrbitAdd,
  provideOrbitAddPress,
  provideQuickEntry,
} from '../orbitAdd'

const gate = vi.hoisted(() => ({ open: false }))
vi.mock('../redesignGate', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  redesignShown: () => gate.open,
}))

const undo: Array<() => void> = []
afterEach(() => {
  for (const release of undo.splice(0)) release()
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
    // The first button's late cleanup must not take the second one's press.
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
  it('are drawn with the redesign gate closed, and not with it open', () => {
    gate.open = false
    expect(headerAddsShown()).toBe(true)
    gate.open = true
    expect(headerAddsShown()).toBe(false)
  })
})
