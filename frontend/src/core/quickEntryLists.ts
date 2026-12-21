/**
 * quickEntryLists — what the quick entries (the Ctrl/Cmd+K command bar and the Guided Orbit behind
 * the floating + button) offer an entry: the ACTIVE profile's categories and accounts, current
 * when shown.
 *
 * WHY THIS EXISTS. App used to keep one copy of the categories for both quick entries. It read it
 * on every profile switch and again on each open, fired the read and stored whatever came back.
 * Reported on dev, 2026-10-07, with the local-first demo on a phone:
 *
 * - The read covered the household (`selectedProfileIds`) while an entry is written to the active
 *   profile (`currentProfileId`). With two profiles ticked it offered categories, and accounts,
 *   that the save then refused: "Failed to save entry".
 * - A failed read kept the previous list, whoever's it was. In local-first a category made on
 *   Budgets failed the typed client's validation, so the orb said there were no categories straight
 *   after one was made, and after a switch it went on offering the last profile's.
 * - It loaded after the quick entry had opened and showed the old list meanwhile, and nothing
 *   stopped an older answer from landing after a newer one.
 *
 * Each list here belongs to one profile and says which (`profileId`), offers only that profile's
 * rows, and says when it is still loading or could not load, so nobody is told "no categories" for
 * a list that has not arrived. It follows the invalidation seam (core/dataVersions.ts) the way a
 * page does, with "a quick entry is open" standing in for "the page is visible": a change while
 * open reloads now, a change while closed waits for the next open (core/pageVisibility.ts explains
 * why hidden consumers defer). The newest read wins.
 *
 * A quick entry's own save is the exception (quickEntrySave below): what it changes is read on the
 * next open, or once after the save when the entry stays open.
 *
 * An offline start holds nothing, and its first read gets no answer: the command bar said "Your
 * categories didn't load" and the orb stopped at its category step, so nothing could be entered to
 * wait (core/entryQueue.ts). So each good read is kept on this device, per account and profile
 * (`keep`, core/entryQueueWrites.ts), and a read with no answer and nothing held offers that copy,
 * out of date, so the next open reads again. A category or account deleted since comes back
 * refused when the entry is sent, and the entry stays for a fix.
 */
import { createEffect, createSignal, on, untrack } from 'solid-js'
import { ApiError } from './apiError'
import { activeProfileId } from './apiProfileScope'
import { entryQueueWrites } from './entryQueue'
import type { Accessor } from 'solid-js'
import type { Account, Category } from '../types/models'

export type QuickEntryListStatus = 'loading' | 'ready' | 'error'

/** The lists a quick entry offers, as each is kept for an offline start. */
export type QuickListName = 'categories' | 'accounts'

/**
 * What the quick entries read of a category and of an account: all a kept list holds
 * (core/entryQueueWrites.ts KEPT_FIELDS). A restored row has nothing else, no balance among it.
 */
export type QuickCategory = Pick<
  Category,
  'id' | 'profile_id' | 'name' | 'type' | 'color' | 'icon' | 'kind' | 'parent_id'
>
export type QuickAccount = Pick<Account, 'id' | 'profile_id' | 'name' | 'type' | 'currency'>

/**
 * The rows of one profile. A household read answers for every ticked profile, and local-first
 * answers for the household whatever it is asked, but an entry is written to one profile and its
 * save refuses a category or an account of any other. The quick entries and the Transactions form
 * both offer only what this returns.
 */
export function rowsOfProfile<T extends { profile_id: number }>(
  rows: readonly T[] | null | undefined,
  profileId: number | null
): T[] {
  if (profileId === null || !Array.isArray(rows)) return []
  return rows.filter((row) => row.profile_id === profileId)
}

export interface QuickEntryList<T> {
  /** The rows to offer: the active profile's, once its answer is in. Empty while loading. */
  items: Accessor<T[]>
  status: Accessor<QuickEntryListStatus>
  /** The profile `items` belong to (or are being loaded for). Null before anything was asked. */
  profileId: Accessor<number | null>
  /**
   * Are these the active profile's rows, loaded? Checked against `currentProfileId` as it is now,
   * which is what a save's `X-Profile-Id` will say, so a switch made in another tab counts too.
   */
  isCurrent: () => boolean
  /** Read again now: the retry after a failed read, or after a save found the list out of date. */
  reload: () => void
}

interface Held<T> {
  profileId: number | null
  items: T[]
  status: QuickEntryListStatus
}

export interface QuickEntryListOptions<T> {
  /** Is a quick entry open? Reads happen while one is; changes made meanwhile wait for the next. */
  isOpen: Accessor<boolean>
  /** False while reads are not allowed yet (cloud mode before sign-in). Going false forgets. */
  enabled: Accessor<boolean>
  /** The reactive inputs: the profile version and the entity's own counter. */
  track: () => unknown
  /** The read. Whatever profiles it covers, only the active profile's rows are kept. */
  read: () => Promise<T[]>
  /**
   * Keep each good read on this device for an offline start, as `list`, under the account
   * `owner` names (entryQueueOwner: at an offline start, the account last signed in here). Null
   * keeps and reads nothing. Left out, nothing is kept.
   */
  keep?: { list: QuickListName; owner: () => string | null }
}

const EMPTY: Held<never> = { profileId: null, items: [], status: 'loading' }

/** How many quick-entry saves are under way. See quickEntrySave. */
const [savesRunning, setSavesRunning] = createSignal(0)

/**
 * Run a quick entry's save: the request, then App's onSave, then closing the entry or clearing it
 * for the next one.
 *
 * A save reaches the lists twice while its entry is still open: the write bumps `transactions`,
 * which moves `accounts` (core/dataVersions.ts), and App's onSave then bumps the profile version.
 * Each read the lists again: three reads for a save whose entry was about to close, where one
 * read on the next open does. So while a save runs, a change only marks the lists out of date. An
 * entry that closed reads on its next open; one still open when the save is over (the command
 * bar's Alt+Enter) reads each list once then.
 */
export async function quickEntrySave<T>(save: () => Promise<T>): Promise<T> {
  const release = holdListReads()
  try {
    return await save()
  } finally {
    release()
  }
}

/**
 * Count a save as under way until `release` is called: the outbox's first send
 * (core/entryQueueWrites.ts), whose answer comes after the quick entry has closed or cleared.
 * Calling `release` again does nothing.
 */
export function holdListReads(): () => void {
  setSavesRunning((n) => n + 1)
  let held = true
  return () => {
    if (!held) return
    held = false
    setSavesRunning((n) => n - 1)
  }
}

export function createQuickEntryList<T extends { profile_id: number }>(
  options: QuickEntryListOptions<T>
): QuickEntryList<T> {
  const [held, setHeld] = createSignal<Held<T>>(EMPTY)
  /** Bumped by every read, so an answer can tell whether a newer read was sent after it. */
  let asked = 0
  /** Something changed since the last read: the next open reads again. */
  let stale = true

  /**
   * @param keepShown A read made while the quick entry is open on this same profile: the rows on
   *   screen stay until the answer replaces them, so a refresh under the person's eyes does not
   *   blank the list. Any other read starts from "loading": the old rows are out of date, or
   *   belong to another profile.
   */
  const load = (keepShown: boolean) => {
    if (!untrack(options.enabled)) return
    stale = false
    const ask = ++asked
    const pid = activeProfileId()
    const shown = untrack(held)
    const keep = keepShown && shown.status === 'ready' && shown.profileId === pid
    if (!keep) {
      setHeld({ profileId: pid, items: [], status: 'loading' })
      // The copy on this device stands in while the read is on its way: a read that hangs (iOS
      // after the wifi drops says it is online) held the orb on "Loading your categories…".
      restoreKept(ask, pid, true)
    }

    options.read().then(
      (rows) => {
        if (ask !== asked) return
        if (pid !== activeProfileId()) {
          // The active profile moved without this tab bumping anything (another tab did it). The
          // answer is for a profile nobody files to any more.
          stale = true
          if (untrack(options.isOpen)) load(false)
          return
        }
        const mine = rowsOfProfile(rows, pid)
        setHeld({ profileId: pid, items: mine, status: 'ready' })
        const account = options.keep?.owner() ?? null
        if (options.keep && account !== null && pid !== null) {
          const list = options.keep.list
          void entryQueueWrites().then(
            (writes) => {
              // Only for the read still current, of the account still signed in: a sign-out while
              // the chunk loaded took this account's lists away, and they must stay gone.
              if (ask === asked && options.keep?.owner() === account) {
                writes.keepQuickList(account, pid, list, mine)
              }
            },
            () => undefined
          )
        }
      },
      (error: unknown) => {
        if (ask !== asked) return
        // Try again on the next open, whatever is shown now.
        stale = true
        // A failed refresh of this profile's own list keeps what is on screen; anything else says
        // it failed rather than offering rows nobody can file under.
        if (keep) return
        // No answer at all (offline): this profile's rows from the last read stand in, so a second
        // entry made offline can still be filed and wait with the first (core/entryQueue.ts). One
        // that no longer fits comes back refused, with the Worker's reason, for a fix.
        const noAnswer = error instanceof ApiError && error.status === 0
        if (noAnswer && shown.status === 'ready' && shown.profileId === pid) {
          setHeld(shown)
          return
        }
        // The device's copy, already standing in, stays.
        const now = untrack(held)
        if (noAnswer && now.status === 'ready' && now.profileId === pid) return
        if (noAnswer) restoreKept(ask, pid)
        else setHeld({ profileId: pid, items: [], status: 'error' })
      }
    )
  }

  /**
   * The copy kept from this account's last good read of this profile, if there is one: while a
   * read is on its way (`meanwhile`), and when it got no answer with nothing held (an offline
   * start). Ready, but out of date: the read's answer replaces it, and a read with no answer
   * leaves `stale` set, so the next open reads again. Meanwhile, a copy that is missing changes
   * nothing, and one that comes after the answer is not shown.
   */
  const restoreKept = (ask: number, pid: number | null, meanwhile = false) => {
    const failed = () => {
      if (ask === asked && !meanwhile) setHeld({ profileId: pid, items: [], status: 'error' })
    }
    const account = options.keep?.owner() ?? null
    if (!options.keep || account === null || pid === null) {
      failed()
      return
    }
    const list = options.keep.list
    // The worker's install brings this chunk in for an offline start (src/shellChunks.ts).
    entryQueueWrites().then((writes) => {
      if (ask !== asked || options.keep?.owner() !== account) return
      if (meanwhile && untrack(held).status !== 'loading') return
      if (pid !== activeProfileId()) {
        if (meanwhile) return
        // Another tab moved the active profile meanwhile: read for the one active now.
        if (untrack(options.isOpen)) load(false)
        return
      }
      const kept = writes.keptQuickList(account, pid, list)
      if (kept === null) {
        failed()
        return
      }
      // Only the fields a quick entry reads were kept (QuickCategory, QuickAccount).
      setHeld({ profileId: pid, items: kept as unknown as T[], status: 'ready' })
    }, failed)
  }

  createEffect(
    on(
      () => [options.enabled(), options.track()],
      () => {
        if (!untrack(options.enabled)) {
          // Signed out: drop the rows and any answer still on its way.
          asked++
          stale = true
          setHeld(EMPTY)
          return
        }
        // During a save, wait for it to be over (quickEntrySave).
        if (untrack(options.isOpen) && untrack(savesRunning) === 0) load(true)
        else stale = true
      }
    )
  )

  // A save is over and the entry is still open: read what it changed, once.
  createEffect(
    on(
      savesRunning,
      (running) => {
        if (running === 0 && stale && untrack(options.isOpen)) load(true)
      },
      { defer: true }
    )
  )

  createEffect(
    on(options.isOpen, (open) => {
      if (!open) return
      // Read again if anything changed while closed, or if the active profile is not the one the
      // rows are for: a switch made in another tab moves currentProfileId and bumps nothing here.
      if (stale || untrack(held).profileId !== activeProfileId()) load(false)
    })
  )

  const isCurrent = () => {
    const h = held()
    return h.status === 'ready' && h.profileId === activeProfileId()
  }

  return {
    items: () => held().items,
    status: () => held().status,
    profileId: () => held().profileId,
    isCurrent,
    reload: () => {
      load(false)
    },
  }
}
