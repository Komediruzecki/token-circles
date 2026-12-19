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

export type StorageTrouble = 'blocked' | 'released' | 'stalled' | 'unfinished'

export const STORAGE_WORDS: Readonly<Record<StorageTrouble, string>> = {
  blocked:
    'Another Token Circles tab or window is holding this update up. Close Token Circles everywhere else on this device, the installed app too, and this one carries on by itself.',
  released: 'A newer Token Circles updated the data on this device. Reload to keep working.',
  stalled:
    "The browser didn't open it. Reload Token Circles. If that doesn't help, close all its tabs and windows and open it again.",
  unfinished:
    'Updating the data on this device stopped partway, so your data is unchanged. Try again.',
}

export class StorageBlockedError extends ApiError {
  readonly reason: StorageTrouble

  constructor(reason: StorageTrouble, cause?: unknown) {
    super(0, STORAGE_WORDS[reason], {}, cause)
    this.name = 'StorageBlockedError'
    this.reason = reason
  }
}
