import { describe, expect, it } from 'vitest'
import { singleKey } from '../singleKeys'
import type { KeyPress } from '../singleKeys'

const press = (key: string, extra: Partial<KeyPress> = {}): KeyPress => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...extra,
})

describe('which single-key shortcut a press is', () => {
  it('with the switch on: "?", N and T, in either case', () => {
    expect(singleKey(press('?'), true)).toBe('help')
    expect(singleKey(press('n'), true)).toBe('add')
    expect(singleKey(press('N'), true)).toBe('add')
    expect(singleKey(press('t'), true)).toBe('transaction')
    expect(singleKey(press('T'), true)).toBe('transaction')
  })

  it('with the switch off: none of them', () => {
    for (const key of ['?', 'n', 't']) expect(singleKey(press(key), false)).toBeNull()
  })

  it('never with Ctrl, Cmd or Alt held', () => {
    for (const held of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
      for (const key of ['?', 'n', 't']) expect(singleKey(press(key, held), true)).toBeNull()
    }
  })

  it('leaves a held-down N or T, and a key that is part of composing text', () => {
    expect(singleKey(press('n', { repeat: true }), true)).toBeNull()
    expect(singleKey(press('t', { repeat: true }), true)).toBeNull()
    expect(singleKey(press('n', { isComposing: true }), true)).toBeNull()
    expect(singleKey(press('t', { isComposing: true }), true)).toBeNull()
  })

  it('is none for any other key', () => {
    for (const key of ['a', 'Enter', 'Escape', '/', 'ArrowLeft', ' ', 'Shift']) {
      expect(singleKey(press(key), true)).toBeNull()
    }
  })

  it('returns null without throwing on synthetic autofill keydown events lacking key', () => {
    expect(
      singleKey({ key: undefined, ctrlKey: false, metaKey: false, altKey: false }, true)
    ).toBeNull()
    const autofillEvent = new Event('keydown', { bubbles: true }) as unknown as KeyboardEvent
    expect(singleKey(autofillEvent, true)).toBeNull()
  })
})
