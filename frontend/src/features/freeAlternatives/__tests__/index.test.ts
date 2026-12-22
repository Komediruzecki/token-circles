/**
 * The index of free alternatives (shared/freeAlternatives.json) and the rules that read it
 * (shared/freeAlternatives.ts): what the file may say, which bill it answers for, and when an
 * answer is too old to show. The rows here are invented names; nothing in this file asks the web
 * whether a link still opens (the monthly check does).
 */
import { describe, expect, it } from 'vitest'
import { answersFor, entryFor, recentlyChecked } from '../../../../../shared/freeAlternatives'
import data from '../../../../../shared/freeAlternatives.json'
import { matchBrand } from '../../subscriptionBrands'
import { CATALOG_ITEMS } from '../../subscriptionCatalog'
import type {
  FreeAlternatives,
  FreeAlternativesEntry,
} from '../../../../../shared/freeAlternatives'

const index = data as FreeAlternatives
const brandOf = (name: string) => matchBrand(name).displayName
const TODAY = '2027-01-31'
const HERE = { brandOf, today: TODAY, timeZone: 'Europe/Berlin' }

const entries = index.entries
const tools = Object.entries(index.tools)
const answerId = (name: string) => entryFor(index, name, brandOf)?.entry.id ?? null

/** Every sentence a person can read in the sheet, with where it stands. */
function sentences(): [string, string][] {
  const out: [string, string][] = []
  for (const [id, tool] of tools) out.push([`${id}.what`, tool.what])
  for (const entry of entries) {
    out.push([`${entry.id}.why`, entry.why])
    for (const plan of entry.freePlans) out.push([`${entry.id}.${plan.service}`, plan.what])
    for (const program of entry.programs) {
      out.push([`${entry.id}.${program.tool}.giveUp`, program.giveUp])
      out.push([`${entry.id}.${program.tool}.how`, program.how])
    }
  }
  return out
}

describe('what the index says', () => {
  it('names only programs it describes, and describes only programs it names', () => {
    const named = new Set(entries.flatMap((entry) => entry.programs.map((p) => p.tool)))
    expect([...named].filter((id) => !(id in index.tools))).toEqual([])
    expect(Object.keys(index.tools).filter((id) => !named.has(id))).toEqual([])
  })

  it('has at most four programs for a subscription, each once', () => {
    for (const entry of entries) {
      const ids = entry.programs.map((p) => p.tool)
      expect(ids.length, entry.id).toBeLessThanOrEqual(4)
      expect(new Set(ids).size, entry.id).toBe(ids.length)
    }
  })

  it('uses the words the sheet can draw for a verdict and an effort', () => {
    for (const entry of entries) {
      expect(['replaces', 'part', 'none'], entry.id).toContain(entry.verdict)
      for (const p of entry.programs)
        expect(['easy', 'evening', 'project'], `${entry.id}.${p.tool}`).toContain(p.move)
    }
  })

  it('links to pages over https, with nothing in the address that names who sent the visitor', () => {
    const links = [
      ...tools.flatMap(([, tool]) => (tool.source ? [tool.link, tool.source] : [tool.link])),
      ...entries.flatMap((entry) => entry.freePlans.map((plan) => plan.link)),
    ]
    for (const link of links) {
      const url = new URL(link)
      expect(url.protocol, link).toBe('https:')
      expect(url.username + url.password, link).toBe('')
      // A help page's language is the only parameter any of them needs.
      expect(
        [...url.searchParams.keys()].filter((key) => key !== 'hl'),
        link
      ).toEqual([])
    }
  })

  it('states no price: they change, and the bill says what this one costs', () => {
    const price = [/[€$£]/, /\d\s?(?:eur|usd|gbp|kn)\b/i, /\d\s?(?:euro|dollar|pound)/i]
    expect(sentences().filter(([, text]) => price.some((sign) => sign.test(text)))).toEqual([])
  })

  it('writes every answer out: whole sentences that stand without the one before', () => {
    const leans = [
      /^(?:the )?same\b/i,
      /\bas above\b/i,
      /\bditto\b/i,
      /\bof the (?:two|three|four)\b/i,
    ]
    // "Editing: it splits, merges and rotates" says what is left, not what is given up.
    const turnedRound = /: (?:it|they|you|there)\b/i
    for (const [where, text] of sentences()) {
      expect(text, where).toMatch(/^(?:[A-Z0-9]|iPhone).*\.$/)
      expect(
        leans.some((lean) => lean.test(text)),
        `${where}: ${text}`
      ).toBe(false)
      expect(turnedRound.test(text), `${where}: ${text}`).toBe(false)
    }
  })

  it("keeps to the app's voice", () => {
    const banned = [
      ...['calm', 'calmer', 'calmly', 'seamless', 'seamlessly', 'effortless', 'effortlessly'],
      ...['intuitive', 'powerful', 'delightful', 'elevate', 'empower', 'unlock', 'unlocks'],
      ...['journey', 'reimagine', 'curated', 'unfortunately', 'we', 'our', 'us'],
    ]
    const off = (text: string) =>
      /[—!]/.test(text) ||
      (text.toLowerCase().match(/[a-z]+/g) ?? []).some((w) => banned.includes(w))
    expect(sentences().filter(([, text]) => off(text))).toEqual([])
  })

  it('leaves out programs that work against the terms of the service they open', () => {
    // Players that open YouTube without its app, blockers offered as an answer to a paid plan, and
    // launchers that sign in to a shop in place of its own.
    const out = /newpipe|freetube|ublock|invidious|piped|yt-?dlp|revanced|heroic|legendary/i
    expect(tools.filter(([id, tool]) => out.test(`${id} ${tool.name} ${tool.link}`))).toEqual([])
  })
})

describe('which bill an entry answers for', () => {
  const CATALOGUE: Record<string, string | null> = {
    Netflix: 'streaming',
    'Disney+': 'streaming',
    'Amazon Prime': 'streaming',
    'HBO Max': 'streaming',
    Hulu: 'streaming',
    'YouTube Premium': 'youtube',
    'Apple TV+': 'streaming',
    'Paramount+': 'streaming',
    Twitch: null,
    Crunchyroll: 'streaming',
    Spotify: 'music',
    'Apple Music': 'music',
    'YouTube Music': 'music',
    Tidal: 'music',
    'iCloud+': 'icloud',
    'Google One': 'google-one',
    Dropbox: 'cloud-files',
    OneDrive: 'cloud-files',
    Notion: 'notion',
    'Adobe Creative Cloud': 'adobe-cc',
    'Microsoft 365': 'microsoft-365',
    'Google Workspace': null,
    '1Password': 'passwords',
    Grammarly: 'grammarly',
    Canva: 'canva',
    Figma: 'figma',
    ChatGPT: 'ai-chat',
    Claude: 'ai-chat',
    'GitHub Copilot': 'github-copilot',
    Midjourney: 'midjourney',
    Perplexity: 'ai-chat',
    Cursor: null,
    Suno: null,
    SoundVerse: null,
    ElevenLabs: 'elevenlabs',
    Runway: null,
    RunPod: null,
    Resend: null,
    Vercel: 'hosting',
    Cloudflare: null,
    Supabase: 'supabase',
    Linear: 'issues',
    Sentry: 'sentry',
    Render: 'hosting',
    Proton: null,
    NordVPN: 'vpn',
    Bitwarden: 'bitwarden',
    'Xbox Game Pass': 'game-pass',
    'PlayStation Plus': 'game-pass',
    'Nintendo Online': 'game-pass',
    'Discord Nitro': 'discord-nitro',
    NYTimes: 'news',
    Audible: 'audiobooks',
    'Kindle Unlimited': 'kindle-unlimited',
    Medium: 'news',
    'Gym membership': null,
    Peloton: null,
    Strava: 'strava',
    Headspace: 'meditation',
    Calm: 'meditation',
    Internet: null,
    'Mobile plan': null,
  }

  it('says for each of the catalogue’s names which entry answers, or that none does', () => {
    expect(Object.keys(CATALOGUE).sort()).toEqual(CATALOG_ITEMS.map((item) => item.name).sort())
    const answered = Object.fromEntries(CATALOG_ITEMS.map((i) => [i.name, answerId(i.name)]))
    expect(answered).toEqual(CATALOGUE)
  })

  // Names of other things that share a word, or part of one, with a subscription in the index.
  const NEAR_MISSES = [
    'Strong',
    'Strong Gym',
    'Stronghold Climbing',
    'Calm Dental Clinic',
    'Calm Waters Spa',
    'Max Fitness',
    'Maximilian Sample Gym',
    'Medium Storage Box',
    'Mediumweight Sample Co',
    'Linear Park Parking',
    'Render Home Insurance',
    'Sentry Alarm Service',
    'Sentry Insurance',
    'Zoom Car Wash',
    'Zoom Fitness Studio',
    'Tidal Wave Swim School',
    'Paramount Dental',
    'Notion Yoga Studio',
    'Notional Insurance',
    'Claude Sample Piano Lessons',
    'Discordia Theatre',
    'Postman Parcel Box',
    'Canvas Art Class',
    'Figmar Cleaning',
    'Keeper of the Garden',
    'Wallet Insurance',
    'Monarch Gym',
    'EON',
    'E.ON Energy',
    'Amazon Web Services',
    'Google Workspace',
    'Google Fiber',
    'Apple Arcade',
    'Applebee Lunch Club',
    'YouTube TV',
    'Disneyland Annual Pass',
    'Microsoft Azure',
    'Kindle',
    'Proton Mail',
    'Premium Parking',
    'Plus Supermarket Delivery',
  ]

  it('answers for none of forty names that only look alike', () => {
    expect(NEAR_MISSES.length).toBeGreaterThanOrEqual(40)
    expect(NEAR_MISSES.filter((name) => answerId(name) !== null)).toEqual([])
  })

  it('reads a name as a bank or a person writes it', () => {
    const cases: [string, string][] = [
      ['NETFLIX.COM', 'streaming'],
      ['PAYPAL *SPOTIFY', 'music'],
      ['Netflix (Example family)', 'streaming'],
      ['Disney Plus', 'streaming'],
      ['DISNEYPLUS', 'streaming'],
      ['GOOGLE*YOUTUBEPREMIUM', 'youtube'],
      ['YouTube Premium Family', 'youtube'],
      ['YouTube Music', 'music'],
      ['OPENAI *CHATGPT SUBSCR', 'ai-chat'],
      ['Claude Max', 'ai-chat'],
      ['CLAUDE.AI SUBSCRIPTION', 'ai-chat'],
      ['Google One AI Pro', 'google-one'],
      ['ZOOM.US 888-799-9666', 'zoom'],
      ['Zoom Pro monthly', 'zoom'],
      ['Calm Premium', 'meditation'],
      ['Vecernji list', 'news'],
      ['Večernji list', 'news'],
      ['Adobe Photoshop Lightroom', 'lightroom'],
      ['The New York Times', 'news'],
    ]
    expect(cases.map(([name]) => [name, answerId(name)])).toEqual(cases)
  })

  it('finds each of its own names, in its own entry, by the brand the bill’s icon has', () => {
    for (const entry of entries)
      for (const name of [...entry.names, ...(entry.exactNames ?? [])])
        expect(answerId(name), name).toBe(entry.id)
  })

  it("gives way to the app's own reading of the name", () => {
    // The icon beside the bill says one thing, so the row may not say another.
    const brands = (name: string) => (name === 'Evernote Sample' ? 'Netflix' : '')
    expect(entryFor(index, 'Evernote Sample', brands)).toBeNull()
    expect(entryFor(index, 'Evernote Sample', () => '')?.entry.id).toBe('evernote')
  })

  it("shows a service's own free plan only on a bill for that service", () => {
    const plan = (name: string) => answersFor(index, name, HERE)?.freePlan?.service ?? null
    expect(plan('Spotify')).toBe('Spotify Free')
    expect(plan('Tidal')).toBeNull()
    expect(plan('Apple Music')).toBeNull()
    expect(plan('Dropbox')).toBe('Dropbox')
    expect(plan('OneDrive')).toBe('OneDrive')
    expect(plan('Perplexity')).toBeNull()
  })
})

describe('what a bill’s sheet gets', () => {
  it('counts the free plan and the programs', () => {
    const youtube = answersFor(index, 'YouTube Premium', HERE)
    expect(youtube?.programs).toEqual([])
    expect(youtube?.count).toBe(1)
    const dropbox = answersFor(index, 'Dropbox', HERE)
    expect(dropbox?.count).toBe(1 + (dropbox?.programs.length ?? 0))
  })

  it('has something to show for every name', () => {
    for (const entry of entries.filter((e) => e.id !== 'pay-tv'))
      for (const name of [...entry.names, ...(entry.exactNames ?? [])])
        for (const timeZone of ['Europe/Zagreb', 'America/Los_Angeles', undefined])
          expect(answersFor(index, name, { ...HERE, timeZone })?.count ?? 0, name).toBeGreaterThan(
            0
          )
  })

  it('has the antenna answer, which is about Croatia, only there', () => {
    // EON TV, A1 TV and Telemach are sold in other countries too, where nothing in the entry holds.
    for (const name of ['MAXtv', 'EON TV', 'A1 TV', 'Telemach TV']) {
      const at = (timeZone: string | undefined) => answersFor(index, name, { ...HERE, timeZone })
      expect(at('Europe/Zagreb')?.programs.map((p) => p.tool.name)).toEqual(['TV by antenna'])
      for (const zone of ['Europe/Ljubljana', 'Europe/Belgrade', 'Europe/Sarajevo', undefined])
        expect(at(zone), `${name} in ${zone}`).toBeNull()
    }
  })

  it('says nothing about Croatia anywhere else', () => {
    const local = /Croat|Zagreb|\.hr\//
    const elsewhere = [
      ...Object.values(index.tools)
        .filter((tool) => !tool.onlyIn)
        .map((tool) => [tool.name, tool.what, tool.link]),
      ...entries.flatMap((entry) => [
        [entry.id, entry.why],
        ...entry.freePlans.map((plan) => [entry.id, plan.what, plan.link]),
        ...entry.programs
          .filter((program) => !index.tools[program.tool]?.onlyIn)
          .map((program) => [entry.id, program.giveUp, program.how]),
      ]),
    ]
    expect(elsewhere.filter((texts) => local.test(texts.join(' ')))).toEqual([])
  })

  it('offers a city library only where it is', () => {
    const programs = (timeZone: string | undefined) =>
      answersFor(index, 'Audible', { ...HERE, timeZone })?.programs.map((p) => p.tool.name)
    expect(programs('Europe/Zagreb')).toContain('Zagreb City Libraries')
    expect(programs('Europe/Zagreb')).not.toContain('Libby')
    expect(programs('America/Chicago')).toContain('Libby')
    expect(programs('America/Chicago')).not.toContain('Zagreb City Libraries')
    expect(programs(undefined)).toContain('Libby')
  })
})

describe('an answer older than twelve months', () => {
  const entry = (over: Partial<FreeAlternativesEntry>): FreeAlternatives => ({
    schemaVersion: 1,
    tools: {
      fresh: {
        name: 'Fresh',
        what: 'A.',
        link: 'https://example.org',
        runsOn: [],
        checkedOn: '2027-06-01',
      },
      stale: {
        name: 'Stale',
        what: 'B.',
        link: 'https://example.net',
        runsOn: [],
        checkedOn: '2026-01-31',
      },
    },
    entries: [
      {
        id: 'sample',
        names: ['Samplecast'],
        verdict: 'part',
        why: 'Why.',
        freePlans: [],
        programs: [
          { tool: 'fresh', giveUp: 'X.', move: 'easy', how: 'Y.' },
          { tool: 'stale', giveUp: 'X.', move: 'easy', how: 'Y.' },
        ],
        checkedOn: '2027-06-01',
        ...over,
      },
    ],
  })
  const at = (today: string, over: Partial<FreeAlternativesEntry> = {}) =>
    answersFor(entry(over), 'Samplecast', { brandOf: () => '', today })

  it('counts whole calendar months, on short months too', () => {
    expect(recentlyChecked('2026-12-22', '2027-12-22')).toBe(true)
    expect(recentlyChecked('2026-12-22', '2027-12-23')).toBe(false)
    expect(recentlyChecked('2026-01-31', '2027-01-31')).toBe(true)
    expect(recentlyChecked('2026-01-31', '2027-02-01')).toBe(false)
    expect(recentlyChecked('2028-02-29', '2029-02-28')).toBe(true)
    expect(recentlyChecked('2028-02-29', '2029-03-01')).toBe(false)
    expect(recentlyChecked('soon', '2027-01-01')).toBe(false)
  })

  it('is not shown', () => {
    expect(at('2028-06-01')).not.toBeNull()
    expect(at('2028-06-02')).toBeNull()
  })

  it('is left out when it is one program, and the count follows', () => {
    expect(at('2027-01-31', { checkedOn: '2026-12-22' })?.programs.map((p) => p.tool.name)).toEqual(
      ['Fresh', 'Stale']
    )
    const later = at('2027-02-01', { checkedOn: '2026-12-22' })
    expect(later?.programs.map((p) => p.tool.name)).toEqual(['Fresh'])
    expect(later?.count).toBe(1)
  })

  it('leaves no entry behind when nothing in it is recent', () => {
    const only = [{ tool: 'stale', giveUp: 'X.', move: 'easy' as const, how: 'Y.' }]
    expect(at('2027-02-01', { checkedOn: '2026-12-22', programs: only })).toBeNull()
  })

  it('says the oldest date of what it shows', () => {
    expect(at('2027-01-31', { checkedOn: '2026-12-22' })?.checkedOn).toBe('2026-01-31')
    expect(at('2027-02-01', { checkedOn: '2026-12-22' })?.checkedOn).toBe('2026-12-22')
  })
})
