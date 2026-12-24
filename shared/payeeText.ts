/**
 * How a charge's text names who it paid, for the subscription scan (frontend) and the bill payments
 * matcher (both runtimes): the text normalised, the payee key the finder groups charges by, and
 * the payee pattern a bill keeps so the charges it pays find it whatever the bill is called. Pure.
 */

/** Lower case, accents off, and every run of other characters one space. */
export function normalizeMerchantText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * The "To " Revolut writes before a transfer's payee, "To Example Landlord" (review M13): only
 * that word and its space, so "Tomasz" and "TOTAL" keep their names.
 */
const REVOLUT_TO = /^To\s+(?=\p{L})/u;

/** What a charge says about who it paid, as the bank wrote it. */
export interface PayeeTexts {
  beneficiary?: string | null;
  description?: string | null;
  payor?: string | null;
}

/**
 * Says which texts are the account holder's own name rather than anyone the money went to or came
 * from: shared/payeeWords.ts payeeWordStats, read from the profile's rows.
 */
export interface HolderTexts {
  owns(text: string): boolean;
}

/**
 * The text that names who an expense paid (or, for income, who paid it): the beneficiary, else the
 * description, else the payor, without the "To " a Revolut transfer starts with. Given `holder`, a
 * text that is the account holder's own name is skipped: a sheet that writes the holder in the
 * beneficiary and payor columns of most rows names the payee in the description. A row whose every
 * text is the holder's (a transfer between their own accounts) names nobody: ''.
 */
export function payeeText(txn: PayeeTexts, holder?: HolderTexts): string {
  for (const raw of [txn.beneficiary, txn.description, txn.payor]) {
    if (typeof raw !== 'string' || raw.trim() === '') continue;
    const text = raw.trim().replace(REVOLUT_TO, '');
    if (holder?.owns(text)) continue;
    return text;
  }
  return '';
}

/** The key a payee's charges are grouped by: its text normalised, without digits. */
export function payeeKey(text: string): string {
  return normalizeMerchantText(text).replace(/\d+/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Words a bank writes around the payee rather than naming it: how the money moved. A payee
 * pattern leaves them out, so "Standing order Example Lettings" keeps "example lettings".
 */
const HOW_IT_MOVED = new Set([
  'bacs',
  'card',
  'contactless',
  'dauerauftrag',
  'dd',
  'debit',
  'direct',
  'ec',
  'faster',
  'from',
  'kartenzahlung',
  'lastschrift',
  'nalog',
  'online',
  'order',
  'payment',
  'placanje',
  'pos',
  'purchase',
  'ref',
  'reference',
  'sepa',
  'so',
  'standing',
  'to',
  'trajni',
  'transfer',
  'ueberweisung',
  'uberweisung',
  'visa',
  'mastercard',
  'zahlung',
]);

/** Words for paying more than the plan asks, or sooner: such a payment is an extra one. */
export const EXTRA_PAYMENT_WORDS = new Set([
  'prijevremena',
  'prijevremene',
  'prijevremenu',
  'prijevremeno',
  'overpayment',
  'prepayment',
  'sondertilgung',
]);

/**
 * What a loan's own charges are called, folded, in Croatian, English and German: beside a payee that
 * is one everyday word, one of them says the charge is a loan's ("Stan uplata glavnice").
 */
export const LOAN_WORDS = new Set([
  ...EXTRA_PAYMENT_WORDS,
  ...(
    'kredit kredita kreditu kreditom zajam zajma zajmu hipoteka hipoteke hipotekarni ' +
    'hipotekarnog rata rate ratu anuitet anuiteta glavnica glavnice glavnicu otplata otplate ' +
    'otplatu kamata kamate kamatu loan mortgage repayment principal installment instalment ' +
    'interest darlehen darlehens hypothek hypothekendarlehen baufinanzierung tilgung annuitat zinsen'
  ).split(' '),
]);

/** How many words a payee pattern keeps: enough to tell payees apart, few enough to survive a bank's trailing references. */
const PATTERN_WORDS = 2;

/**
 * Whether a token is a bank's reference rather than a word: its letters and digits take turns three
 * times or more, with two digits or more, as in "P0FF8B1C34" and "AB12CD", whose letters change
 * with the reference. "1password" and "covid19" take turns once; "go2bank", "w3schools" and
 * "gls2go" take turns three times but carry one digit, so they are payees' names.
 */
function isReferenceCode(token: string): boolean {
  const turns = (token.match(/[a-z]+|\d+/g) ?? []).length;
  const digits = (token.match(/\d/g) ?? []).length;
  return turns >= 3 && digits >= 2;
}

/** The words of `text` a pattern can be made of, in order, without digits or reference codes. */
export function patternWords(text: string): string[] {
  return normalizeMerchantText(text)
    .split(' ')
    .filter((token) => !isReferenceCode(token))
    .map((token) => token.replace(/\d+/g, ''))
    .filter((word) => word.length >= 2 && !HOW_IT_MOVED.has(word));
}

/**
 * The payee pattern for charges whose texts are `texts`: the leading words they all share, at most
 * PATTERN_WORDS, else the first text's leading words. Null when no text has a word to keep.
 */
export function payeePatternOf(texts: readonly string[]): string | null {
  const lists = texts.map(patternWords).filter((words) => words.length > 0);
  if (lists.length === 0) return null;
  const shared: string[] = [];
  for (let i = 0; i < PATTERN_WORDS; i++) {
    const word = lists[0][i];
    if (word === undefined || lists.some((words) => words[i] !== word)) break;
    shared.push(word);
  }
  return (shared.length > 0 ? shared : lists[0].slice(0, PATTERN_WORDS)).join(' ');
}

/** Every text a charge carries about who it paid, without Revolut's "To ". */
export function textsOf(charge: PayeeTexts): string[] {
  return [charge.beneficiary, charge.description, charge.payor]
    .filter((text): text is string => typeof text === 'string' && text.trim() !== '')
    .map((text) => text.trim().replace(REVOLUT_TO, ''));
}

/**
 * Whether one of the charge's texts holds the pattern's words side by side, as whole words: as the
 * bank wrote them, or once the words a pattern never keeps are left out (how the money moved, a
 * reference code). A pattern made from a charge so finds that charge, and next month's.
 */
export function matchesPayeePattern(pattern: string, charge: PayeeTexts): boolean {
  const wanted = payeeKey(pattern);
  if (wanted === '') return false;
  return textsOf(charge).some((text) => formsHold(searchForms(text), wanted));
}

/**
 * The two forms of a text a pattern is looked for in, each with a space at both ends: the text as
 * payeeKey reads it, and its pattern words (no word of how the money moved, no reference code).
 * Worked out once per text when many patterns are looked for in many rows (shared/payeeWords.ts).
 */
export function searchForms(text: string): readonly [string, string] {
  return [` ${payeeKey(text)} `, ` ${patternWords(text).join(' ')} `];
}

/** Whether `wanted` (a payeeKey, not empty) is in one of a text's searchForms, as whole words. */
export function formsHold(forms: readonly [string, string], wanted: string): boolean {
  return forms[0].includes(` ${wanted} `) || forms[1].includes(` ${wanted} `);
}

/** Words in bill names that say nothing about who is paid. */
const NAMES_NOBODY = new Set([
  'and',
  'annual',
  'basic',
  'bill',
  'family',
  'for',
  'membership',
  'monthly',
  'payment',
  'plan',
  'plus',
  'premium',
  'pro',
  'standard',
  'subscription',
  'the',
  'yearly',
]);

/**
 * Payees that also sell one-off purchases or ads: a bill's name word that is one of them names
 * no charge on its own ("Amazon Prime" is found by "prime", not by every Amazon order).
 */
const SELLS_ONE_OFFS = new Set([
  'aliexpress',
  'amazon',
  'amzn',
  'apple',
  'ebay',
  'google',
  'meta',
  'microsoft',
  'paypal',
  'steam',
  'temu',
  'uber',
]);

/** Whether a payee's name is one that sells several things (SELLS_ONE_OFFS): Apple, Google, Amazon. */
export function sellsSeveral(name: string): boolean {
  return normalizeMerchantText(name)
    .split(' ')
    .some((word) => SELLS_ONE_OFFS.has(word));
}

/** Whether a word, as normalizeMerchantText writes it, says nothing about who is paid: "bill". */
export function namesNobody(word: string): boolean {
  return NAMES_NOBODY.has(word);
}

/** The words of a bill's name that name a payee. */
export function billNameWords(name: string): string[] {
  return normalizeMerchantText(name)
    .split(' ')
    .filter(
      (word) =>
        word.length >= 3 && !namesNobody(word) && !SELLS_ONE_OFFS.has(word) && !/^\d+$/.test(word)
    );
}

/**
 * Words that say what is paid for, not who is paid, in English and Croatian, as
 * normalizeMerchantText writes them. Two payees often share one: a "Transport pass" pays no "Xbox
 * Game Pass", and "Health insurance" no "Contents insurance".
 */
const SAYS_WHAT_FOR = new Set(
  (
    'apartment auto broadband car cinema city class classes cleaning club contents course dental ' +
    'electric electricity energy fees fitness flat fuel game games garage gas gym health heating ' +
    'home house household housing insurance kindergarten lease lessons life loan medical mortgage ' +
    'music nursery other parking pass pension pet phone power registration rent rental repairs ' +
    'school security shop sport sports storage store support tax taxes ticket tickets toll ' +
    'training transit transport travel utilities vehicle video waste water work ' +
    'automobil clanarina dom garaza gorivo grijanje igre karta karte kredit kuca lizing najam ' +
    'najamnina odrzavanje osiguranje ostalo plin porez pretplata pricuva prijevoz registracija ' +
    'rezije skola stan stanarina struja telefon teretana trgovina ulaznica ulaznice voda vozilo ' +
    'vrtic zdravstveno zivotno'
  ).split(' ')
);

/** The same, for words a bank also writes about how a charge was made: they rule no bill out. */
const SAYS_WHAT_FOR_OR_HOW = new Set(
  (
    'bank banka card data digital internet kartica media mobile mobilni mobitel network online ' +
    'racun service services usluga usluge'
  ).split(' ')
);

/** The words of the charge's texts, each once. */
const chargeWords = (charge: PayeeTexts): Set<string> =>
  new Set(textsOf(charge).flatMap((text) => normalizeMerchantText(text).split(' ')));

/** Whether the charge's texts hold a word of the bill's name as a whole word. */
export function namesBillByWords(name: string, charge: PayeeTexts): boolean {
  const words = chargeWords(charge);
  return billNameWords(name).some((word) => words.has(word));
}

/**
 * How surely a charge's texts name the bill, where they share a word of its name:
 * - `payee`: a word that names who is paid ("netflix"), or the whole name, and nothing against it;
 * - `partly`: only words for what is paid for ("insurance"), and not all of the name's;
 * - `other`: only such words, and the texts say something else is paid for ("Health insurance" for
 *   "Contents insurance").
 */
export function nameSureness(name: string, charge: PayeeTexts): 'payee' | 'partly' | 'other' {
  const words = chargeWords(charge);
  const named = billNameWords(name);
  const shared = named.filter((word) => words.has(word));
  if (shared.some((word) => !SAYS_WHAT_FOR.has(word) && !SAYS_WHAT_FOR_OR_HOW.has(word))) {
    return 'payee';
  }
  if ([...words].some((word) => SAYS_WHAT_FOR.has(word) && !named.includes(word))) return 'other';
  return shared.length === named.length ? 'payee' : 'partly';
}

/**
 * Whether the charge is from the bill's payee: its pattern as whole words once it has one, else a
 * word of its name.
 */
export function payeeFits(
  bill: { name: string; payee_pattern?: string | null },
  charge: PayeeTexts
): boolean {
  const pattern = typeof bill.payee_pattern === 'string' ? bill.payee_pattern.trim() : '';
  return pattern !== ''
    ? matchesPayeePattern(pattern, charge)
    : namesBillByWords(bill.name, charge);
}
