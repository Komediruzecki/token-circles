interface HoldingRow {
  profile_id?: unknown
  marketValue?: unknown
}

/** The profile's holdings at what was paid for them, added up. The list covers the household. */
export function holdingsOf(rows: unknown, profileId: number): number | null {
  if (!Array.isArray(rows)) return null
  let sum = 0
  for (const row of rows as HoldingRow[]) {
    const owner = row.profile_id
    if (owner !== undefined && owner !== null && Number(owner) !== profileId) continue
    const value = Number(row.marketValue)
    if (Number.isFinite(value)) sum += value
  }
  return sum
}
