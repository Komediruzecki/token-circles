/**
 * Local-first IndexedDB helper for `?tagId=` filtering across Dashboard and Analytics.
 * Mirrors `worker/src/tag-filter.ts`: only tags owned by one of the selected profiles match.
 */
import { parseTagIdParam, transactionHasTag } from '../../../../../shared/tagFilter'
import { getDB } from '../idb'
import { adapter } from './helpers'

export function tagIdFromQuery(query?: URLSearchParams): number | null {
  if (!query) return null
  return parseTagIdParam(query.get('tagId') ?? query.get('tag_id'))
}

export async function filterTransactionsByTag<T extends object>(
  txns: readonly T[],
  tagId: number | null
): Promise<T[]> {
  if (tagId === null) return [...txns]
  const db = await getDB()
  const pids = adapter.getCurrentProfileIds()
  let ownsTag = false
  for (const pid of pids) {
    const tags = (await db.getAllFromIndex('tags', 'by_profile', pid)) as { id: number }[]
    if (tags.some((t) => t.id === tagId)) {
      ownsTag = true
      break
    }
  }
  if (!ownsTag) return []
  return txns.filter((t) => transactionHasTag(t, tagId))
}
