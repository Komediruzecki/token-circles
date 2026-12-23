/**
 * A tab reads and writes the profile it shows (core/apiProfileScope.ts).
 *
 * localStorage is the browser's, shared by every tab. Another tab's switch is played here by
 * writing its keys, as that tab does; this tab's own values must not move with them.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import {
  activeProfileId,
  dropProfiles,
  followProfileIds,
  followStorageMode,
  forgetProfile,
  householdProfileIds,
  NO_PROFILE_HERE,
  openProfile,
  profileOpenedHere,
  profileReadScope,
  profileRequestHeaders,
  resetTabProfileForTests,
  rowProfileHeaders,
  setProfileSelection,
  storedProfileId,
  storedProfileSelection,
} from '../apiProfileScope'

/** Another tab of the browser picks `id`, with `selection`, as App does there. */
function otherTabOpens(id: number, selection: number[] = [id]): void {
  localStorage.setItem('currentProfileId', String(id))
  localStorage.setItem('selectedProfileIds', JSON.stringify(selection))
}

let mode = 'self-hosted'

beforeEach(() => {
  localStorage.clear()
  mode = 'self-hosted'
  followStorageMode(() => mode)
})

describe("a tab's own profile", () => {
  it('reads the last choice until it opens one: a new tab and a reload start from it', () => {
    otherTabOpens(4, [4, 6])
    expect(profileOpenedHere()).toBe(false)
    expect(activeProfileId()).toBe(4)
    expect(householdProfileIds()).toEqual([4, 6])
    // And follows it while it has none of its own.
    otherTabOpens(6)
    expect(activeProfileId()).toBe(6)
  })

  it('keeps the profile it opened when another tab opens another', () => {
    openProfile(2, [2])
    otherTabOpens(5, [5, 7])
    expect(activeProfileId()).toBe(2)
    expect(householdProfileIds()).toEqual([2])
    expect(profileRequestHeaders('household')).toEqual({
      'X-Profile-Id': '2',
      'X-Profile-Ids': '[2]',
    })
    expect(profileRequestHeaders('active')).toEqual({ 'X-Profile-Id': '2' })
    expect(profileReadScope()).toBe(JSON.stringify({ 'X-Profile-Id': '2', 'X-Profile-Ids': '[2]' }))
    // A row with no profile of its own names the tab's.
    expect(rowProfileHeaders(null)).toEqual({ 'X-Profile-Id': '2' })
    // The last choice is the other tab's.
    expect(storedProfileId()).toBe(5)
  })

  it('keeps the selection it had when it opened, read once from the last choice', () => {
    otherTabOpens(3, [3, 8])
    openProfile(3)
    otherTabOpens(9, [9])
    expect(householdProfileIds()).toEqual([3, 8])
    expect(storedProfileSelection()).toEqual([3, 8])
  })

  it('writes the last choice with its own, for the next tab and reload', () => {
    openProfile(2, [2, 4])
    expect(localStorage.getItem('currentProfileId')).toBe('2')
    expect(JSON.parse(localStorage.getItem('selectedProfileIds') ?? 'null')).toEqual([2, 4])
    setProfileSelection([2, 4, 4, 0, -3])
    expect(householdProfileIds()).toEqual([2, 4])
    expect(JSON.parse(localStorage.getItem('selectedProfileIds') ?? 'null')).toEqual([2, 4])
    // A new tab of this browser starts from them.
    resetTabProfileForTests()
    expect(activeProfileId()).toBe(2)
    expect(householdProfileIds()).toEqual([2, 4])
  })

  it('a selection set before any profile opened keeps the open profile it was set under', () => {
    otherTabOpens(3)
    setProfileSelection([3, 5])
    otherTabOpens(7)
    expect(activeProfileId()).toBe(3)
    expect(householdProfileIds()).toEqual([3, 5])
  })

  it('answers what a storage handed in says, as before', () => {
    openProfile(2, [2])
    const other = new Map([
      ['currentProfileId', '7'],
      ['selectedProfileIds', '[7,8]'],
    ])
    const storage = { getItem: (key: string) => other.get(key) ?? null }
    expect(activeProfileId(storage)).toBe(7)
    expect(householdProfileIds(storage)).toEqual([7, 8])
    expect(profileRequestHeaders('household', storage)).toEqual({
      'X-Profile-Id': '7',
      'X-Profile-Ids': '[7,8]',
    })
  })

  it('forgets both, here and as the last choice: sign-out, a session ended elsewhere', () => {
    openProfile(2, [2, 3])
    forgetProfile()
    expect(profileOpenedHere()).toBe(false)
    expect(localStorage.getItem('currentProfileId')).toBeNull()
    expect(localStorage.getItem('selectedProfileIds')).toBeNull()
    // The account signed in next opens its own, from its own list.
    otherTabOpens(40)
    expect(activeProfileId()).toBe(40)
  })

  it('a profile deleted here leaves this tab and the last choice', () => {
    openProfile(2, [2, 3])
    dropProfiles([2])
    expect(profileOpenedHere()).toBe(false)
    expect(storedProfileId()).toBeNull()
    expect(storedProfileSelection()).toEqual([3])
    expect(JSON.parse(localStorage.getItem('selectedProfileIds') ?? 'null')).toEqual([3])
  })

  it('a profile deleted here that another tab chose last leaves the last choice only', () => {
    openProfile(2, [2])
    otherTabOpens(5, [5, 2])
    dropProfiles([5])
    expect(activeProfileId()).toBe(2)
    expect(storedProfileId()).toBeNull()
    expect(JSON.parse(localStorage.getItem('selectedProfileIds') ?? 'null')).toEqual([2])
  })

  it('follows profiles that came back under new ids, here and in the last choice', () => {
    openProfile(4, [4, 5])
    followProfileIds(new Map([[4, 9]]))
    expect(activeProfileId()).toBe(9)
    expect(householdProfileIds()).toEqual([9, 5])
    expect(localStorage.getItem('currentProfileId')).toBe('9')
  })
})

describe('an id never carried from one storage mode to the other', () => {
  it('names no profile once the mode it was opened in is gone', () => {
    // Opened on the account's profile 3; another tab moves the browser to local-first, whose
    // profile 3 is another one.
    openProfile(3, [3])
    mode = 'serverless'
    expect(activeProfileId()).toBe(NO_PROFILE_HERE)
    expect(householdProfileIds()).toEqual([NO_PROFILE_HERE])
    expect(profileRequestHeaders('household')).toEqual({
      'X-Profile-Id': '0',
      'X-Profile-Ids': '[0]',
    })
    // Back in the mode it was opened in, it is the tab's again.
    mode = 'self-hosted'
    expect(activeProfileId()).toBe(3)
  })

  it("a profile opened in the new mode is the tab's from then on", () => {
    openProfile(3, [3])
    mode = 'serverless'
    openProfile(1, [1])
    expect(activeProfileId()).toBe(1)
    expect(householdProfileIds()).toEqual([1])
  })
})
