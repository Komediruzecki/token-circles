/**
 * Every Danger Zone delete says, where it is confirmed, what happens to the records deleted
 * imported rows leave: Delete all transactions forgets them, so the next import brings the rows
 * back; clearing a profile, deleting one and resetting everything delete them with every transfer
 * decision. The contract scenario "every Danger Zone delete removes the records deleted rows
 * leave, decisions included" proves the "permanently" in each line in both runtimes.
 */
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CLEAR_PROFILE_LINE,
  DELETE_ALL_LINE,
  DELETE_PROFILE_LINE,
  RESET_ALL_LINE,
} from '../../core/deleteDisclosure'
import DangerZone from '../DangerZone'

vi.mock('../../core/api', () => ({ toast: vi.fn() }))
vi.mock('../../core/apiFetch', () => ({ apiFetch: vi.fn() }))

let dispose: (() => void) | undefined
let host: HTMLDivElement

function mount(): void {
  host = document.createElement('div')
  document.body.appendChild(host)
  dispose = render(
    () => (
      <DangerZone
        profiles={[
          { id: 1, name: 'Home' },
          { id: 2, name: 'Studio' },
        ]}
        onReset={async () => {}}
        onDeleteProfile={async () => {}}
      />
    ),
    host
  )
}

const button = (text: string): HTMLButtonElement | undefined =>
  Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.trim() === text)

afterEach(() => {
  dispose?.()
  host.remove()
})

describe('what each Danger Zone delete says it does with the records of deleted rows', () => {
  it.each([
    ['Delete Transactions', 'danger-delete-all-line', DELETE_ALL_LINE],
    ['Clear Profile Data', 'danger-clear-line', CLEAR_PROFILE_LINE],
    ['Delete Profile', 'danger-delete-profile-line', DELETE_PROFILE_LINE],
    ['Reset All Data', 'danger-reset-line', RESET_ALL_LINE],
  ])('%s', (open, testId, line) => {
    mount()
    button(open)!.click()
    expect(host.querySelector(`[data-test-id="${testId}"]`)?.textContent?.trim()).toBe(line)
  })

  it('names the next import for Delete all, and the records and decisions for the rest', () => {
    expect(DELETE_ALL_LINE).toContain('The next import brings imported rows back')
    for (const line of [CLEAR_PROFILE_LINE, DELETE_PROFILE_LINE, RESET_ALL_LINE]) {
      expect(line).toContain('permanently')
      expect(line).toContain('the records of deleted imported rows')
      expect(line).toContain('transfer decision')
      expect(line).not.toMatch(/—/)
    }
  })
})
