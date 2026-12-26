/**
 * Subscription Brand Mappings
 *
 * Modular brand system: each entry maps name keywords to a brand identity.
 * To add a brand, add one entry to BRAND_SPECS below with its brand colour (`hex`) and its mark:
 * a Simple Icons path (simpleIconPaths.ts) when Simple Icons has one, otherwise a drawn icon or a
 * monogram. What each theme draws the mark in is worked out from `hex` by brandInk.ts.
 */

/** @jsxImportSource solid-js */

import { brandInk, isNeutral, MARK_INK } from './brandInk'
import { SIMPLE_ICONS } from './simpleIconPaths'
import type { SUBSCRIPTIONS } from './dashboardRedesign/subscriptions.messages'
import type { SimpleIconSlug } from './simpleIconPaths'

export type BrandTone = 'mono' | 'color'

/** What kind of service a brand is. Dashboard has a word for each (subscriptions.messages.ts). */
type BrandCategory = Exclude<
  Parameters<typeof SUBSCRIPTIONS.filedUnder>[0],
  'Bills' | 'Subscriptions'
>

/** A brand as it is written down: its name, the words that find it, its colour and its mark. */
interface BrandSpec {
  keywords: string[]
  displayName: string
  /** The brand's own colour, #rrggbb (Simple Icons' record where it has the brand). */
  hex: string
  icon: () => any
  defaultCategory: BrandCategory
}

interface SubscriptionBrand extends BrandSpec {
  /** 'mono' for a black, white or grey brand colour, which has no hue to show. */
  tone: BrandTone
  /** Theme-safe color value (var(--text-primary) for mono brands; brand hex for chromatic). */
  color: string
  /** Theme-safe tile background (var(--bg-secondary) for mono brands; soft tint for chromatic). */
  bgColor: string
  /** The mark's colour on the dark theme: brandInk(hex, 'dark'). */
  darkColor: string
  /** The mark's colour on the light theme: brandInk(hex, 'light'). */
  lightColor: string
}

/* ── SVG Icons ── */

/** A Simple Icons mark (CC0-1.0, see simpleIconPaths.ts), drawn in the current colour. */
function simpleIcon(slug: SimpleIconSlug) {
  const path = SIMPLE_ICONS[slug].path
  return () => (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
      <path d={path} fill="currentColor" />
    </svg>
  )
}

function DisneyPlusIcon() {
  // A simple "D+" mark (the old path was an unrecognizable zigzag).
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
      <path
        fill-rule="evenodd"
        clip-rule="evenodd"
        d="M3 4h4.5a7 7 0 0 1 7 7 7 7 0 0 1-7 7H3V4zm3 3v8h1.5a4 4 0 0 0 4-4 4 4 0 0 0-4-4H6z"
        fill="currentColor"
      />
      <path d="M17.5 9h2v2.5H22v2h-2.5V16h-2v-2.5H15v-2h2.5V9z" fill="currentColor" />
    </svg>
  )
}

function HuluIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
      <rect x="3" y="5" width="5" height="14" rx="1" fill="currentColor" />
      <rect x="10" y="5" width="5" height="14" rx="1" fill="currentColor" />
      <rect x="17" y="5" width="5" height="14" rx="1" fill="currentColor" />
      <rect x="3" y="9" width="19" height="6" rx="1" fill="#fff" opacity="0.3" />
    </svg>
  )
}

function AmazonIcon() {
  // The signature a-to-z smile swoosh with an arrow tip (the old paths were an
  // incoherent blob). A lowercase "a" sits above it for recognizability.
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
      <path
        d="M12.5 4.5c-2 0-3.6.7-4.3 2l1.9.9c.4-.7 1.2-1.1 2.3-1.1 1.4 0 2.2.7 2.2 1.9v.4c-.7-.2-1.5-.3-2.3-.3-2.6 0-4.5 1.2-4.5 3.3 0 1.9 1.5 3.1 3.6 3.1 1.4 0 2.5-.5 3.2-1.4.1.4.3.8.6 1.1l1.8-1c-.3-.4-.5-1-.5-1.7V8.2c0-2.3-1.6-3.7-4-3.7zm2.1 6.3c0 1.5-1.2 2.5-2.7 2.5-1.1 0-1.8-.5-1.8-1.4 0-1 .9-1.6 2.4-1.6.8 0 1.5.2 2.1.4v.1z"
        fill="currentColor"
      />
      <path
        d="M3 15.5c3.3 3 7.9 4.5 12.2 4.5 2.5 0 5-.5 7-1.6"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
      />
      <path d="M22.9 16.7l-.8 3.3-2.6-1.8 3.4-1.5z" fill="currentColor" />
    </svg>
  )
}

function GoogleIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 48 48" fill="none">
      <path
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
        fill="#EA4335"
      />
      <path
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
        fill="#4285F4"
      />
      <path
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
        fill="#FBBC05"
      />
      <path
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
        fill="#34A853"
      />
    </svg>
  )
}

function MicrosoftIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
      <rect x="2" y="2" width="9.5" height="9.5" rx="1" fill="#F25022" />
      <rect x="12.5" y="2" width="9.5" height="9.5" rx="1" fill="#7FBA00" />
      <rect x="2" y="12.5" width="9.5" height="9.5" rx="1" fill="#00A4EF" />
      <rect x="12.5" y="12.5" width="9.5" height="9.5" rx="1" fill="#FFB900" />
    </svg>
  )
}

function OneDriveIcon() {
  // Simple cloud silhouette.
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
      <path
        d="M7.5 18.5h9.25a3.75 3.75 0 0 0 .57-7.46 5.5 5.5 0 0 0-10.6-1.16A4.25 4.25 0 0 0 7.5 18.5z"
        fill="currentColor"
      />
    </svg>
  )
}

function AdobeIcon() {
  // The Adobe "A": two outer wedges and a centered inner wedge.
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
      <path d="M9.2 3H3v18L9.2 3z" fill="currentColor" />
      <path d="M14.8 3H21v18L14.8 3z" fill="currentColor" />
      <path d="M12 8.2 16.3 21h-3l-1.1-3.2H9.3L12 8.2z" fill="currentColor" />
    </svg>
  )
}

function OpenAIIcon() {
  // Simplified hexagonal ring (nod to the knot mark).
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
      <path
        d="M12 3.2 19.6 7.6v8.8L12 20.8 4.4 16.4V7.6L12 3.2z"
        stroke="currentColor"
        stroke-width="1.9"
        stroke-linejoin="round"
      />
      <circle cx="12" cy="12" r="2.4" fill="currentColor" />
    </svg>
  )
}

function GenericSubscriptionIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
      <path
        d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  )
}

/** A clean monogram mark for mainstream brands without a bespoke logo. */
function LetterMark(ch: string) {
  return () => (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
      <text
        x="12"
        y="17"
        text-anchor="middle"
        font-family="ui-monospace, 'JetBrains Mono', monospace"
        font-size="15"
        font-weight="700"
        fill="currentColor"
      >
        {ch}
      </text>
    </svg>
  )
}

/* ── Brand Registry ── */

const ICONS: Record<string, () => any> = {
  netflix: simpleIcon('netflix'),
  youtube: simpleIcon('youtube'),
  spotify: simpleIcon('spotify'),
  disney: DisneyPlusIcon,
  hbo: simpleIcon('hbomax'),
  hulu: HuluIcon,
  amazon: AmazonIcon,
  google: GoogleIcon,
  apple: simpleIcon('apple'),
  microsoft: MicrosoftIcon,
  github: simpleIcon('github'),
  dropbox: simpleIcon('dropbox'),
  discord: simpleIcon('discord'),
  onedrive: OneDriveIcon,
  twitch: simpleIcon('twitch'),
  adobe: AdobeIcon,
  notion: simpleIcon('notion'),
  openai: OpenAIIcon,
  elevenlabs: simpleIcon('elevenlabs'),
  resend: simpleIcon('resend'),
  vercel: simpleIcon('vercel'),
  cloudflare: simpleIcon('cloudflare'),
  supabase: simpleIcon('supabase'),
}

const MONO_DARK = MARK_INK.dark
const MONO_LIGHT = MARK_INK.light

const BRAND_SPECS: BrandSpec[] = [
  {
    keywords: ['netflix'],
    displayName: 'Netflix',
    hex: SIMPLE_ICONS.netflix.hex,
    icon: simpleIcon('netflix'),
    defaultCategory: 'Streaming',
  },
  {
    // Before YouTube, whose words it shares.
    keywords: ['youtube music', 'yt music'],
    displayName: 'YouTube Music',
    hex: SIMPLE_ICONS.youtubemusic.hex,
    icon: simpleIcon('youtubemusic'),
    defaultCategory: 'Music',
  },
  {
    keywords: ['youtube', 'yt premium', 'youtube premium'],
    displayName: 'YouTube',
    hex: SIMPLE_ICONS.youtube.hex,
    icon: simpleIcon('youtube'),
    defaultCategory: 'Streaming',
  },
  {
    keywords: ['spotify'],
    displayName: 'Spotify',
    hex: SIMPLE_ICONS.spotify.hex,
    icon: simpleIcon('spotify'),
    defaultCategory: 'Music',
  },
  {
    keywords: ['disney', 'disney+', 'disney plus'],
    displayName: 'Disney+',
    hex: '#113CCF',
    icon: DisneyPlusIcon,
    defaultCategory: 'Streaming',
  },
  {
    keywords: ['hbo', 'hbo max', 'max'],
    displayName: 'HBO Max',
    hex: SIMPLE_ICONS.hbomax.hex,
    icon: simpleIcon('hbomax'),
    defaultCategory: 'Streaming',
  },
  {
    keywords: ['hulu'],
    displayName: 'Hulu',
    hex: '#1CE783',
    icon: HuluIcon,
    defaultCategory: 'Streaming',
  },
  {
    keywords: ['amazon prime', 'amazon', 'prime video'],
    displayName: 'Amazon Prime',
    hex: '#FF9900',
    icon: AmazonIcon,
    defaultCategory: 'Shopping',
  },
  {
    keywords: ['google', 'gmail', 'google one', 'google drive', 'google workspace'],
    displayName: 'Google',
    hex: '#4285F4',
    icon: GoogleIcon,
    defaultCategory: 'Cloud',
  },
  {
    // iCloud and Apple Music before Apple, so each gets its own mark.
    keywords: ['icloud'],
    displayName: 'iCloud',
    hex: SIMPLE_ICONS.icloud.hex,
    icon: simpleIcon('icloud'),
    defaultCategory: 'Cloud',
  },
  {
    keywords: ['apple music'],
    displayName: 'Apple Music',
    hex: SIMPLE_ICONS.applemusic.hex,
    icon: simpleIcon('applemusic'),
    defaultCategory: 'Music',
  },
  {
    keywords: ['apple', 'apple tv', 'apple tv+'],
    displayName: 'Apple',
    hex: SIMPLE_ICONS.apple.hex,
    icon: simpleIcon('apple'),
    defaultCategory: 'Cloud',
  },
  {
    // Before the Microsoft entry so "OneDrive" gets the cloud, not the four squares.
    keywords: ['onedrive'],
    displayName: 'OneDrive',
    hex: '#0078D4',
    icon: OneDriveIcon,
    defaultCategory: 'Cloud',
  },
  {
    keywords: ['microsoft', 'office 365', 'xbox', 'xbox live', 'xbox game pass'],
    displayName: 'Microsoft',
    hex: '#00A4EF',
    icon: MicrosoftIcon,
    defaultCategory: 'Software',
  },
  {
    keywords: ['github', 'gitlab'],
    displayName: 'GitHub',
    hex: SIMPLE_ICONS.github.hex,
    icon: simpleIcon('github'),
    defaultCategory: 'Development',
  },
  {
    keywords: ['dropbox'],
    displayName: 'Dropbox',
    hex: SIMPLE_ICONS.dropbox.hex,
    icon: simpleIcon('dropbox'),
    defaultCategory: 'Cloud',
  },
  {
    keywords: ['discord'],
    displayName: 'Discord',
    hex: SIMPLE_ICONS.discord.hex,
    icon: simpleIcon('discord'),
    defaultCategory: 'Communication',
  },
  {
    keywords: ['twitch'],
    displayName: 'Twitch',
    hex: SIMPLE_ICONS.twitch.hex,
    icon: simpleIcon('twitch'),
    defaultCategory: 'Streaming',
  },
  {
    keywords: ['adobe', 'creative cloud', 'photoshop', 'lightroom'],
    displayName: 'Adobe',
    hex: '#FA0F00',
    icon: AdobeIcon,
    defaultCategory: 'Software',
  },
  {
    keywords: ['notion'],
    displayName: 'Notion',
    hex: SIMPLE_ICONS.notion.hex,
    icon: simpleIcon('notion'),
    defaultCategory: 'Software',
  },
  {
    keywords: ['chatgpt', 'openai'],
    displayName: 'ChatGPT',
    hex: '#000000',
    icon: OpenAIIcon,
    defaultCategory: 'AI',
  },
  {
    keywords: ['claude', 'anthropic'],
    displayName: 'Claude',
    hex: SIMPLE_ICONS.claude.hex,
    icon: simpleIcon('claude'),
    defaultCategory: 'AI',
  },
  {
    keywords: ['midjourney'],
    displayName: 'Midjourney',
    hex: '#8b7cf6',
    icon: LetterMark('M'),
    defaultCategory: 'AI',
  },
  {
    keywords: ['paramount'],
    displayName: 'Paramount+',
    hex: SIMPLE_ICONS.paramountplus.hex,
    icon: simpleIcon('paramountplus'),
    defaultCategory: 'Streaming',
  },
  {
    keywords: ['tidal'],
    displayName: 'Tidal',
    hex: SIMPLE_ICONS.tidal.hex,
    icon: simpleIcon('tidal'),
    defaultCategory: 'Music',
  },
  {
    keywords: ['playstation', 'ps plus', 'ps5', 'psn'],
    displayName: 'PlayStation',
    hex: SIMPLE_ICONS.playstation.hex,
    icon: simpleIcon('playstation'),
    defaultCategory: 'Gaming',
  },
  {
    keywords: ['nintendo', 'switch online'],
    displayName: 'Nintendo',
    hex: '#E60012',
    icon: LetterMark('N'),
    defaultCategory: 'Gaming',
  },
  {
    keywords: ['steam'],
    displayName: 'Steam',
    hex: SIMPLE_ICONS.steam.hex,
    icon: simpleIcon('steam'),
    defaultCategory: 'Gaming',
  },
  {
    keywords: ['audible'],
    displayName: 'Audible',
    hex: SIMPLE_ICONS.audible.hex,
    icon: simpleIcon('audible'),
    defaultCategory: 'Books',
  },
  {
    keywords: ['kindle'],
    displayName: 'Kindle',
    hex: '#FF9E0F',
    icon: LetterMark('K'),
    defaultCategory: 'Books',
  },
  {
    keywords: ['grammarly'],
    displayName: 'Grammarly',
    hex: SIMPLE_ICONS.grammarly.hex,
    icon: simpleIcon('grammarly'),
    defaultCategory: 'Software',
  },
  {
    keywords: ['1password'],
    displayName: '1Password',
    hex: SIMPLE_ICONS['1password'].hex,
    icon: simpleIcon('1password'),
    defaultCategory: 'Software',
  },
  {
    keywords: ['peloton'],
    displayName: 'Peloton',
    hex: SIMPLE_ICONS.peloton.hex,
    icon: simpleIcon('peloton'),
    defaultCategory: 'Fitness',
  },
  {
    keywords: ['strava'],
    displayName: 'Strava',
    hex: SIMPLE_ICONS.strava.hex,
    icon: simpleIcon('strava'),
    defaultCategory: 'Fitness',
  },
  {
    keywords: ['headspace'],
    displayName: 'Headspace',
    hex: SIMPLE_ICONS.headspace.hex,
    icon: simpleIcon('headspace'),
    defaultCategory: 'Fitness',
  },
  {
    keywords: ['calm'],
    displayName: 'Calm',
    hex: '#4c86f4',
    icon: LetterMark('C'),
    defaultCategory: 'Fitness',
  },
  {
    keywords: ['nytimes', 'new york times'],
    displayName: 'NY Times',
    hex: SIMPLE_ICONS.newyorktimes.hex,
    icon: simpleIcon('newyorktimes'),
    defaultCategory: 'News',
  },
  {
    keywords: ['medium'],
    displayName: 'Medium',
    hex: SIMPLE_ICONS.medium.hex,
    icon: simpleIcon('medium'),
    defaultCategory: 'News',
  },

  /* ── AI, developer & privacy tools ── */
  {
    keywords: ['perplexity'],
    displayName: 'Perplexity',
    hex: SIMPLE_ICONS.perplexity.hex,
    icon: simpleIcon('perplexity'),
    defaultCategory: 'AI',
  },
  {
    keywords: ['cursor'],
    displayName: 'Cursor',
    hex: SIMPLE_ICONS.cursor.hex,
    icon: simpleIcon('cursor'),
    defaultCategory: 'AI',
  },
  {
    keywords: ['suno'],
    displayName: 'Suno',
    hex: SIMPLE_ICONS.suno.hex,
    icon: simpleIcon('suno'),
    defaultCategory: 'AI',
  },
  {
    keywords: ['soundverse'],
    displayName: 'SoundVerse',
    hex: '#8B5CF6',
    icon: LetterMark('SV'),
    defaultCategory: 'AI',
  },
  {
    keywords: ['elevenlabs', 'eleven labs', '11labs', '11 labs'],
    displayName: 'ElevenLabs',
    hex: SIMPLE_ICONS.elevenlabs.hex,
    icon: simpleIcon('elevenlabs'),
    defaultCategory: 'AI',
  },
  {
    keywords: ['runway'],
    displayName: 'Runway',
    hex: '#E5484D',
    icon: LetterMark('R'),
    defaultCategory: 'AI',
  },
  {
    keywords: ['runpod', 'run pod'],
    displayName: 'RunPod',
    hex: '#7C3AED',
    icon: LetterMark('RP'),
    defaultCategory: 'Development',
  },
  {
    keywords: ['resend'],
    displayName: 'Resend',
    hex: SIMPLE_ICONS.resend.hex,
    icon: simpleIcon('resend'),
    defaultCategory: 'Development',
  },
  {
    keywords: ['vercel'],
    displayName: 'Vercel',
    hex: SIMPLE_ICONS.vercel.hex,
    icon: simpleIcon('vercel'),
    defaultCategory: 'Development',
  },
  {
    keywords: ['cloudflare'],
    displayName: 'Cloudflare',
    hex: SIMPLE_ICONS.cloudflare.hex,
    icon: simpleIcon('cloudflare'),
    defaultCategory: 'Development',
  },
  {
    keywords: ['supabase'],
    displayName: 'Supabase',
    hex: SIMPLE_ICONS.supabase.hex,
    icon: simpleIcon('supabase'),
    defaultCategory: 'Development',
  },
  {
    keywords: ['linear'],
    displayName: 'Linear',
    hex: SIMPLE_ICONS.linear.hex,
    icon: simpleIcon('linear'),
    defaultCategory: 'Development',
  },
  {
    keywords: ['sentry'],
    displayName: 'Sentry',
    hex: SIMPLE_ICONS.sentry.hex,
    icon: simpleIcon('sentry'),
    defaultCategory: 'Development',
  },
  {
    keywords: ['render'],
    displayName: 'Render',
    hex: SIMPLE_ICONS.render.hex,
    icon: simpleIcon('render'),
    defaultCategory: 'Development',
  },
  {
    keywords: ['proton', 'protonmail', 'proton mail', 'protonvpn', 'proton vpn'],
    displayName: 'Proton',
    hex: SIMPLE_ICONS.proton.hex,
    icon: simpleIcon('proton'),
    defaultCategory: 'Security',
  },
  {
    keywords: ['nordvpn', 'nord vpn'],
    displayName: 'NordVPN',
    hex: SIMPLE_ICONS.nordvpn.hex,
    icon: simpleIcon('nordvpn'),
    defaultCategory: 'Security',
  },
  {
    keywords: ['bitwarden'],
    displayName: 'Bitwarden',
    hex: SIMPLE_ICONS.bitwarden.hex,
    icon: simpleIcon('bitwarden'),
    defaultCategory: 'Security',
  },
  {
    keywords: ['canva'],
    displayName: 'Canva',
    hex: '#00C4CC',
    icon: LetterMark('C'),
    defaultCategory: 'Software',
  },
  {
    keywords: ['figma'],
    displayName: 'Figma',
    hex: SIMPLE_ICONS.figma.hex,
    icon: simpleIcon('figma'),
    defaultCategory: 'Software',
  },
  {
    keywords: ['crunchyroll', 'crunchy roll'],
    displayName: 'Crunchyroll',
    hex: SIMPLE_ICONS.crunchyroll.hex,
    icon: simpleIcon('crunchyroll'),
    defaultCategory: 'Streaming',
  },
]

/** Each brand with what its colour means on screen, worked out once from its `hex`. */
const BRANDS: SubscriptionBrand[] = BRAND_SPECS.map((spec) => {
  const mono = isNeutral(spec.hex)
  return {
    ...spec,
    tone: mono ? 'mono' : 'color',
    color: mono ? 'var(--text-primary)' : spec.hex,
    bgColor: mono ? 'var(--bg-secondary)' : tint(spec.hex),
    darkColor: brandInk(spec.hex, 'dark'),
    lightColor: brandInk(spec.hex, 'light'),
  }
})

/** The brand colour at 8%, the soft tile tint a chromatic brand had. */
function tint(hex: string): string {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},0.08)`
}

/* ── Public API ── */

export interface SubscriptionBrandMatch {
  displayName: string
  tone: BrandTone
  color: string
  bgColor: string
  darkColor: string
  lightColor: string
  icon: () => any
  defaultCategory: BrandCategory
}

const FALLBACK: SubscriptionBrandMatch = {
  displayName: '',
  tone: 'mono',
  color: 'var(--text-primary)',
  bgColor: 'var(--bg-secondary)',
  darkColor: MONO_DARK,
  lightColor: MONO_LIGHT,
  icon: GenericSubscriptionIcon,
  defaultCategory: 'Other',
}

/**
 * Brand keywords that are also ordinary words, or a word many plans share: "Claude Max" is not HBO
 * Max, and a "Medium" plan is not the Medium app. Such a word names its brand only when no other
 * brand's keyword is in the name, and only as a whole word. matchMerchant (the subscription scan)
 * follows the same rule.
 */
export const SHARED_WORDS: ReadonlySet<string> = new Set([
  'max',
  'medium',
  'calm',
  'steam',
  'kindle',
  'resend',
  'render',
  'linear',
  'runway',
])

/** Whether `word` stands in `text` as a word of its own, not inside a longer one. */
function hasWholeWord(text: string, word: string): boolean {
  let at = text.indexOf(word)
  while (at !== -1) {
    const before = at === 0 ? '' : text.charAt(at - 1)
    const after = text.charAt(at + word.length)
    if (!/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)) return true
    at = text.indexOf(word, at + 1)
  }
  return false
}

/** The brand `lower` names: by a keyword of its own first, by a shared word only after that. */
function brandFor(lower: string): SubscriptionBrand | undefined {
  for (const brand of BRANDS) {
    if (brand.keywords.some((kw) => !SHARED_WORDS.has(kw) && lower.includes(kw))) return brand
  }
  for (const brand of BRANDS) {
    if (brand.keywords.some((kw) => SHARED_WORDS.has(kw) && hasWholeWord(lower, kw))) return brand
  }
  return undefined
}

/**
 * Match a subscription name to a known brand.
 * Returns brand identity info or a sensible fallback.
 */
export function matchBrand(name: string, categoryColor?: string): SubscriptionBrandMatch {
  const brand = brandFor(name.toLowerCase().trim())
  if (brand) {
    return {
      displayName: brand.displayName,
      tone: brand.tone,
      color: brand.color,
      bgColor: brand.bgColor,
      darkColor: brand.darkColor,
      lightColor: brand.lightColor,
      icon: brand.icon,
      defaultCategory: brand.defaultCategory,
    }
  }
  return {
    ...FALLBACK,
    color: categoryColor || FALLBACK.color,
    bgColor: categoryColor
      ? categoryColor
          .replace(')', ',0.08)')
          .replace('rgb', 'rgba')
          .replace(/rgba\(([^,]+,[^,]+,[^,]+),/, 'rgba($1,')
      : FALLBACK.bgColor,
  }
}

export { BRANDS, GenericSubscriptionIcon, ICONS }
export type { SubscriptionBrand }
