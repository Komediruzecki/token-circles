/**
 * Why the local database did not open in time, in words that say what to do.
 *
 * A local-first request waits for the database a bounded time (databaseOpen in idb.ts) and then
 * fails with StorageBlockedError instead of waiting for good. Four reasons, each with its fix:
 *
 *   blocked    this tab's upgrade waits for another tab, window, installed app or page in the
 *              back-forward cache that holds the old version open. Closing it lets the upgrade
 *              run, and this tab carries on by itself (STORAGE_OPENED_EVENT).
 *   released   another tab moved the data to a newer version, so this build cannot open it again
 *              (it gave its connection up, or the open failed with a VersionError). A reload gets
 *              the newer build.
 *   stalled    the browser neither opened it nor said why (WebKit has been known to leave an open
 *              hanging), or it refused. A reload usually clears it.
 *   unfinished this tab's upgrade stopped partway (a step failed, or the browser aborted it): its
 *              transaction was aborted, so the data and its version are as they were. Try again
 *              runs every step again.
 *
 * Status 0, as a request that got no answer: nothing about it is the person's input.
 * describeFailure reads it by its name (core/loadFailure.ts), so these words stay in the local
 * database's chunk instead of the entry.
 */
import { ApiError } from '../apiError'
import { STORAGE } from './storageTrouble.messages'

export type StorageTrouble = 'blocked' | 'released' | 'stalled' | 'unfinished'

export class StorageBlockedError extends ApiError {
  readonly reason: StorageTrouble

  constructor(reason: StorageTrouble, cause?: unknown) {
    super(0, () => STORAGE.why(reason), {}, cause)
    this.name = 'StorageBlockedError'
    this.reason = reason
  }
}
