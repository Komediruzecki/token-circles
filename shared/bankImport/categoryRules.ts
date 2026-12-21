/**
 * Bank statement import — keyword → category rule engine.
 *
 * A TypeScript port of the Apps Script `mapCategoriesToTransactions`: match a
 * transaction's text (description / counterparty) against an ordered list of
 * keyword rules and assign the first hit. The default rule set below is a small,
 * sensible seed derived from real Croatian statements; it is meant to be
 * edited/extended in-app (persistence lives in the rules store, not here).
 *
 * A rule's category is a name a newcomer's first import offers to create, so it is a default
 * category or a general name: never someone's own label, and never a second name for a default.
 * A rule that gave another name before lists it in `formerly`, oldest first, and keeps it there
 * for good: a space that has a category under that name keeps getting the rule's rows there
 * (`ruleCategory`). Renaming a rule means adding the name it gave to the end of its `formerly`.
 */
import type { CategoryRule, CategoryRuleSet } from './types';

const fold = (name: string): string => name.trim().toLowerCase();

/**
 * A keyword as the matcher reads it: its text, lowercased and trimmed, and whether the match must
 * start a word, end one, or both.
 *
 * A plain keyword matches anywhere, inside a longer word too, so a stem like 'osiguranj' finds
 * 'OSIGURANJE' and 'OSIGURANJA'. Square brackets bound it: `[plaća]` matches 'PLAĆA' as a word of
 * its own but not the start of 'PLAĆANJE', `[esso` only where a word starts (not 'ESPRESSO'), and
 * `spar]` only where a word ends ('INTERSPAR', not 'SPARKASSE'). A word is a run of letters and
 * combining marks in any script, so 'ć' and 'Ü' are inside a word (JS `\b` knows only ASCII
 * letters). A digit is not: card descriptors glue a store number or a date to the name, and
 * 'SPAR1234' or 'ZET0042' is still SPAR and ZET. A bracket with nothing inside it, '[' or '[]', stays a
 * plain keyword.
 */
export interface KeywordPattern {
  text: string;
  wordStart: boolean;
  wordEnd: boolean;
}

/**
 * The built-in keywords that are bounded since 6.0.1, as the built-in rules hold them now. Rule
 * sets saved before hold them plain: a person's rules are saved as a full copy, and so is a rules
 * file. A plain keyword equal to one of these reads as its bounded form wherever it is, so a saved
 * 'plaća' stops matching 'PLAĆANJE' too. Only the keyword exactly: 'plaća' alone, not 'neto
 * plaća'. A test keeps this list and the built-in rules in step.
 */
export const BOUNDED_BUILT_IN_KEYWORDS: readonly string[] = [
  '[plaća]',
  '[plaće]',
  '[plaću]',
  '[plaći]',
  '[plaćom]',
  '[plaćama]',
  '[placa]',
  '[placu]',
  '[placom]',
  'spar]',
  '[zet]',
  '[hak]',
  '[enc]',
  '[hep]',
  '[uber]',
  '[aldi',
  '[esso',
  '[wise',
  'revolut]',
  'hospital]',
  '[toll',
  'boots]',
  '[dental',
];

function boundsOf(keyword: string): KeywordPattern {
  const plain = keyword.trim().toLowerCase();
  let text = plain;
  const wordStart = text.startsWith('[');
  if (wordStart) text = text.slice(1);
  const wordEnd = text.endsWith(']');
  if (wordEnd) text = text.slice(0, -1);
  text = text.trim();
  if (!text || (!wordStart && !wordEnd)) return { text: plain, wordStart: false, wordEnd: false };
  return { text, wordStart, wordEnd };
}

const BOUNDED_BY_TEXT = new Map(
  BOUNDED_BUILT_IN_KEYWORDS.map((keyword) => {
    const pattern = boundsOf(keyword);
    return [pattern.text, pattern] as const;
  })
);

/** How the matcher reads `keyword` (KeywordPattern, BOUNDED_BUILT_IN_KEYWORDS). */
export function readKeyword(keyword: string): KeywordPattern {
  const pattern = boundsOf(keyword);
  if (pattern.wordStart || pattern.wordEnd) return pattern;
  return BOUNDED_BY_TEXT.get(pattern.text) ?? pattern;
}

/**
 * One spelling for keywords the matcher reads alike: 'plaća' and '[plaća]', 'PLAĆA' and 'plaća'.
 * The rules merge and compare keywords by it.
 */
export function keywordKey(keyword: string): string {
  const { text, wordStart, wordEnd } = readKeyword(keyword);
  return `${wordStart ? '[' : ''}${text}${wordEnd ? ']' : ''}`;
}

const WORD_CHAR = '[\\p{L}\\p{M}]';
const boundedMatchers = new Map<string, RegExp>();

/**
 * The length of `keyword` where it matches `lowerText` (already lowercased), 0 where it does not.
 * The length is the keyword's text without its brackets, so `[plaća]` counts as long as 'plaća'.
 */
export function keywordMatchLength(lowerText: string, keyword: string): number {
  const pattern = readKeyword(keyword);
  if (!pattern.text) return 0;
  if (!pattern.wordStart && !pattern.wordEnd) {
    return lowerText.includes(pattern.text) ? pattern.text.length : 0;
  }
  const key = keywordKey(keyword);
  let matcher = boundedMatchers.get(key);
  if (!matcher) {
    const escaped = pattern.text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
    matcher = new RegExp(
      `${pattern.wordStart ? `(?<!${WORD_CHAR})` : ''}${escaped}${pattern.wordEnd ? `(?!${WORD_CHAR})` : ''}`,
      'u'
    );
    boundedMatchers.set(key, matcher);
  }
  return matcher.test(lowerText) ? pattern.text.length : 0;
}

/**
 * The keyword of `rule` that matches `text` and is longest, or null if none does. A tie keeps the
 * one listed first.
 */
export function matchedKeyword(text: string, rule: CategoryRule): string | null {
  const s = text.toLowerCase();
  let best: string | null = null;
  let bestLen = 0;
  for (const kw of rule.keywords) {
    const len = keywordMatchLength(s, kw);
    if (len > bestLen) {
      best = kw;
      bestLen = len;
    }
  }
  return best;
}

/**
 * The rule whose **longest** matching keyword appears in `text`, or null if none
 * does. The longest keyword wins (most specific), so a rule with `"spar food & fuel"`
 * beats one with `"spar"` even if the latter is listed first; rule order only
 * breaks exact-length ties. Matching is case-insensitive, a substring unless the keyword is
 * bounded (KeywordPattern).
 *
 * Given `accept`, only the keywords it accepts count: the longest match among them wins, so a row
 * whose longest match is a rule it cannot take goes on to the next best rule it can.
 */
export function matchRule(
  text: string,
  rules: CategoryRuleSet,
  accept?: (rule: CategoryRule, keyword: string) => boolean
): CategoryRule | null {
  return matchKeyword(text, rules, accept)?.rule ?? null;
}

/** `matchRule`, with the keyword that matched. */
export function matchKeyword(
  text: string,
  rules: CategoryRuleSet,
  accept?: (rule: CategoryRule, keyword: string) => boolean
): { rule: CategoryRule; keyword: string } | null {
  const s = text.toLowerCase();
  if (!s.trim()) return null;
  let best: { rule: CategoryRule; keyword: string } | null = null;
  let bestLen = 0;
  for (const rule of rules) {
    for (const kw of rule.keywords) {
      const len = keywordMatchLength(s, kw);
      // Strict `>` keeps the first rule on a length tie (stable, order = priority).
      if (len > bestLen && (!accept || accept(rule, kw))) {
        best = { rule, keyword: kw };
        bestLen = len;
      }
    }
  }
  return best;
}

/**
 * The category `rule` files a row under in a space whose categories are named `categoryNames`:
 * the first of the names it gave before (`formerly`, oldest first) that the space has a category
 * under, as the space spells it, and otherwise the name it gives now. Names match case-blind and
 * trimmed, like every import match.
 *
 * This is what lets two rules give one name. The Croatian fuel and parking rules both give
 * Transportation, and a space that holds 'Car (Gas)' and 'Transport' still gets fuel under the
 * one and parking under the other: by the time a row only carries 'Transportation', nothing can
 * tell which of the two it stands for.
 */
export function ruleCategory(rule: CategoryRule, categoryNames: readonly string[] = []): string {
  // A saved rule set is read back from browser storage unchecked.
  const formerly = Array.isArray(rule.formerly) ? rule.formerly : [];
  for (const former of formerly) {
    const key = typeof former === 'string' ? fold(former) : '';
    if (!key) continue;
    const held = categoryNames.find((name) => fold(name) === key);
    if (held !== undefined) return held.trim();
  }
  return rule.category;
}

/**
 * Return the category for `text`, or null if nothing matches: the category of the rule
 * `matchRule` finds, in a space whose categories are named `categoryNames` (`ruleCategory`).
 * Given `accept`, only a match whose category it accepts counts.
 */
export function matchCategory(
  text: string,
  rules: CategoryRuleSet,
  categoryNames?: readonly string[],
  accept?: MatchFilter
): string | null {
  const rule = matchRule(
    text,
    rules,
    accept && ((one, keyword) => accept(ruleCategory(one, categoryNames), keyword))
  );
  return rule ? ruleCategory(rule, categoryNames) : null;
}

/** Whether a keyword that matched may give its rule's category to the row. */
export type MatchFilter = (category: string, keyword: string) => boolean;

export interface CategorizeOptions {
  /** The names of the categories the space being imported into has (`ruleCategory`). */
  categoryNames?: readonly string[];
  /** The category when no rule matches. */
  fallback?: string;
  /** Only a match whose category this accepts applies (matchRule). */
  accept?: MatchFilter;
}

/** The category of a statement row no keyword rule matches. */
export const FALLBACK_CATEGORY = 'Other';

/**
 * Convenience: match against several text fragments (e.g. description then
 * counterparty), returning the first category found, else the fallback.
 */
export function categorize(
  fragments: Array<string | undefined>,
  rules: CategoryRuleSet,
  { categoryNames, fallback = FALLBACK_CATEGORY, accept }: CategorizeOptions = {}
): string {
  for (const frag of fragments) {
    if (!frag) continue;
    const hit = matchCategory(frag, rules, categoryNames, accept);
    if (hit) return hit;
  }
  return fallback;
}

/**
 * Default seed rules. Keep this modest and general — the user refines it in the
 * rules editor. Ordered most-specific-first so e.g. "Google One" → Subscriptions
 * wins over a bare "google" elsewhere.
 */
export const DEFAULT_CATEGORY_RULES: CategoryRuleSet = [
  {
    category: 'Groceries',
    keywords: [
      'kaufland',
      'konzum',
      // Ends a word: 'INTERSPAR' and 'EUROSPAR', never 'SPARKASSE', 'SPAREN' or 'TRANSPARENT'.
      'spar]',
      'lidl',
      'plodine',
      'dm drogerie',
      'müller',
      'muller',
      'mueller',
      'drogerija',
      'vrutak',
      'bio&bio',
      'tommy',
      'studenac',
      'pan-pek',
      'pan pek',
      'pekara',
      'offertissima',
      // Longer than 'metro' in the Worldwide transport rule; METRO Cash & Carry is wholesale food.
      'metro cash',
    ],
  },
  {
    // NB: no bare "apple" (it false-matches "Apple Pay <merchant>" and beats shorter merchants like
    // "ikea"/"uber"/"bolt"/"wolt") and no bare "hbo" (it false-matches "dashboard"/"neighborhood").
    category: 'Subscriptions',
    keywords: [
      'netflix',
      'spotify',
      'google one',
      'google play',
      'google cloud',
      'youtube',
      'audible',
      'apple.com/bill',
      'apple.com',
      'apple music',
      'apple tv',
      'apple one',
      'icloud',
      'itunes',
      'app store',
      'openai',
      'chatgpt',
      'anthropic',
      'claude',
      'elevenlabs',
      'midjourney',
      'github',
      'cloudflare',
      'proton',
      'patreon',
      'disney',
      'hbo max',
    ],
  },
  {
    // Fuel stations. Transportation is the default category for the car.
    // NB: no bare "ina" — as a substring it false-matches Croatian words like
    // "član-ARINA" / "naknad-INA". Use the station forms instead.
    category: 'Transportation',
    formerly: ['Car (Gas)'],
    keywords: ['ina bp', 'lukoil', 'petrol', 'crodux', 'tifon', 'shell', 'benzinska'],
  },
  {
    category: 'Bank Fees',
    keywords: [
      'naknad',
      'uplata naknade',
      'naplata za pla',
      'pripis kamate',
      'pasivne kamate',
      'bank fee',
      'vođenje računa',
      'vodenje racuna',
      'digitalno bankarstvo',
      'mobilno bankarstvo',
    ],
  },
  {
    // Electricity, gas, water, waste, telecoms, the building reserve fund and insurance.
    category: 'Utilities',
    formerly: ['Apartment (Bills)'],
    keywords: [
      'pričuva',
      'pricuva',
      'vodne usluge',
      'vodoopskrba',
      'zbrinjavanje otpada',
      'obračun plina',
      'obracun plina',
      'plinara',
      // A whole word: not 'SHEPHERD' or 'HEPATITIS'.
      '[hep]',
      'a1 usluge',
      'a1 hrvatska',
      'plina za',
      'kn i nuv',
      'komunalna naknada',
      'mjesečna pristojba',
      'mjesecna pristojba',
      'osiguranj',
    ],
  },
  {
    category: 'Salary',
    formerly: ['Salary Eur'],
    keywords: [
      'isplata plaće',
      'isplata place',
      'isplata potpore',
      'neto plaća',
      'neto placa',
      'naknada za prijevoz',
      'naknada za bolovanje',
      'naknada za nezaposlene',
      'rodiljna naknada',
      'roditeljska naknada',
      // Whole words: plain 'plaća' matched inside 'PLAĆANJE', the start of every PBZ card payment.
      // Its other cases too ('UPLATA PLAĆE'), and without diacritics where the form is no English
      // word: never 'place' alone (MARKET PLACE), only in 'isplata place' above.
      '[plaća]',
      '[plaće]',
      '[plaću]',
      '[plaći]',
      '[plaćom]',
      '[plaćama]',
      '[placa]',
      '[placu]',
      '[placom]',
      'salary',
      'payroll',
    ],
  },
  {
    category: 'Healthcare',
    formerly: ['Health'],
    keywords: [
      'ljekarn',
      'ljekarne',
      'pharmacy',
      'farmacia',
      'poliklinik',
      'dom zdravlja',
      'hzzo',
      'dopunsko',
      // Longer than 'osiguranj' (Utilities).
      'dopunsko osiguranj',
      'dopunskog osiguranj',
      'dopunsko zdravstveno',
      'dopunskog zdravstvenog',
      'premija za dzo',
    ],
  },
  {
    category: 'Eating out',
    formerly: ['Restaurant'],
    keywords: [
      'restaurant',
      'restoran',
      'rougemarin',
      'pizzeria',
      'caffe',
      'bistro',
      'gelateria',
      'wolt',
      'glovo',
      'uber eats',
      'ubereats',
      'bolt food',
      'boltfood',
    ],
  },
  {
    category: 'Shopping',
    keywords: [
      'about you',
      'reserved',
      'zara',
      'h&m',
      'hennesmauritz',
      'stradivarius',
      'bershka',
      'sinsay',
      'cropp',
      'shein',
      'zalando',
      'notino',
      'terranova',
      'pull&bear',
      'pull and bear',
      // Longer than 'tommy', the Croatian supermarket in Groceries.
      'tommy hilfiger',
      'intersport',
      'ikea',
      'jysk',
      'pevex',
      'gorenje',
      'sancta domenica',
      'links.hr',
      'hoću knjigu',
      'hocu knjigu',
      'amazon',
      'amzn mktp',
    ],
  },
  {
    // Zagreb's trams and buses (ZET), rail (HZPP), rideshares, garages/parking, HAK, ENC and motorways.
    category: 'Transportation',
    formerly: ['Transport'],
    keywords: [
      // Whole words, like the other short names here: 'EMMEZETA' is a furniture shop, 'AGENCIJA'
      // and 'LICENCE' hold 'enc', 'SHAKE' holds 'hak', 'HUBER' and 'UBERWEISUNG' hold 'uber'.
      '[zet]',
      'hž putnički',
      'hz putnicki',
      'putnički prijevoz',
      'putnicki prijevoz',
      'hzpp',
      'garaža',
      'garaza',
      'garage',
      'parking',
      '[uber]',
      'ubertrip',
      'bolt',
      '[hak]',
      '[enc]',
      'autoceste',
    ],
  },
  {
    category: 'Entertainment',
    keywords: [
      'cinestar',
      'kazališt',
      'kazalist',
      'narodno kazal',
      'eventim',
      'entrio',
      'mojekarte',
      'steam',
      'playstation',
      'hrvatska lutrija',
      // Longer than 'disney', the streaming service in Subscriptions.
      'disneyland',
    ],
  },
  {
    category: 'Travel',
    keywords: ['ryanair', 'booking.com', 'airbnb', 'croatia airlines', 'flixbus', 'hotel'],
  },
];

/**
 * A general, English/worldwide seed for users outside Croatia — common global
 * merchants and generic keywords. Deliberately modest; users refine it in the
 * rules editor. Longest-keyword-wins, so "amazon prime" → Subscriptions beats a
 * bare "amazon" → Shopping.
 */
export const DEFAULT_CATEGORY_RULES_WORLDWIDE: CategoryRuleSet = [
  {
    category: 'Groceries',
    keywords: [
      'walmart',
      'costco',
      // Starts a word: not 'GARIBALDI', 'GRIMALDI' or 'SPALDING'.
      '[aldi',
      'lidl',
      'tesco',
      'sainsbury',
      'kroger',
      'carrefour',
      'whole foods',
      'trader joe',
      // Longer than 'metro' in Transportation.
      'metro cash',
      'supermarket',
      'grocery',
      'safeway',
    ],
  },
  {
    category: 'Eating out',
    formerly: ['Dining'],
    keywords: [
      'mcdonald',
      'burger king',
      'kfc',
      'starbucks',
      'subway',
      'domino',
      'pizza',
      'restaurant',
      'cafe',
      'coffee',
      'uber eats',
      'ubereats',
      'bolt food',
      'boltfood',
      'wolt',
      'glovo',
      'doordash',
      'deliveroo',
      'grubhub',
      'chipotle',
    ],
  },
  {
    category: 'Transportation',
    formerly: ['Transport'],
    // '[toll' starts a word: not 'STOLLEN' or 'ATOLL'.
    keywords: [
      '[uber]',
      'ubertrip',
      'lyft',
      'bolt',
      'taxi',
      'transit',
      'metro',
      'parking',
      '[toll',
      'railway',
    ],
  },
  {
    category: 'Transportation',
    formerly: ['Fuel'],
    // '[esso' starts a word: not 'ESPRESSO' or 'ACCESSORIES'.
    keywords: ['shell', '[esso', 'exxon', 'chevron', 'texaco', 'gas station', 'petrol', 'fuel'],
  },
  {
    // NB: no bare "apple" (avoids "Apple Pay <merchant>") and no bare "hbo" (avoids
    // "dashboard"/"neighborhood").
    category: 'Subscriptions',
    keywords: [
      'netflix',
      'spotify',
      'youtube premium',
      'amazon prime',
      'disney',
      'hbo max',
      'hulu',
      'audible',
      'patreon',
      'openai',
      'chatgpt',
      'anthropic',
      'claude',
      'elevenlabs',
      'midjourney',
      'proton',
      'github',
      'google one',
      'google play',
      'google cloud',
      'apple.com/bill',
      'apple.com',
      'apple music',
      'apple tv',
      'apple one',
      'icloud',
      'itunes',
      'app store',
      'dropbox',
      'adobe',
      'microsoft 365',
    ],
  },
  {
    category: 'Shopping',
    keywords: [
      'amazon',
      'amzn mktp',
      'ebay',
      'aliexpress',
      'etsy',
      'ikea',
      'zara',
      'h&m',
      'hennesmauritz',
      'stradivarius',
      'bershka',
      'zalando',
      'nike',
      'adidas',
      'best buy',
      'shein',
    ],
  },
  {
    category: 'Utilities',
    keywords: [
      'electric',
      'electricity',
      'water bill',
      'gas bill',
      'internet',
      'broadband',
      'vodafone',
      'verizon',
      't-mobile',
      'comcast',
      'utility',
    ],
  },
  {
    category: 'Healthcare',
    formerly: ['Health'],
    // 'hospital]' ends a word, not 'HOSPITALITY'; 'boots]' too, not 'BOOTSTRAP'.
    keywords: [
      'pharmacy',
      'cvs',
      'walgreens',
      'boots]',
      'clinic',
      'hospital]',
      'hospitals',
      // Starts a word: not 'ACCIDENTAL' or 'INCIDENTAL'.
      '[dental',
      'doctor',
    ],
  },
  {
    category: 'Entertainment',
    keywords: [
      'cinema',
      'movie',
      'theatre',
      'steam',
      'playstation',
      'xbox',
      'nintendo',
      'ticketmaster',
      // Longer than 'disney', the streaming service in Subscriptions.
      'disneyland',
    ],
  },
  {
    category: 'Travel',
    keywords: [
      'airbnb',
      'booking.com',
      'expedia',
      'hotel',
      'airlines',
      'ryanair',
      'easyjet',
      'flight',
      'hertz',
    ],
  },
  {
    category: 'Bank Fees',
    keywords: [
      'bank fee',
      // Longer than 'internet' in Utilities.
      'internet banking',
      'service charge',
      'atm fee',
      'overdraft',
      'interest charge',
      'monthly fee',
    ],
  },
  {
    // Not folded into the default Salary: refunds and reimbursements are money in, not pay.
    category: 'Income',
    keywords: ['salary', 'payroll', 'wages', 'direct deposit', 'refund', 'reimbursement'],
  },
  {
    category: 'Transfers',
    keywords: [
      'transfer',
      'zelle',
      'venmo',
      'paypal',
      // '[wise' starts a word, not 'OTHERWISE'; 'revolut]' ends one, not 'REVOLUTION'.
      '[wise',
      'revolut]',
      'cash app',
      'wire transfer',
    ],
  },
  {
    category: 'Housing',
    // NB: avoid a bare "rent" — as a substring it false-matches "current" (e.g. "Current Account").
    keywords: ['rent payment', 'monthly rent', 'mortgage', 'landlord', 'property management'],
  },
];

/** A named, selectable category-rule group (mapping). */
export interface RuleGroup {
  id: string;
  label: string;
  rules: CategoryRuleSet;
}

/** Built-in mapping groups the user can pick from in the import UI. */
export const RULE_GROUPS: RuleGroup[] = [
  { id: 'croatian', label: 'Croatian', rules: DEFAULT_CATEGORY_RULES },
  { id: 'worldwide', label: 'Worldwide (English)', rules: DEFAULT_CATEGORY_RULES_WORLDWIDE },
];

export const DEFAULT_RULE_GROUP_ID = 'croatian';

/** The seed ruleset for a group id (falls back to the Croatian default). */
export function rulesForGroup(id: string | null | undefined): CategoryRuleSet {
  return RULE_GROUPS.find((g) => g.id === id)?.rules ?? DEFAULT_CATEGORY_RULES;
}
