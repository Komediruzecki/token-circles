import { readLocalWorkspace } from '../../../components/onboarding/localOnly'
import { api, waitsForConfirmLink } from '../../../core/api'
import { isTotalsOnly } from '../../../core/profileAccess'
import { getStorageMode } from '../../../core/storage/storageFactory'
import type { LocalWorkspace } from '../../../components/onboarding/localOnly'

export interface AvailableProfile {
  id: number
  name: string
}

export type EntriesAvailability =
  | { kind: 'cloud'; profiles: AvailableProfile[] }
  | { kind: 'local'; profiles: AvailableProfile[] }
  | { kind: 'unanswered'; why: 'network' | 'server' }
  | { kind: 'totals-only' }
  | { kind: 'none'; workspace: LocalWorkspace['kind'] | 'cloud-signed-out' }

/**
 * Non-blocking discovery of whether this visitor already has Token Circles entries to fill from.
 * Never seeds example profiles and never forces a sign-in gate.
 */
export async function findAvailableEntries(): Promise<EntriesAvailability> {
  const mode = getStorageMode()
  if (mode === 'self-hosted') {
    const check = await api.sessionCheck()
    if (check.kind === 'unanswered') {
      return { kind: 'unanswered', why: check.why }
    }
    if (check.kind !== 'signed-in' || waitsForConfirmLink(check.account)) {
      return { kind: 'none', workspace: 'cloud-signed-out' }
    }
    try {
      const profiles = await api.getProfiles()
      const eligible = profiles
        .filter((p) => !isTotalsOnly(p))
        .map((p) => ({ id: p.id, name: p.name || 'Unnamed profile' }))
      if (eligible.length === 0) {
        return profiles.length > 0
          ? { kind: 'totals-only' }
          : { kind: 'none', workspace: 'cloud-signed-out' }
      }
      return { kind: 'cloud', profiles: eligible }
    } catch {
      return { kind: 'unanswered', why: 'server' }
    }
  }

  const ws = await readLocalWorkspace()
  if (ws.kind === 'own' && ws.ids.length > 0) {
    return {
      kind: 'local',
      profiles: ws.ids.map((id, i) => ({
        id,
        name: ws.names[i] || 'Unnamed profile',
      })),
    }
  }
  return { kind: 'none', workspace: ws.kind }
}
