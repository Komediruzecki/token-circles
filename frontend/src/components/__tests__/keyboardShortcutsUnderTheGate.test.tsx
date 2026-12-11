/**
 * The keyboard-shortcuts guide and the redesign gate: closed, it is the guide as it always was;
 * open, it lists N and T, and says when the single-key shortcuts are switched off.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetSingleKeySwitch, setSingleKeyShortcuts } from '../../core/singleKeySwitch'
import KeyboardShortcutsModal from '../KeyboardShortcutsModal'

const gate = vi.hoisted(() => ({ open: false }))
vi.mock('../../core/redesignGate', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  redesignShown: () => gate.open,
}))

let host: HTMLDivElement
let dispose: (() => void) | undefined

beforeEach(() => {
  resetSingleKeySwitch()
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  host.remove()
  resetSingleKeySwitch()
})

function open(): void {
  dispose = render(() => <KeyboardShortcutsModal onClose={() => {}} />, host)
}

/** The General group's rows: each row's keys, joined. */
function generalKeys(): string[] {
  const group = host.querySelector('h4')!.parentElement!
  return Array.from(group.querySelectorAll('[class*="row"]')).map((row) =>
    Array.from(row.querySelectorAll('kbd'))
      .map((k) => k.textContent)
      .join('+')
  )
}

const rowFor = (key: string) =>
  Array.from(host.querySelectorAll('[class*="row"]')).find(
    (row) => row.querySelector('kbd')?.textContent === key
  )

describe('with the redesign gate closed', () => {
  beforeEach(() => {
    gate.open = false
  })

  it('lists the shortcuts as it always has, with no N or T', () => {
    open()
    expect(generalKeys()).toEqual([expect.stringMatching(/\+K$/), '?', 'Esc'])
    expect(rowFor('N')).toBeUndefined()
    expect(rowFor('T')).toBeUndefined()
  })

  it('says nothing of a switch it does not have, whatever is stored', () => {
    setSingleKeyShortcuts(false)
    open()
    expect(host.querySelector('[data-test-id="shortcuts-off"]')).toBeNull()
  })
})

describe('with the redesign gate open', () => {
  beforeEach(() => {
    gate.open = true
  })

  it('lists N and T after the command bar', () => {
    open()
    expect(generalKeys()).toEqual([expect.stringMatching(/\+K$/), 'N', 'T', '?', 'Esc'])
    expect(rowFor('N')?.textContent).toContain('Press the add button at the bottom right')
    expect(rowFor('T')?.textContent).toContain('Add a transaction, from any page')
    expect(host.querySelector('[data-test-id="shortcuts-off"]')).toBeNull()
  })

  it('says so when the single-key shortcuts are off, and where to turn them on', () => {
    setSingleKeyShortcuts(false)
    open()
    expect(host.querySelector('[data-test-id="shortcuts-off"]')?.textContent).toBe(
      'N, T and ? are off on this device. Settings turns them back on, under Appearance.'
    )
  })
})
