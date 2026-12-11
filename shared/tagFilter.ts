/**
 * Shared helpers for `?tagId=` filtering across Dashboard, Analytics, and local-first storage.
 */

/**
 * Parse a `?tagId=` (or `?tag_id=`) query string parameter into a positive integer tag id,
 * or `null` when absent/blank/invalid.
 */
export function parseTagIdParam(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const id = Number(trimmed);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/**
 * Whether a local-first transaction carries `tagId` (checks both `tag_ids` and denormalized
 * `tags` array so rows written by older paths match identically).
 */
export function transactionHasTag(tx: object, tagId: number): boolean {
  const row = tx as { tag_ids?: readonly unknown[]; tags?: readonly unknown[] };
  if (Array.isArray(row.tag_ids) && row.tag_ids.includes(tagId)) return true;
  if (
    Array.isArray(row.tags) &&
    row.tags.some(
      (t) => t !== null && typeof t === 'object' && 'id' in t && (t as { id: unknown }).id === tagId
    )
  ) {
    return true;
  }
  return false;
}
