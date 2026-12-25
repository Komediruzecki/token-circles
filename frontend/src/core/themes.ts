/**
 * The themes a person can choose in Settings, Appearance. Each is one stylesheet in styles/themes/
 * that sets the whole token contract under [data-theme='<id>'] (themes/README.md). `dark` is the
 * standard, and a device set to light gets `light`. Their names are in
 * features/settings/appearance.messages.ts.
 *
 * `data-scheme` on <html> says whether the theme in use is a dark one or a light one, for the rules
 * that hold for every dark theme. The entry chunk carries this file, so it stays this small.
 */
import type { ThemeChoice } from '../../../shared/accountStateKeys'

export type Scheme = 'dark' | 'light'
export type ThemeId = Exclude<ThemeChoice, 'device'>

export const THEMES: readonly { id: ThemeId; scheme: Scheme }[] = [
  { id: 'dark', scheme: 'dark' },
  { id: 'dusk', scheme: 'dark' },
  { id: 'patina', scheme: 'dark' },
  { id: 'light', scheme: 'light' },
]

export const isThemeId = (id: string | null | undefined): id is ThemeId =>
  THEMES.some((t) => t.id === id)

export const schemeOf = (id: string | null): Scheme =>
  THEMES.find((t) => t.id === id)?.scheme ?? 'dark'
