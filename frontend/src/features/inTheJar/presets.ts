import type { ThemePolarity } from '../whereItWent/model'
import type { JarInput, JarLayer } from './model'

export type JarPresetId = 'six-years' | 'first-10k' | 'rainy-day' | 'blank'

export interface JarPresetSpec {
  id: JarPresetId
  label: string
  currency: string
  singleMode: boolean
  singleLabel: string
  layers: readonly Omit<JarLayer, 'id'>[]
}

export const JAR_PRESETS: readonly JarPresetSpec[] = [
  {
    id: 'six-years',
    label: 'Six years',
    currency: 'EUR',
    singleMode: false,
    singleLabel: 'Saved',
    layers: [
      { label: '2021', cents: 310000 },
      { label: '2022', cents: 540000 },
      { label: '2023', cents: 430000 },
      { label: '2024', cents: 1650000 },
      { label: '2025', cents: 770000 },
      { label: '2026', cents: 1120000 },
    ],
  },
  {
    id: 'first-10k',
    label: 'First 10k',
    currency: 'EUR',
    singleMode: false,
    singleLabel: 'Saved',
    layers: [
      { label: '2024', cents: 190000 },
      { label: '2025', cents: 330000 },
      { label: '2026', cents: 480000 },
    ],
  },
  {
    id: 'rainy-day',
    label: 'Rainy day',
    currency: 'EUR',
    singleMode: true,
    singleLabel: 'Rainy day',
    layers: [{ label: 'Rainy day', cents: 500000 }],
  },
  {
    id: 'blank',
    label: 'Blank',
    currency: 'EUR',
    singleMode: false,
    singleLabel: 'Saved',
    layers: [{ label: String(new Date().getFullYear()), cents: 0 }],
  },
]

export function jarInputFromPreset(
  id: JarPresetId,
  opts?: { theme?: ThemePolarity; currency?: string; display?: 'amounts' | 'shares' }
): JarInput {
  const spec = JAR_PRESETS.find((p) => p.id === id) ?? JAR_PRESETS[0]!
  return {
    theme: opts?.theme ?? 'dark',
    display: opts?.display ?? 'amounts',
    currency: opts?.currency ?? spec.currency,
    layers: spec.layers.map((l, idx) => ({
      id: `layer-${idx + 1}`,
      label: l.label,
      cents: l.cents,
    })),
    singleMode: spec.singleMode,
    singleLabel: spec.singleLabel,
    singleCents: spec.singleMode ? (spec.layers[0]?.cents ?? 0) : null,
    goods: ['bread', 'cookies'],
    priceOverrides: {},
    customGood: { name: '', unit: '', unitPlural: '', priceCents: null },
    showSpendingRow: false,
    spendingPerMonthCents: null,
    goal: null,
    deficitNote: null,
    deficitNoteHidden: null,
    realSource: null,
  }
}
