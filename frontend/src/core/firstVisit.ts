/**
 * Whether this browser opens the app for the very first time, which is when the example month shows by
 * itself. Anything that says somebody was here before answers no, and so does anything that can't be
 * read: a stored choice of where the data is (a demo link, a plan link and a sign-in each store one),
 * a profile that was open, the mark the example data leaves, a setup that was decided, or a local database.
 *
 * Nothing needs to be stored to never show it again. The start that goes on under the month puts the
 * example data in, and from then on this is no first visit.
 */
import { storedProfileId } from './apiProfileScope'
import { hashRouteName } from './hashRoute'
import { withinTime } from './loadFailure'
import { LOCAL_ONBOARDING_OWNER, onboardingFlagKey } from './onboardingFlag'
import { getStorageMode, STORAGE_MODE_KEY } from './storage/storageFactory'

/** The local database, as core/storage/idb.ts names it. */
const LOCAL_DATABASE = 'finance-manager'

const LEFT_BY_A_VISIT = [
  STORAGE_MODE_KEY,
  'finance_had_profiles',
  onboardingFlagKey(LOCAL_ONBOARDING_OWNER),
]

/** The browser answers this within milliseconds, or, in some, never. */
const ANSWERS_WITHIN = 1000

/** What the address named as the page loaded. Links in mails are taken off it before the app starts. */
const CAME_TO = typeof window === 'undefined' ? '' : window.location.hash

/** Whether the address names a page other than the Dashboard, or what a mail's link is for. */
export function cameForAPage(cameTo: string = CAME_TO): boolean {
  return !['', 'dashboard'].includes(hashRouteName(cameTo))
}

export async function isFirstVisit(cameTo: string = CAME_TO): Promise<boolean> {
  // A link to a page, or out of a mail, is for that page.
  if (!/^#?(?:dashboard)?$/.test(cameTo)) return false
  try {
    if (getStorageMode() !== 'serverless') return false
    if (storedProfileId() !== null) return false
    if (LEFT_BY_A_VISIT.some((key) => localStorage.getItem(key) !== null)) return false
    const databases = await withinTime(window.indexedDB.databases(), ANSWERS_WITHIN)
    return !databases.some(({ name }) => name === LOCAL_DATABASE)
  } catch {
    return false
  }
}
