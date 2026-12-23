/**
 * Looks: prototype themes that sit on one of the two base themes. A look keeps data-theme at its
 * scheme ('dark' or 'light'), so every scheme-dependent rule in the app still applies, and names
 * itself in data-look, where its own token contract is set.
 */
export interface Look {
  id: string
  label: string
  scheme: 'light' | 'dark'
  /** The picker's disc: its ground and its light. */
  disc: string
  light: string
}

export const LOOKS: Look[] = [
  {
    id: 'night',
    label: 'Dark',
    scheme: 'dark',
    disc: 'radial-gradient(circle at 74% 6%,#2f6df0,#10307a 48%,#060b1d)',
    light: '#f6b162',
  },
  {
    id: 'dusk',
    label: 'Dusk',
    scheme: 'dark',
    disc: 'linear-gradient(180deg,#0e1640,#4a2f62 52%,#e08a86)',
    light: '#f2d26d',
  },
  {
    id: 'patina',
    label: 'Patina',
    scheme: 'dark',
    disc: 'radial-gradient(circle at 76% 4%,#b8703f,#3a2417 50%,#1d4338)',
    light: '#d08a5b',
  },
  {
    id: 'patina-light',
    label: 'Patina light',
    scheme: 'light',
    disc: 'radial-gradient(circle at 74% 6%,#e59a63,#f6dcc4 50%,#f6f3ec)',
    light: '#b0683a',
  },
]

export const lookById = (id: string | null): Look | undefined => LOOKS.find((l) => l.id === id)
