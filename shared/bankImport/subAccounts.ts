/**
 * Sub-account moves (L2b). Pockets, vaults, a Pro account or a crypto wallet move money inside one
 * bank's app, often with no export of their own. A row whose description starts with the bank's
 * own wording for such a move is a move within that bank's accounts, never income or spending:
 * shared/importPlan.ts reads it as a transfer when the profile has an account for the sub-account,
 * links it to the move that funded it when there is one, and otherwise files it under
 * SUB_ACCOUNT_CATEGORY, kept out of totals, with a transfer to check.
 *
 * Each bank adapter has a default phrase list in the bank's own generic wording
 * (DEFAULT_SUB_ACCOUNT_PHRASES, BankAdapter.subAccountPhrases), and a rule set adds its own
 * (`subAccountPhrases`, shared/bankImport/rulesSpec.ts). A phrase is matched against the start of
 * a row's description, ignoring case and runs of spaces, and it ends where a word ends. Two
 * placeholders stand for the parts that change:
 *
 *   <CCY>   a currency code written in capitals, such as EUR or USD
 *   <name>  one or more words: the sub-account's name
 *
 * Where the phrase ends after `<CCY>`, or goes on with `<name>`, the code must end the description
 * or be followed by a word that is not all capitals. Revolut writes "To EUR Personal" or "To EUR"
 * and a pocket's name; a payee in capitals ("To BOB SMITH", BOB being a currency too) is a payment.
 * So "To <CCY>" matches "To EUR Holiday fund" and "To USD", but not "To BOB SMITH", "To Ana
 * Primjer" (no currency code) or "To XYZ Studio" (XYZ is no currency). A pocket whose name is all
 * capitals ("To EUR SAVINGS") reads as an ordinary row; a rule-set phrase that spells it out covers
 * it. No phrase holds anyone's names: a person's pocket names live in their own rule set, never
 * here.
 */
import type { BankId } from './types';

/** The most phrases a rule set holds. */
export const MAX_SUB_ACCOUNT_PHRASES = 100;
/** The longest phrase a rule set takes. */
export const MAX_SUB_ACCOUNT_PHRASE_LEN = 120;

/**
 * The category a sub-account row with no account for its sub-account is filed under while it waits
 * for the move that funded it. The import makes it with "Exclude from totals & charts" on.
 */
export const SUB_ACCOUNT_CATEGORY = 'Sub-account moves';

/**
 * Each bank's own wording for a move between its accounts, pockets and wallets. Revolut writes
 * "To EUR <account>" and "From EUR <account>" for a move between the person's own Revolut accounts,
 * pockets and vaults, "To pocket" and "From pocket" for a pocket, "Pro to Personal" for a move from
 * a Revolut Pro account, and "Transfer to Revolut Digital Assets" or "Transfer from Revolut Digital
 * Assets" for the crypto wallet. The other banks' exports have no such rows the app knows of, so
 * their lists are empty until someone brings one; a rule set covers them meanwhile.
 */
export const DEFAULT_SUB_ACCOUNT_PHRASES: Readonly<Record<BankId, readonly string[]>> = {
  revolut: [
    'To <CCY>',
    'From <CCY>',
    'To pocket',
    'From pocket',
    'Pro to Personal',
    'Personal to Pro',
    'Transfer to Revolut Digital Assets',
    'Transfer from Revolut Digital Assets',
  ],
  erste: [],
  pbz: [],
  n26: [],
  wise: [],
  ing: [],
  sparkasse: [],
  dkb: [],
  ynab: [],
};

/** The banks whose default list holds something: the only ones a row's account can bring in. */
export const BANKS_WITH_SUB_ACCOUNT_PHRASES: readonly BankId[] = (
  Object.keys(DEFAULT_SUB_ACCOUNT_PHRASES) as BankId[]
).filter((id) => DEFAULT_SUB_ACCOUNT_PHRASES[id].length > 0);

/** A bank id as a request gives it (statementBanks), or null for anything else. */
export function readBankId(value: unknown): BankId | null {
  const id = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return Object.prototype.hasOwnProperty.call(DEFAULT_SUB_ACCOUNT_PHRASES, id)
    ? (id as BankId)
    : null;
}

/**
 * ISO 4217 currency codes, the active ones and HRK, which old statements still carry. `<CCY>`
 * matches only these, so an upper-case word that is no currency ("To XYZ ...") is not a move.
 */
const CURRENCY_CODES = new Set(
  (
    'AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB BRL BSD BTN BWP ' +
    'BYN BZD CAD CDF CHF CLP CNY COP CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP ' +
    'GEL GHS GIP GMD GNF GTQ GYD HKD HNL HRK HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS ' +
    'KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR ' +
    'MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF ' +
    'SAR SBD SCR SDG SEK SGD SHP SLE SLL SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD ' +
    'TWD TZS UAH UGX USD UYU UZS VES VND VUV WST XAF XCD XOF XPF YER ZAR ZMW ZWL'
  ).split(' ')
);

/** A capture group: a placeholder, or the text after a currency code the phrase leaves open. */
type Group = 'ccy' | 'name' | 'after';

interface CompiledPhrase {
  phrase: string;
  regex: RegExp;
  /** What each capture group stands for, in order. */
  groups: Group[];
}

const PLACEHOLDER = /^<([^<>]*)>$/;
const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Why a phrase cannot be used, or null when it can: it needs some words of the bank's own wording
 * (two letters at least, so a lone placeholder cannot match every row), names only the two
 * placeholders, and holds `<name>` at most twice.
 */
function phraseProblem(phrase: string): string | null {
  if (!phrase || phrase.length > MAX_SUB_ACCOUNT_PHRASE_LEN) return 'length';
  let letters = 0;
  let names = 0;
  for (const part of phrase.split(/(<[^<>]*>)/)) {
    if (!part) continue;
    const placeholder = PLACEHOLDER.exec(part);
    if (placeholder) {
      const kind = placeholder[1]!.trim().toLowerCase();
      if (kind === 'name') names++;
      else if (kind !== 'ccy') return 'placeholder';
    } else {
      if (/[<>]/.test(part)) return 'placeholder';
      letters += (part.match(/\p{L}/gu) ?? []).length;
    }
  }
  if (letters < 2) return 'words';
  if (names > 2) return 'placeholder';
  return null;
}

/** A phrase as a rule set gives it, trimmed with its spaces collapsed, or null when it is not one. */
export function readSubAccountPhrase(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const phrase = raw.replace(/\s+/g, ' ').trim();
  return phraseProblem(phrase) === null ? phrase : null;
}

const compiled = new Map<string, CompiledPhrase | null>();

function compilePhrase(raw: string): CompiledPhrase | null {
  const cached = compiled.get(raw);
  if (cached !== undefined) return cached;
  const phrase = readSubAccountPhrase(raw);
  let result: CompiledPhrase | null = null;
  if (phrase !== null) {
    let source = '^';
    const groups: Group[] = [];
    const parts = phrase.split(/(<[^<>]*>)/).filter((part) => part !== '');
    const kindOf = (part: string | undefined): string | null => {
      const placeholder = part === undefined ? null : PLACEHOLDER.exec(part);
      return placeholder ? placeholder[1]!.trim().toLowerCase() : null;
    };
    parts.forEach((part, i) => {
      const kind = kindOf(part);
      if (kind === 'ccy') {
        groups.push('ccy');
        source += '(\\p{L}{3})(?![\\p{L}\\p{N}])';
        // The phrase leaves the next word open when it ends here or goes on with <name>: the
        // description's own text after the code is kept, to check it is no payee in capitals.
        const next = parts[i + 1];
        const open =
          next === undefined ||
          kindOf(next) === 'name' ||
          (/^\s+$/.test(next) && (parts[i + 2] === undefined || kindOf(parts[i + 2]) === 'name'));
        if (open) {
          groups.push('after');
          source += '(?=([\\s\\S]*))';
        }
      } else if (kind === 'name') {
        groups.push('name');
        source += '(\\S(?:.*?\\S)?)';
      } else {
        source += part
          .split(/(\s+)/)
          .map((piece) => (/^\s+$/.test(piece) ? '\\s+' : escapeRegex(piece)))
          .join('');
      }
    });
    // The phrase ends where a word ends: "To pocket" is not the start of "To pockets".
    source += '(?![\\p{L}\\p{N}])';
    result = { phrase, regex: new RegExp(source, 'iu'), groups };
  }
  compiled.set(raw, result);
  return result;
}

/** A word with capitals and no small letters: "SMITH", "GYM", "LTD." ("2024" has neither). */
function allCapitals(word: string): boolean {
  return /\p{Lu}/u.test(word) && !/\p{Ll}/u.test(word);
}

function matchesPhrase(text: string, phrase: CompiledPhrase): boolean {
  const match = phrase.regex.exec(text);
  if (!match) return false;
  return phrase.groups.every((kind, i) => {
    const captured = match[i + 1] ?? '';
    // Case is ignored everywhere but in a currency code, which a bank writes in capitals, and in
    // the word after it: a payee in capitals ("To BOB SMITH") is no sub-account.
    if (kind === 'ccy') return CURRENCY_CODES.has(captured);
    if (kind === 'after') {
      const next = captured.trim().split(/\s+/)[0] ?? '';
      return next === '' || !allCapitals(next);
    }
    return true;
  });
}

/**
 * A matcher for `phrases`: given a row's description, the first phrase it starts with, or null.
 * Phrases a rule set could not hold are left out.
 */
export function subAccountMatcher(
  phrases: readonly string[]
): (description: unknown) => string | null {
  const list = phrases
    .map((phrase) => compilePhrase(phrase))
    .filter((phrase): phrase is CompiledPhrase => phrase !== null);
  return (description: unknown) => {
    if (list.length === 0) return null;
    const text = typeof description === 'string' ? description.trim() : '';
    if (!text) return null;
    return list.find((phrase) => matchesPhrase(text, phrase))?.phrase ?? null;
  };
}
