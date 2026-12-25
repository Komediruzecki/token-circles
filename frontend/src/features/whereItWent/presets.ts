import { GROUP_TEMPLATES } from './groups'
import type { ThemeId } from '../../core/themes'
import type { CardInput, DisplayMode, GroupEntry, GroupKey, PeriodMode } from './model'

export type PresetId = 'balanced' | 'tight' | 'overspent' | 'blank'

export interface PresetDefinition {
  id: PresetId
  label: string
  currency: string
  theme: ThemeId
  incomeMonthlyCents: number | null
  amountsMonthlyCents: Partial<Record<GroupKey, number>>
}

export const PRESETS: readonly PresetDefinition[] = [
  {
    id: 'balanced',
    label: 'Balanced',
    currency: 'EUR',
    theme: 'dark',
    incomeMonthlyCents: 460_000,
    amountsMonthlyCents: {
      housing: 135_000,
      food: 64_000,
      lifestyle: 41_000,
      transport: 32_000,
      bills: 29_000,
    },
  },
  {
    id: 'tight',
    label: 'Tight',
    currency: 'EUR',
    theme: 'light',
    incomeMonthlyCents: 320_000,
    amountsMonthlyCents: {
      housing: 113_000,
      food: 52_000,
      loans: 38_000,
      transport: 29_000,
      bills: 25_000,
      lifestyle: 23_000,
      health: 12_000,
    },
  },
  {
    id: 'overspent',
    label: 'Overspent',
    currency: 'EUR',
    theme: 'dark',
    incomeMonthlyCents: 480_000,
    amountsMonthlyCents: {
      housing: 190_000,
      food: 78_000,
      lifestyle: 69_000,
      loans: 54_000,
      transport: 52_000,
      bills: 41_000,
      health: 20_000,
    },
  },
  {
    id: 'blank',
    label: 'Blank',
    currency: 'EUR',
    theme: 'dark',
    incomeMonthlyCents: null,
    amountsMonthlyCents: {},
  },
]

export function createBlankGroups(): GroupEntry[] {
  return GROUP_TEMPLATES.map((tpl) => ({
    key: tpl.key,
    label: tpl.label,
    icon: tpl.icon,
    typed: null,
    real: null,
    items: tpl.items.map((item) => ({
      key: item.key,
      label: item.label,
      icon: item.icon,
      typed: { cents: null, per: 'month' },
    })),
  }))
}

export function cardInputFromPreset(
  id: PresetId,
  overrides?: {
    period?: PeriodMode
    theme?: ThemeId
    currency?: string
    display?: DisplayMode
  }
): CardInput {
  const preset = PRESETS.find((p) => p.id === id) ?? PRESETS[0]!
  const groups = createBlankGroups().map((g) => {
    const cents = preset.amountsMonthlyCents[g.key as GroupKey]
    if (cents === undefined) return g
    return {
      ...g,
      typed: { cents, per: 'month' as const },
    }
  })

  return {
    period: overrides?.period ?? 'both',
    currency: overrides?.currency ?? preset.currency,
    theme: overrides?.theme ?? preset.theme,
    display: overrides?.display ?? 'amounts',
    grouping: 'groups',
    income: {
      typed:
        preset.incomeMonthlyCents !== null
          ? { cents: preset.incomeMonthlyCents, per: 'month' }
          : null,
      real: null,
    },
    groups,
    realPeriod: null,
  }
}

export const PLACEHOLDER_MONTHLY_BY_GROUP: Readonly<Record<GroupKey, number>> = {
  housing: 1350,
  food: 640,
  transport: 320,
  bills: 290,
  health: 120,
  family: 180,
  lifestyle: 410,
  loans: 250,
  other: 90,
}
