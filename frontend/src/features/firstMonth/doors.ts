/**
 * The two ways out of the example month into one's own: an empty profile on this device, with no
 * account, or Basic, which needs one. Neither takes anything of the example along.
 */
import { api } from '../../core/api'
import { getProfiles, setPage, setProfiles } from '../../core/appStore'
import { leaveExamplesForAccount } from '../../core/demoMode'
import { afterHistoryStep } from '../../core/historyStep'
import { countProfileMadeAsDecided } from '../../core/onboardingStore'
import { storePlanIntent } from '../../core/planIntent'
import { wantPlanInterval } from '../../core/planInterval'
import { askForSignUp } from '../../core/signUpFirst'
import { DEFAULT_PROFILE_NAME } from '../../core/storage/unfiledProfileRows'
import type { Interval } from './Offer'

/**
 * Makes the person's own profile, empty, and opens it on the Dashboard. The example profiles stay in
 * the profile menu, where they can be opened or removed.
 */
export async function startOwnProfile(selectProfiles: (ids: number[]) => void): Promise<void> {
  const created = await api.createProfile(DEFAULT_PROFILE_NAME)
  // It counts as the decision setup asks for, so setup doesn't open over it.
  countProfileMadeAsDecided()
  setProfiles([...getProfiles().filter(({ id }) => id !== created.id), created])
  selectProfiles([created.id])
  setPage('dashboard')
}

/** Goes on to making an account, with Basic waiting behind it: Settings opens on its checkout. */
export function getBasic(interval: Interval): void {
  storePlanIntent('basic')
  wantPlanInterval(interval)
  askForSignUp()
  // The app starts again on the sign-up screen, and Back from there should not lead to a step.
  afterHistoryStep(leaveExamplesForAccount)
}
