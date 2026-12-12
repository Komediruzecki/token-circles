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
  it('with the redesign gate closed: "?" only, whatever the switch says', () => {
    for (const on of [true, false]) {
      expect(singleKey(press('?'), false, on)).toBe('help')
      expect(singleKey(press('n'), false, on)).toBeNull()
      expect(singleKey(press('t'), false, on)).toBeNull()
    }
  })

  it('with the gate open and the switch on: "?", N and T, in either case', () => {
    expect(singleKey(press('?'), true, true)).toBe('help')
    expect(singleKey(press('n'), true, true)).toBe('add')
    expect(singleKey(press('N'), true, true)).toBe('add')
    expect(singleKey(press('t'), true, true)).toBe('transaction')
    expect(singleKey(press('T'), true, true)).toBe('transaction')
  })

  it('with the gate open and the switch off: none of them', () => {
    for (const key of ['?', 'n', 't']) expect(singleKey(press(key), true, false)).toBeNull()
  })

  it('never with Ctrl, Cmd or Alt held', () => {
    for (const held of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
      for (const gateOpen of [true, false]) {
        for (const key of ['?', 'n', 't'])
          expect(singleKey(press(key, held), gateOpen, true)).toBeNull()
      }
    }
  })

  it('leaves a held-down N or T, and a key that is part of composing text', () => {
    expect(singleKey(press('n', { repeat: true }), true, true)).toBeNull()
    expect(singleKey(press('t', { repeat: true }), true, true)).toBeNull()
    expect(singleKey(press('n', { isComposing: true }), true, true)).toBeNull()
    expect(singleKey(press('t', { isComposing: true }), true, true)).toBeNull()
  })

  it('is none for any other key', () => {
    for (const key of ['a', 'Enter', 'Escape', '/', 'ArrowLeft', ' ', 'Shift']) {
      expect(singleKey(press(key), true, true)).toBeNull()
    }
  })
})
