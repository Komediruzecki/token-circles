import type { Accessor } from 'solid-js'
import type { CardRoute } from '../../core/hashRoute'
import type { ThemeId } from '../../core/themes'
import type { MoneySnapshot } from '../inTheJar/data/readMoney'
import type { EntriesAvailability } from '../whereItWent/data/findEntries'
import type { ProfileSnapshot } from '../whereItWent/data/readProfile'
import type { DisplayMode } from '../whereItWent/model'

export type { CardRoute }

export interface KeptHandoff {
  id: string
  year: number
  per: 'month' | 'year'
  cents: number
  currency: string
  display: DisplayMode
}

export interface EntriesSource {
  availability: Accessor<EntriesAvailability | null>
  discover(): Promise<EntriesAvailability>
  profileId: Accessor<number | null>
  setProfileId(id: number): void
  entries(id: number): Promise<ProfileSnapshot>
  money(id: number): Promise<MoneySnapshot>
  refresh(): void
}

export interface PublicCardShellContext {
  route: Accessor<CardRoute>
  theme: Accessor<ThemeId>
  setTheme: (next: ThemeId) => void
  currency: Accessor<string>
  setCurrency: (next: string) => void
  mobile: Accessor<boolean>
  reducedMotion: Accessor<boolean>
  source: EntriesSource
  navigate: (next: CardRoute) => void
  preload: (next: CardRoute) => void
  switchError: Accessor<string | null>
  sendKeptToJar: (handoff: KeptHandoff) => void
  hasKeptInJar: (id: string) => boolean
  clearKeptInJar: () => void
  consumeKeptHandoff: () => KeptHandoff | null
  keptHandoffSeq: Accessor<number>
  registerCleanup: (fn: () => void) => void
}
