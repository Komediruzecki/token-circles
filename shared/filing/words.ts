/**
 * What a bank's text says about who was paid: its words, without the card noise, the numbers and
 * the places around them. "KONOBA MORE 0042 ZAGREB HR" and "Konoba More" read the same.
 */

const LETTERS: Readonly<Record<string, string>> = {
  đ: 'd',
  ß: 'ss',
  ł: 'l',
  ø: 'o',
  æ: 'ae',
  œ: 'oe',
  ð: 'd',
  þ: 'th',
  ı: 'i',
};

/** Lower case, each accent folded to its letter. NFD alone leaves đ, ß, ł and ø as they are. */
export function foldText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .replace(/[đßłøæœðþı]/g, (letter) => LETTERS[letter]!);
}

const wordSet = (list: string): ReadonlySet<string> => new Set(list.split(' '));

/** Words that say how the money moved or what kind of line it is, never who was paid. */
const MOVED = wordSet(
  'bacs card contactless dauerauftrag dd debit credit direct ec faster kartenzahlung lastschrift ' +
    'basislastschrift folgelastschrift erstlastschrift nalog order payment payments placanje placanja ' +
    'pos purchase ref reference referenz sepa standing to from trajni transfer ueberweisung uberweisung ' +
    'visa mastercard maestro zahlung girocard gutschrift abbuchung buchung kupnja kupovina kartica ' +
    'karticom karticno kartice racun racuna terecenje transakcija internet www http https eur hrk kn ' +
    'usd gbp chf poziv broj model iznos tecaj uplata isplata prodajno mjesto danke ' +
    'sagt vielen dank fur mit bei von und der die das na po za iz od do ili the of for and at in'
);

const LEGAL = wordSet(
  'doo dd jdoo obrt gmbh ag kg ohg ug mbh ltd limited inc llc plc sarl sas srl spa bv nv oy ab as sro zoo co corp company'
);

/** Places a card line ends with. Dropped only at the end, and only while a name is left. */
const PLACES = wordSet(
  'zagreb split rijeka osijek zadar pula varazdin sibenik dubrovnik karlovac sisak bjelovar koprivnica ' +
    'cakovec velika gorica samobor zapresic krapina vukovar vinkovci pozega virovitica porec rovinj umag ' +
    'opatija makarska trogir sesvete solin kastela dugo selo slavonski brod nova gradiska ljubljana maribor ' +
    'celje koper graz wien vienna berlin hamburg munchen muenchen munich koln koeln frankfurt stuttgart ' +
    'dusseldorf london dublin luxembourg amsterdam paris milano trieste beograd sarajevo ' +
    'hr hrv de deu at aut si svn gb gbr uk ie irl lu lux nl nld fr fra it ita us usa ba rs hu ch es'
);

/** Payment companies that write their own name before the shop's. */
const PROCESSOR =
  /^\s*(?:paypal|pp|sumup|sq|sp|zettle|izettle|iz|klarna|stripe|mollie|adyen|gocardless|gc|ls|tst|crv|curve|wspay|corvuspay|monri|keks|aircash)\s*[*_:]+\s*/;

/** A token of digits, or of letters and digits taking turns: a terminal's or an order's number. */
function isReference(token: string): boolean {
  const turns = (token.match(/[a-z]+|\d+/g) ?? []).length;
  const digits = (token.match(/\d/g) ?? []).length;
  return (turns >= 3 && digits >= 2) || digits >= 4;
}

/** The words of a text, and whether any of them names someone: "Kupnja karticom" does not. */
export interface ReadName {
  readonly words: readonly string[];
  readonly named: boolean;
}

/** A bank's text is read this far; no name starts later. */
const LONGEST_TEXT = 300;

export function readName(text: string): ReadName {
  let s = foldText(text.slice(0, LONGEST_TEXT)).replace(/['’`´]/g, '');
  const rest = s.replace(PROCESSOR, '');
  if (/[a-z]{2}/.test(rest)) s = rest;
  s = s
    .replace(/\b(?:apple|google|g|samsung|garmin)\s?pay\b/g, ' ')
    // "H & M" and "B+B" are one word.
    .replace(/(?<!\p{L})(\p{L})\s?[&+]\s?(\p{L})(?!\p{L})/gu, '$1$2')
    .replace(/\bj?\s?d\s?\.\s?o\s?\.\s?o\b\.?/g, ' ')
    .replace(/\bd\s?\.\s?d\b\.?/g, ' ')
    // Card numbers with their middle hidden, then account numbers, dates, times and amounts.
    .replace(/\b\d{4,6}[x*#•.]{2,}\d{2,4}\b/g, ' ')
    .replace(/[x*#•]{2,}\s?\d{2,4}\b/g, ' ')
    .replace(/\b[a-z]{2}\d{2}(?:\s?[a-z0-9]{4}){3,7}(?:\s?[a-z0-9]{1,3})?\b/g, ' ')
    .replace(/\bhr\d{2}\b[\s-]?[\d-]*/g, ' ')
    .replace(/\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?\b/g, ' ')
    .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, ' ')
    .replace(/\b\d+(?:[.,]\d{3})*[.,]\d{1,6}\b/g, ' ')
    .replace(/\.(?:com|hr|de|net|eu|io|org|at|si|info|app|co)\b/g, ' ');
  const all: string[] = [];
  for (const token of s.split(/[^\p{L}\p{N}]+/u)) {
    if (token.length >= 2 && !/^\d+$/.test(token) && !isReference(token)) all.push(token);
  }
  const named = all.filter((word) => !MOVED.has(word) && !LEGAL.has(word));
  // A text of such words alone ("Internet", "Uplata") keeps them: they are all it says.
  const words = named.length > 0 ? named : all;
  while (words.length > 1 && PLACES.has(words[words.length - 1]!)) words.pop();
  return { words, named: named.length > 0 };
}

/** `readName` that reads each text once: a ledger holds the same few hundred texts over and over. */
export function nameReader(): (text: string) => ReadName {
  const read = new Map<string, ReadName>();
  return (text) => {
    let name = read.get(text);
    if (!name) read.set(text, (name = readName(text)));
    return name;
  };
}
