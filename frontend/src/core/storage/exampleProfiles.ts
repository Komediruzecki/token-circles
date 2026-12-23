/**
 * Which local profiles are the example profiles, the ones a reset of the example data may delete.
 *
 * The seed marks each example profile with its tier (`example_tier` on the profile row). A profile
 * is an example when it carries the mark AND still has its tier's name:
 *
 * - A profile the person made never carries the mark, so one that shares an example's name is the
 *   person's and is never deleted.
 * - An example the person renamed has stopped being one: the name is how every screen tells an
 *   example apart (the Example data strip, the profile menu, onboarding), and a person who renames
 *   "Example Mid Income" to "Our budget" has taken it over. It is kept, and a reset of all the
 *   examples brings a fresh Example Mid Income next to it.
 *
 * Browsers seeded before the mark existed have no marked profile at all. There a profile counts as
 * an example when it has a tier's name and another example-named profile was made in the same seed
 * run: in tier order (Low, then Mid, then High) and at most SEED_RUN_GAP_MS apart per tier step.
 * Every seed path there has been adds the three in one run, in that order: since 30 Oct 2026 in one
 * transaction (claimExampleProfiles, milliseconds apart), before that one after another with each
 * one's sample rows written in between (seconds apart). A backup restore keeps `created_at` while it
 * numbers the profiles again, which is why the time decides and not the id. A profile the person
 * named after an example is made later, by hand, so it is not in the run; one with no `created_at`
 * cannot be placed, and a lone example left from a seed cannot be told from one the person made:
 * both are kept as the person's. The first reset marks the examples it finds, and from then on only
 * the mark counts. A restore keeps the mark too (idb.ts importData).
 */
import { DEMO_PROFILE_NAME } from '../demoMode'

export type ExampleTier = 'low' | 'mid' | 'high'

/** The tiers in the order the seed adds them. */
export const EXAMPLE_TIERS: readonly ExampleTier[] = ['low', 'mid', 'high']

/** A profile row as IndexedDB stores it. */
export interface StoredProfile {
  id: number
  name: string
  created_at?: unknown
  example_tier?: unknown
}

/**
 * The longest gap between two tiers of one seed run. The slowest seed (before 30 Oct 2026) wrote one
 * profile's sample rows, a few hundred in a handful of transactions, between two profiles: seconds,
 * even on a slow phone. A person cannot delete an example and make a profile of their own with its
 * name in the same minute the app first opened, and a minute is the margin exampleEdits already
 * gives the seed.
 */
export const SEED_RUN_GAP_MS = 60_000

/** An example profile and its tier. */
export interface ExampleProfile {
  id: number
  name: string
  tier: ExampleTier
}

function isTier(value: unknown): value is ExampleTier {
  return value === 'low' || value === 'mid' || value === 'high'
}

/** A stored time in milliseconds, or null when there is none to read. */
function timeOf(value: unknown): number | null {
  if (typeof value !== 'string' || value === '') return null
  const time = Date.parse(value)
  return Number.isFinite(time) ? time : null
}

/** The tier whose name `name` is, or null. */
export function tierOfName(name: unknown): ExampleTier | null {
  return EXAMPLE_TIERS.find((tier) => DEMO_PROFILE_NAME[tier] === name) ?? null
}

/** The example profiles among `profiles`, by the rule above, in id order. */
export function exampleProfilesAmong(profiles: readonly StoredProfile[]): ExampleProfile[] {
  const marked = profiles.some((p) => isTier(p.example_tier))
  const examples: ExampleProfile[] = []
  for (const profile of profiles) {
    const tier = tierOfName(profile.name)
    if (tier === null) continue
    if (marked) {
      if (profile.example_tier === tier) examples.push({ id: profile.id, name: profile.name, tier })
      continue
    }
    const index = EXAMPLE_TIERS.indexOf(tier)
    const madeAt = timeOf(profile.created_at)
    const confirmed =
      madeAt !== null &&
      profiles.some((other) => {
        const otherTier = tierOfName(other.name)
        const otherAt = timeOf(other.created_at)
        if (other.id === profile.id || otherTier === null || otherTier === tier) return false
        if (otherAt === null) return false
        const steps = EXAMPLE_TIERS.indexOf(otherTier) - index
        // Later tiers are made after, earlier ones before, each step within the gap.
        const gap = (otherAt - madeAt) * Math.sign(steps)
        return gap >= 0 && gap <= SEED_RUN_GAP_MS * Math.abs(steps)
      })
    if (confirmed) examples.push({ id: profile.id, name: profile.name, tier })
  }
  return examples.sort((a, b) => a.id - b.id)
}

/**
 * The localStorage keys that belong to one profile, by the prefix its id follows. A reset of the
 * example data deletes them for the profiles it starts over, so the fresh copy does not open with
 * the old one's recent searches, read and dismissed activity, last account or bank import memory,
 * and deleting a profile deletes its own, with or without an account.
 *
 * The quick-entry list copies and the waiting entries (core/entryQueue.ts) are kept for accounts
 * only and never written in local-first. Deleting a profile takes the lists out by itself
 * (dropQuickListsOfProfile) and leaves the entries, which are the person's to save elsewhere.
 */
export const PROFILE_LOCAL_KEY_PREFIXES: readonly string[] = [
  'dashboard_recent_searches_v1:',
  'dashboard_activity_read_v1:',
  'dashboard_activity_dismissed_v1:',
  'lastAccountId:',
  'bankImportAccountMemory:',
  'bankImportCategoryRules:',
  'bankImportTransferRules:',
  'bankImportRuleGroup:',
  'bankImportLegacyDismissed:',
  'grossNetCalculatorSettings:local:',
  'rentBuyCalculatorSettings:local:',
]

/** Removes the localStorage keys of the profiles `ids`. */
export function forgetProfileLocalKeys(ids: Iterable<number>): void {
  for (const id of ids) {
    for (const prefix of PROFILE_LOCAL_KEY_PREFIXES) {
      try {
        localStorage.removeItem(`${prefix}${String(id)}`)
      } catch {
        // Storage refused: the stale key is harmless, the readers check what they find.
      }
    }
  }
}
