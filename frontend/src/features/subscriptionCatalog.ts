/**
 * Subscription Catalog — a curated seed of common subscriptions so a user can
 * add ten at once instead of filling ten forms. Names are chosen to match the
 * brand system in `subscriptionBrands` (so each arrives with its mark, colour
 * and a sensible category), grouped by kind and searchable.
 *
 * Prices are TYPICAL starting points (per month, in the user's currency) meant
 * to be adjusted — never claimed as live. Services with well-known tiers carry
 * a `plans` list so the user can pick a preset (Claude Pro / Max, Netflix
 * Standard / Premium, Google One Basic / Premium / Ultra…) in one tap.
 */

export interface CatalogPlan {
  label: string
  price: number
}

export interface CatalogItem {
  name: string
  /** Typical monthly price — the default when no specific plan is chosen. */
  price: number
  /** The tier the price is for (e.g. "Workers Paid"), said beside a service without `plans`. */
  tier?: string
  /** The plans the service offers, one track under it once it is ticked. */
  plans?: CatalogPlan[]
  /** Candidate category names, tried in order against the user's categories. */
  categoryHints: string[]
}

/** What a part of the list is about. Its heading is in SubscriptionCatalogModal.messages.ts. */
export type CatalogGroupId =
  | 'streaming'
  | 'music'
  | 'storage'
  | 'software'
  | 'ai'
  | 'developer'
  | 'security'
  | 'gaming'
  | 'reading'
  | 'health'
  | 'utilities'

export interface CatalogGroup {
  id: CatalogGroupId
  items: CatalogItem[]
}

const SUBS = ['Subscriptions', 'Subscription', 'Entertainment']
const ENT = ['Entertainment', 'Subscriptions']
const HEALTH = ['Health', 'Fitness', 'Subscriptions']
const UTIL = ['Utilities', 'Subscriptions']
const DEV = ['Software', 'Subscriptions']
const SEC = ['Security', 'Software', 'Subscriptions']

export const SUBSCRIPTION_CATALOG: CatalogGroup[] = [
  {
    id: 'streaming',
    items: [
      {
        name: 'Netflix',
        price: 13.99,
        tier: 'Standard',
        plans: [
          { label: 'With ads', price: 5.99 },
          { label: 'Standard', price: 13.99 },
          { label: 'Premium', price: 19.99 },
        ],
        categoryHints: ENT,
      },
      {
        name: 'Disney+',
        price: 9.99,
        plans: [
          { label: 'With ads', price: 5.99 },
          { label: 'Standard', price: 9.99 },
          { label: 'Premium', price: 13.99 },
        ],
        categoryHints: ENT,
      },
      { name: 'Amazon Prime', price: 8.99, categoryHints: ENT },
      {
        name: 'HBO Max',
        price: 9.99,
        plans: [
          { label: 'With ads', price: 5.99 },
          { label: 'Standard', price: 9.99 },
          { label: 'Premium', price: 15.99 },
        ],
        categoryHints: ENT,
      },
      { name: 'Hulu', price: 7.99, categoryHints: ENT },
      {
        name: 'YouTube Premium',
        price: 12.99,
        plans: [
          { label: 'Individual', price: 12.99 },
          { label: 'Family', price: 19.99 },
          { label: 'Student', price: 7.99 },
        ],
        categoryHints: ENT,
      },
      { name: 'Apple TV+', price: 9.99, categoryHints: ENT },
      { name: 'Paramount+', price: 8.99, categoryHints: ENT },
      { name: 'Twitch', price: 8.99, categoryHints: ENT },
      {
        name: 'Crunchyroll',
        price: 7.99,
        tier: 'Fan',
        plans: [
          { label: 'Fan', price: 7.99 },
          { label: 'Mega Fan', price: 9.99 },
        ],
        categoryHints: ENT,
      },
    ],
  },
  {
    id: 'music',
    items: [
      {
        name: 'Spotify',
        price: 11.99,
        tier: 'Premium',
        plans: [
          { label: 'Individual', price: 11.99 },
          { label: 'Duo', price: 15.99 },
          { label: 'Family', price: 19.99 },
          { label: 'Student', price: 6.99 },
        ],
        categoryHints: ENT,
      },
      {
        name: 'Apple Music',
        price: 10.99,
        plans: [
          { label: 'Individual', price: 10.99 },
          { label: 'Family', price: 16.99 },
          { label: 'Student', price: 5.99 },
        ],
        categoryHints: ENT,
      },
      { name: 'YouTube Music', price: 10.99, categoryHints: ENT },
      { name: 'Tidal', price: 10.99, categoryHints: ENT },
    ],
  },
  {
    id: 'storage',
    items: [
      {
        name: 'iCloud+',
        price: 2.99,
        plans: [
          { label: '50 GB', price: 0.99 },
          { label: '200 GB', price: 2.99 },
          { label: '2 TB', price: 9.99 },
          { label: '6 TB', price: 29.99 },
        ],
        categoryHints: SUBS,
      },
      {
        name: 'Google One',
        price: 1.99,
        plans: [
          { label: 'Basic', price: 1.99 },
          { label: 'Premium', price: 9.99 },
          { label: 'AI Pro', price: 21.99 },
          { label: 'AI Ultra', price: 124.99 },
        ],
        categoryHints: SUBS,
      },
      {
        name: 'Dropbox',
        price: 11.99,
        plans: [
          { label: 'Plus', price: 11.99 },
          { label: 'Family', price: 19.99 },
        ],
        categoryHints: SUBS,
      },
      { name: 'OneDrive', price: 2.0, categoryHints: SUBS },
    ],
  },
  {
    id: 'software',
    items: [
      {
        name: 'Notion',
        price: 9.5,
        plans: [
          { label: 'Plus', price: 9.5 },
          { label: 'Business', price: 14.0 },
        ],
        categoryHints: SUBS,
      },
      { name: 'Adobe Creative Cloud', price: 59.99, categoryHints: SUBS },
      {
        name: 'Microsoft 365',
        price: 6.99,
        plans: [
          { label: 'Personal', price: 6.99 },
          { label: 'Family', price: 9.99 },
        ],
        categoryHints: SUBS,
      },
      { name: 'Google Workspace', price: 6.0, categoryHints: SUBS },
      { name: '1Password', price: 2.99, categoryHints: SUBS },
      { name: 'Grammarly', price: 12.0, categoryHints: SUBS },
      { name: 'Canva', price: 12.99, tier: 'Pro', categoryHints: SUBS },
      { name: 'Figma', price: 15.0, tier: 'Professional', categoryHints: SUBS },
    ],
  },
  {
    id: 'ai',
    items: [
      {
        name: 'ChatGPT',
        price: 22.0,
        tier: 'Plus',
        plans: [
          { label: 'Plus', price: 22.0 },
          { label: 'Pro', price: 200.0 },
        ],
        categoryHints: SUBS,
      },
      {
        name: 'Claude',
        price: 18.0,
        tier: 'Pro',
        plans: [
          { label: 'Pro', price: 18.0 },
          { label: 'Max 5×', price: 100.0 },
          { label: 'Max 20×', price: 200.0 },
        ],
        categoryHints: SUBS,
      },
      { name: 'GitHub Copilot', price: 10.0, categoryHints: SUBS },
      { name: 'Midjourney', price: 10.0, categoryHints: SUBS },
      { name: 'Perplexity', price: 20.0, tier: 'Pro', categoryHints: SUBS },
      {
        name: 'Cursor',
        price: 20.0,
        tier: 'Pro',
        plans: [
          { label: 'Pro', price: 20.0 },
          { label: 'Business', price: 40.0 },
        ],
        categoryHints: SUBS,
      },
      {
        name: 'Suno',
        price: 10.0,
        tier: 'Pro',
        plans: [
          { label: 'Pro', price: 10.0 },
          { label: 'Premier', price: 30.0 },
        ],
        categoryHints: SUBS,
      },
      { name: 'SoundVerse', price: 15.0, categoryHints: SUBS },
      {
        name: 'ElevenLabs',
        price: 5.0,
        tier: 'Starter',
        plans: [
          { label: 'Starter', price: 5.0 },
          { label: 'Creator', price: 22.0 },
          { label: 'Pro', price: 99.0 },
        ],
        categoryHints: SUBS,
      },
      {
        name: 'Runway',
        price: 15.0,
        tier: 'Standard',
        plans: [
          { label: 'Standard', price: 15.0 },
          { label: 'Pro', price: 35.0 },
        ],
        categoryHints: SUBS,
      },
    ],
  },
  {
    id: 'developer',
    items: [
      { name: 'RunPod', price: 10.0, categoryHints: DEV },
      {
        name: 'Resend',
        price: 20.0,
        tier: 'Pro',
        plans: [
          { label: 'Pro', price: 20.0 },
          { label: 'Scale', price: 90.0 },
        ],
        categoryHints: DEV,
      },
      { name: 'Vercel', price: 20.0, tier: 'Pro', categoryHints: DEV },
      { name: 'Cloudflare', price: 5.0, tier: 'Workers Paid', categoryHints: DEV },
      { name: 'Supabase', price: 25.0, tier: 'Pro', categoryHints: DEV },
      { name: 'Linear', price: 8.0, tier: 'Standard', categoryHints: DEV },
      { name: 'Sentry', price: 26.0, tier: 'Team', categoryHints: DEV },
      { name: 'Render', price: 19.0, tier: 'Professional', categoryHints: DEV },
    ],
  },
  {
    id: 'security',
    items: [
      {
        name: 'Proton',
        price: 9.99,
        tier: 'Unlimited',
        plans: [
          { label: 'Mail Plus', price: 3.99 },
          { label: 'Unlimited', price: 9.99 },
        ],
        categoryHints: SEC,
      },
      { name: 'NordVPN', price: 11.99, categoryHints: SEC },
      {
        name: 'Bitwarden',
        price: 0.83,
        tier: 'Premium',
        plans: [
          { label: 'Premium', price: 0.83 },
          { label: 'Families', price: 3.33 },
        ],
        categoryHints: SEC,
      },
    ],
  },
  {
    id: 'gaming',
    items: [
      {
        name: 'Xbox Game Pass',
        price: 12.99,
        plans: [
          { label: 'Core', price: 6.99 },
          { label: 'Standard', price: 12.99 },
          { label: 'Ultimate', price: 17.99 },
        ],
        categoryHints: ENT,
      },
      {
        name: 'PlayStation Plus',
        price: 8.99,
        plans: [
          { label: 'Essential', price: 8.99 },
          { label: 'Extra', price: 13.99 },
          { label: 'Premium', price: 16.99 },
        ],
        categoryHints: ENT,
      },
      { name: 'Nintendo Online', price: 3.99, categoryHints: ENT },
      { name: 'Discord Nitro', price: 9.99, categoryHints: ENT },
    ],
  },
  {
    id: 'reading',
    items: [
      { name: 'NYTimes', price: 4.25, categoryHints: SUBS },
      { name: 'Audible', price: 9.95, categoryHints: ENT },
      { name: 'Kindle Unlimited', price: 9.99, categoryHints: ENT },
      { name: 'Medium', price: 5.0, categoryHints: SUBS },
    ],
  },
  {
    id: 'health',
    items: [
      { name: 'Gym membership', price: 29.99, categoryHints: HEALTH },
      { name: 'Peloton', price: 12.99, categoryHints: HEALTH },
      { name: 'Strava', price: 11.99, categoryHints: HEALTH },
      { name: 'Headspace', price: 12.99, categoryHints: HEALTH },
      { name: 'Calm', price: 14.99, categoryHints: HEALTH },
    ],
  },
  {
    id: 'utilities',
    items: [
      { name: 'Internet', price: 45.0, categoryHints: UTIL },
      { name: 'Mobile plan', price: 25.0, categoryHints: UTIL },
    ],
  },
]

/** Flat list of every catalog item (handy for search + counts). */
export const CATALOG_ITEMS: CatalogItem[] = SUBSCRIPTION_CATALOG.flatMap((g) => g.items)
