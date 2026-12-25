import { readDocumentLook } from '../publicCards/cardLooks'
import { MAX_JAR_LAYERS, MAX_LAYER_LABEL_CHARS } from './model'
import type { BuiltinGoodId, GoodId, JarInput, JarLayer } from './model'

const DRAFT_KEY = 'tc-in-the-jar'
const DRAFT_VERSION = 1

interface StoredJarDraft {
  v: number
  display: 'amounts' | 'shares'
  currency: string
  layers: JarLayer[]
  singleMode: boolean
  singleLabel: string
  singleCents: number | null
  goods: [GoodId, GoodId]
  priceOverrides: Partial<Record<BuiltinGoodId, number | null>>
  customGood: JarInput['customGood']
  appliedHandoffIds?: string[]
}

export interface RestoredJarDraft {
  input: JarInput
  appliedHandoffIds: string[]
}

const VALID_GOODS = new Set<GoodId>([
  'bread',
  'cookies',
  'milk',
  'coffee',
  'groceries',
  'rent',
  'custom',
])

export function saveJarDraft(input: JarInput, appliedHandoffIds: readonly string[] = []): void {
  if (input.realSource !== null) return
  try {
    const payload: StoredJarDraft = {
      v: DRAFT_VERSION,
      display: input.display,
      currency: input.currency,
      layers: input.layers.slice(0, MAX_JAR_LAYERS),
      singleMode: input.singleMode,
      singleLabel: input.singleLabel,
      singleCents: input.singleCents,
      goods: [input.goods[0], input.goods[1]],
      priceOverrides: input.priceOverrides,
      customGood: input.customGood,
      appliedHandoffIds: [...appliedHandoffIds],
    }
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(payload))
  } catch {
    // Storage unavailable
  }
}

export function clearJarDraft(): void {
  try {
    sessionStorage.removeItem(DRAFT_KEY)
  } catch {
    // Storage unavailable
  }
}

export function loadJarDraftWithMeta(): RestoredJarDraft | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<StoredJarDraft>
    if (parsed.v !== DRAFT_VERSION || !Array.isArray(parsed.layers)) return null
    const layers: JarLayer[] = parsed.layers
      .slice(0, MAX_JAR_LAYERS)
      .filter(
        (l): l is JarLayer =>
          Boolean(l) &&
          typeof l.id === 'string' &&
          typeof l.label === 'string' &&
          typeof l.cents === 'number' &&
          Number.isFinite(l.cents) &&
          l.cents >= 0
      )
      .map((l) => ({
        id: l.id,
        label: l.label.slice(0, MAX_LAYER_LABEL_CHARS),
        cents: Math.round(l.cents),
      }))
    if (layers.length === 0) return null
    const g0: GoodId = VALID_GOODS.has(parsed.goods?.[0] as GoodId) ? parsed.goods![0] : 'bread'
    const g1: GoodId = VALID_GOODS.has(parsed.goods?.[1] as GoodId) ? parsed.goods![1] : 'cookies'
    const appliedHandoffIds = Array.isArray(parsed.appliedHandoffIds)
      ? parsed.appliedHandoffIds.filter((x): x is string => typeof x === 'string' && x.length > 0)
      : []
    return {
      input: {
        theme: readDocumentLook() === 'light' ? 'light' : 'dark',
        display: parsed.display === 'shares' ? 'shares' : 'amounts',
        currency: typeof parsed.currency === 'string' && parsed.currency ? parsed.currency : 'EUR',
        layers,
        singleMode: Boolean(parsed.singleMode),
        singleLabel:
          typeof parsed.singleLabel === 'string' && parsed.singleLabel.trim()
            ? parsed.singleLabel.slice(0, MAX_LAYER_LABEL_CHARS)
            : 'Saved',
        singleCents:
          typeof parsed.singleCents === 'number' && Number.isFinite(parsed.singleCents)
            ? Math.max(0, Math.round(parsed.singleCents))
            : null,
        goods: [g0, g1],
        priceOverrides: parsed.priceOverrides ?? {},
        customGood: {
          name: typeof parsed.customGood?.name === 'string' ? parsed.customGood.name : '',
          unit: typeof parsed.customGood?.unit === 'string' ? parsed.customGood.unit : '',
          unitPlural:
            typeof parsed.customGood?.unitPlural === 'string' ? parsed.customGood.unitPlural : '',
          priceCents:
            typeof parsed.customGood?.priceCents === 'number' &&
            Number.isFinite(parsed.customGood.priceCents)
              ? Math.max(0, Math.round(parsed.customGood.priceCents))
              : null,
        },
        showSpendingRow: false,
        spendingPerMonthCents: null,
        goal: null,
        deficitNote: null,
        deficitNoteHidden: null,
        realSource: null,
      },
      appliedHandoffIds,
    }
  } catch {
    return null
  }
}

export function loadJarDraft(): JarInput | null {
  return loadJarDraftWithMeta()?.input ?? null
}
