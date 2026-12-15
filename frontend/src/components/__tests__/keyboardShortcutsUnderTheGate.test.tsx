/**
 * Keyboard shortcuts modal: lists N and T after the command bar, and announces when single-key
 * shortcuts are switched off in Settings.
 */
import { render } from 'solid-js/web'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { resetSingleKeySwitch, setSingleKeyShortcuts } from '../../core/singleKeySwitch'
import KeyboardShortcutsModal from '../KeyboardShortcutsModal'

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

describe('keyboard shortcuts modal', () => {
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
