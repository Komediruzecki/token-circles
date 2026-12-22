import type {
  CardInput,
  DisplayMode,
  GroupEntry,
  Per,
  PeriodMode,
  SubItem,
  ThemePolarity,
  Typed,
} from './model'

const DRAFT_KEY = 'tc-where-it-went'

interface SavedDraft {
  v: 1
  period: PeriodMode
  currency: string
  theme: ThemePolarity
  display: DisplayMode
  income: Typed | null
  groups: Array<{
    key: string
    typed: Typed | null
    items: Array<{ key: string; label: string; icon: string; typed: Typed; custom?: true }>
  }>
}

function isPer(v: unknown): v is Per {
  return v === 'month' || v === 'year'
}

function readTyped(raw: unknown): Typed | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as { cents?: unknown; per?: unknown }
  const cents =
    r.cents === null
      ? null
      : typeof r.cents === 'number' && Number.isFinite(r.cents) && r.cents >= 0
        ? r.cents
        : null
  return { cents, per: isPer(r.per) ? r.per : 'month' }
}

export function saveDraft(input: CardInput): void {
  try {
    const payload: SavedDraft = {
      v: 1,
      period: input.period,
      currency: input.currency,
      theme: input.theme,
      display: input.display,
      income: input.income.typed,
      groups: input.groups
        .filter((g) => !g.key.startsWith('cat:'))
        .map((g) => ({
          key: g.key,
          typed: g.typed,
          items: g.items
            .filter((item) => item.custom || item.typed.cents !== null)
            .map((item) => ({
              key: item.key,
              label: item.label,
              icon: item.icon,
              typed: item.typed,
              ...(item.custom ? { custom: true as const } : {}),
            })),
        })),
    }
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(payload))
  } catch {
    // Blocked sessionStorage: keep draft in memory only.
  }
}

export function loadDraft(baseGroups: GroupEntry[]): Partial<CardInput> | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<SavedDraft>
    if (parsed.v !== 1 || !Array.isArray(parsed.groups)) return null

    const savedByKey = new Map(parsed.groups.map((g) => [g.key, g]))
    const groups: GroupEntry[] = baseGroups.map((base) => {
      const saved = savedByKey.get(base.key)
      if (!saved) return base
      const savedItems = new Map((saved.items ?? []).map((i) => [i.key, i]))
      const mergedItems: SubItem[] = base.items.map((item) => {
        const hit = savedItems.get(item.key)
        const typed = hit ? readTyped(hit.typed) : null
        return typed ? { ...item, typed } : item
      })
      for (const extra of saved.items ?? []) {
        if (!extra.custom) continue
        const typed = readTyped(extra.typed)
        if (!typed) continue
        mergedItems.push({
          key: extra.key,
          label: extra.label,
          icon: extra.icon || 'tag',
          typed,
          custom: true,
        })
      }
      return {
        ...base,
        typed: readTyped(saved.typed),
        items: mergedItems,
      }
    })

    const hasAnyTyped =
      parsed.income?.cents !== null && parsed.income?.cents !== undefined
        ? true
        : groups.some(
            (g) =>
              (g.typed?.cents !== null && g.typed?.cents !== undefined) ||
              g.items.some((i) => i.typed.cents !== null)
          )
    if (!hasAnyTyped) return null

    return {
      period:
        parsed.period === 'month' || parsed.period === 'year' || parsed.period === 'both'
          ? parsed.period
          : 'both',
      currency:
        typeof parsed.currency === 'string' && /^[A-Z]{3}$/.test(parsed.currency)
          ? parsed.currency
          : 'EUR',
      theme: parsed.theme === 'light' ? 'light' : 'dark',
      display: parsed.display === 'shares' ? 'shares' : 'amounts',
      income: { typed: readTyped(parsed.income), real: null },
      groups,
    }
  } catch {
    return null
  }
}

export function clearDraft(): void {
  try {
    sessionStorage.removeItem(DRAFT_KEY)
  } catch {
    // Ignore blocked storage.
  }
}
