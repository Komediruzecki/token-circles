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
 * an example when it has a tier's name and another profile confirms they were made by one seed run:
 * every seed adds Low, Mid and High in that order, one after the other, so their ids are
 * consecutive. "Example Mid Income" with id n counts when "Example Low Income" is n - 1 or
 * "Example High Income" is n + 1. A profile the person named after an example gets the next free
 * id, which is never in such a run, so it stays the person's. A lone example left from such a seed
 * cannot be told from one the person made, and is kept as theirs. The first reset marks the
 * examples it finds, and from then on only the mark counts.
 */
import { DEMO_PROFILE_NAME } from '../demoMode'

export type ExampleTier = 'low' | 'mid' | 'high'

/** The tiers in the order the seed adds them. */
export const EXAMPLE_TIERS: readonly ExampleTier[] = ['low', 'mid', 'high']

/** A profile row as IndexedDB stores it. */
export interface StoredProfile {
  id: number
  name: string
  example_tier?: unknown
}

/** An example profile and its tier. */
export interface ExampleProfile {
  id: number
  name: string
  tier: ExampleTier
}

function isTier(value: unknown): value is ExampleTier {
  return value === 'low' || value === 'mid' || value === 'high'
}

/** The tier whose name `name` is, or null. */
export function tierOfName(name: unknown): ExampleTier | null {
  return EXAMPLE_TIERS.find((tier) => DEMO_PROFILE_NAME[tier] === name) ?? null
}

/** The example profiles among `profiles`, by the rule above, in id order. */
export function exampleProfilesAmong(profiles: readonly StoredProfile[]): ExampleProfile[] {
  const marked = profiles.some((p) => isTier(p.example_tier))
  const byId = new Map(profiles.map((p) => [p.id, p]))
  const examples: ExampleProfile[] = []
  for (const profile of profiles) {
    const tier = tierOfName(profile.name)
    if (tier === null) continue
    if (marked) {
      if (profile.example_tier === tier) examples.push({ id: profile.id, name: profile.name, tier })
      continue
    }
    const index = EXAMPLE_TIERS.indexOf(tier)
    const confirmed = EXAMPLE_TIERS.some((other, otherIndex) => {
      if (other === tier) return false
      const sibling = byId.get(profile.id - index + otherIndex)
      return sibling !== undefined && sibling.name === DEMO_PROFILE_NAME[other]
    })
    if (confirmed) examples.push({ id: profile.id, name: profile.name, tier })
  }
  return examples.sort((a, b) => a.id - b.id)
}

/**
 * The localStorage keys that belong to one profile, by the prefix its id follows. A reset deletes
 * them for the profiles it starts over, so the fresh copy does not open with the old one's recent
 * searches, read and dismissed activity, last account or bank import memory.
 *
 * The quick-entry list copies and the waiting entries (core/entryQueue.ts) are kept for accounts
 * only and never written in local-first, which is the only place the example data lives.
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
