import { readRelabelledAccounts } from '../../../../shared/accountCurrency'
import { apiErrorFrom, WriteUnconfirmedError } from '../apiError'
import { apiFetch } from '../apiFetch'
import { openRestoredProfile } from './restoredProfile'
import type { BackupAdapter, ExportData, RestoreOutcome } from '../../types/storage'

/**
 * The signed-in account as the place a backup is taken from and restored to.
 *
 * Its requests go through apiFetch like the rest of the app's. They were plain `fetch('/api/…')`
 * until 6.0.3, which asks the page's own address. On a deployed site the API has an address of its
 * own (VITE_API_URL) and the page's answers 404 there, so a restore while signed in, and moving
 * data between this browser and the account, failed on every deployed build, while every test
 * passed: they run with both on one address. src/__tests__/apiAddress.test.ts keeps it so.
 *
 * It asks the account whichever side is in use: a move (moveData.ts) copies the data over while the
 * app is still on the other one.
 */

/**
 * Whether the Worker itself answered, which it always does in JSON. A page from what stands before
 * it says that the Worker was out of reach or broke off, and nothing about what it had done by then.
 */
const answeredByTheWorker = (response: Response) =>
  (response.headers.get('content-type') ?? '').includes('application/json')

interface RestoreAnswer {
  first_profile_id?: number
  profile_ids?: number[]
  profiles_made_private?: unknown
  receipts_without_file?: unknown
  accounts_relabelled?: unknown
}

export class AccountBackup implements BackupAdapter {
  /** Every profile the account owns, whatever is open: the Worker picks them (routes/exports.ts). */
  async exportData(): Promise<ExportData> {
    const response = await apiFetch('/api/export', { method: 'GET' }, 'self-hosted')
    if (!response.ok) throw await apiErrorFrom(response)
    return (await response.json()) as ExportData
  }

  async importData(data: ExportData, open?: string | null): Promise<RestoreOutcome> {
    const response = await apiFetch(
      '/api/import',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      },
      'self-hosted'
    )

    // The restore may be done although a page came back for it, so it is not called a failure.
    if ((response.ok || response.status >= 500) && !answeredByTheWorker(response)) {
      throw new WriteUnconfirmedError()
    }
    // The Worker's refusal, in its own words (worker/src/backup.ts says what is wrong with a file).
    if (!response.ok) throw await apiErrorFrom(response)
    // A 2xx is a restore that is done, also when its answer is cut on the way here: the account
    // holds this data, and only which ids it gave the profiles is lost. The app then opens the first.
    const result = (await response.json().catch((error: unknown) => {
      console.error('The restore is done, and its answer could not be read:', error)
      return {}
    })) as RestoreAnswer
    // A Worker from before the answer named them says only the first.
    const ids = result.profile_ids ?? (result.first_profile_id ? [result.first_profile_id] : [])
    openRestoredProfile(data.profiles, ids, open)
    // And of these, none.
    const names = (value: unknown) =>
      Array.isArray(value) ? value.filter((name): name is string => typeof name === 'string') : []
    return {
      profile_ids: ids,
      profiles_made_private: names(result.profiles_made_private),
      receipts_without_file: names(result.receipts_without_file),
      accounts_relabelled: readRelabelledAccounts(result.accounts_relabelled),
    }
  }
}
