/**
 * Every Danger Zone delete says, where it is confirmed, what happens to the records deleted
 * imported rows leave: Delete all transactions forgets them, so the next import brings the rows
 * back; clearing a profile, deleting one and resetting everything delete them with every transfer
 * decision. The contract scenario "every Danger Zone delete removes the records deleted rows
 * leave, decisions included" proves the "permanently" in each line in both runtimes.
 */
import { render } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DELETE_LINES } from '../../core/deleteDisclosure.messages'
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
    ['Delete Transactions', 'danger-delete-all-line', DELETE_LINES.allTransactions],
    ['Clear Profile Data', 'danger-clear-line', DELETE_LINES.clearProfile],
    ['Delete Profile', 'danger-delete-profile-line', DELETE_LINES.profile],
    ['Reset All Data', 'danger-reset-line', DELETE_LINES.everything],
  ])('%s', (open, testId, line) => {
    mount()
    button(open)!.click()
    expect(host.querySelector(`[data-test-id="${testId}"]`)?.textContent?.trim()).toBe(line)
  })

  it('names the next import for Delete all, and the records and decisions for the rest', () => {
    expect(DELETE_LINES.allTransactions).toContain('The next import brings imported rows back')
    // B1: the checks stay, and the rows they counted no longer wait at them. The contract
    // scenario "Delete all transactions keeps the checks, and importing the same file again holds
    // nothing" proves it in both runtimes.
    expect(DELETE_LINES.allTransactions).toContain(
      'Your balance checks stay, and the rows they counted come back without waiting at them.'
    )
    expect(DELETE_LINES.allTransactions).not.toMatch(/—/)
    for (const line of [DELETE_LINES.clearProfile, DELETE_LINES.profile, DELETE_LINES.everything]) {
      expect(line).toContain('permanently')
      expect(line).toContain('the records of deleted imported rows')
      expect(line).toContain('transfer decision')
      expect(line).not.toMatch(/—/)
    }
  })

  // maff, 14 Dec: clearing a profile deletes its saved sheets and keeps how its imports read rows.
  // The contract scenario "Clear Profile Data keeps the import rules and the choices and deletes
  // the saved sheets; Delete Profile deletes all three" proves both lines in both runtimes.
  it('says what clearing a profile deletes and keeps, and what deleting it takes with it', () => {
    expect(DELETE_LINES.clearProfile).toContain('account and saved sheet in this profile')
    expect(DELETE_LINES.clearProfile).toContain(
      'The profile keeps its settings, its import rules and the import choices it remembers for each sheet.'
    )
    for (const part of ['saved sheets', 'import rules', 'remembered import choices', 'settings'])
      expect(DELETE_LINES.profile).toContain(part)
  })

  // F4 review, round 1: both deletes mark each remembered sheet's choices to check, and the sheet's
  // next import opens Map columns first. The contract scenario "Delete all and Clear Profile Data
  // mark every remembered sheet to check" proves it in both runtimes.
  it('says a sheet imported before opens Map columns at its next import after either delete', () => {
    expect(DELETE_LINES.allTransactions).toContain(
      "A Google Sheet's next import opens Map columns first, so you can check its choices."
    )
    expect(DELETE_LINES.clearProfile).toContain(
      "Each sheet's next import opens Map columns first, so you can check them."
    )
  })
})
