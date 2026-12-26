/**
 * What the words of a text must be, and those of a translation beside its English. The typecheck
 * already holds a translation to the names and kinds of its English (copy.ts, `Translation`). This
 * reads what types cannot. For the tests alone: nothing the app ships imports it.
 *
 * - Every text: something in it, no space at an edge, letters in one form (NFC), no em dash, no brace
 *   that is neither a `{place}` nor JSON shown as it is (`{"currency": "EUR"}`).
 * - A translation: the same `{places}`, every form its language counts in, the same cases, no word
 *   its language's copy never says, and no English left in it unless it says so (`sameAsEnglish`).
 */
import { messageKind, type Catalog, type Message, type Messages } from './copy.ts';
import type { Translated } from './languages.ts';

/**
 * Words the app never says, by language. A `*` stands for any ending. The first of Croatian's hold
 * the form of address: the app says vi, and a button is what the person tells the app ("Spremi"),
 * which is fine. The rest are the mood words the English copy never uses either (PRODUCT.md).
 */
const NEVER_SAID: Readonly<Record<Translated, readonly string[]>> = {
  hr: [
    ...['tvoj*', 'ti si', 'tebe', 'tebi', 'tobom', 'možeš', 'želiš', 'imaš', 'trebaš', 'moraš'],
    ...['smiren*', 'spokoj*', 'opušten*'],
  ],
};

const neverSaid = (word: string): RegExp =>
  new RegExp(`(?<![\\p{L}\\p{N}])${word.replace('*', '\\p{L}*')}(?![\\p{L}\\p{N}])`, 'iu');

/** The texts in a message: a plain one under '', else each form or case under its name. */
function textsOf(message: Message): ReadonlyMap<string, string> {
  if (typeof message === 'string') return new Map([['', message]]);
  if (typeof message === 'function') return new Map();
  const texts = message.kind === 'select' ? message.cases : message.forms;
  return new Map(
    Object.entries(texts).filter((each): each is [string, string] => typeof each[1] === 'string')
  );
}

/** The `{places}` of some texts, as "{account} {n}", or "none". */
function placesIn(texts: Iterable<string>): string {
  const places = new Set([...texts].flatMap((text) => text.match(/\{\w+\}/gu) ?? []));
  return [...places].sort().join(' ') || 'none';
}

const hasWords = (text: string): boolean => /\p{L}/u.test(text.replace(/\{\w+\}/gu, ''));

function wordProblems(text: string): string[] {
  if (text.trim() === '') return ['empty'];
  const found: string[] = [];
  if (text !== text.trim()) found.push('a space at an edge');
  if (text !== text.normalize('NFC')) found.push('letters in two parts (not NFC)');
  if (text.includes('—')) found.push('an em dash');
  if (/[{}]/.test(text.replace(/\{\w+\}|\{ ?"[^{}]*\}/gu, ''))) {
    found.push('a brace that is no {place}');
  }
  return found;
}

const at = (name: string, part: string): string => (part === '' ? name : `${name}.${part}`);

/** What is wrong with the English of one screen, a line for each. */
export function englishProblems(english: Messages): string[] {
  return Object.entries(english).flatMap(([name, message]) =>
    [...textsOf(message)].flatMap(([part, text]) =>
      wordProblems(text).map((problem) => `${at(name, part)}: ${problem}`)
    )
  );
}

/** The forms a language counts in, or the cases the English has: what a translation must have. */
function partsNeeded(english: Message, language: Translated): readonly string[] {
  if (typeof english === 'string' || typeof english === 'function') return [];
  if (english.kind === 'select') return Object.keys(english.cases);
  const type = english.kind === 'plural' ? 'cardinal' : 'ordinal';
  return new Intl.PluralRules(language, { type }).resolvedOptions().pluralCategories;
}

function messageProblems(
  name: string,
  message: Message,
  english: Message,
  language: Translated
): string[] {
  if (messageKind(message) !== messageKind(english))
    return [`${name}: not the kind of its English`];
  const found: string[] = [];
  const texts = textsOf(message);
  const source = textsOf(english);
  const [has, needs] = [[...texts.keys()], [...partsNeeded(english, language)]].map((parts) =>
    parts.sort().join(', ')
  );
  if (typeof english === 'object' && has !== needs) found.push(`${name}: has ${has}, not ${needs}`);
  for (const [part, text] of texts) {
    // Each form of a count names what any form of the English does: Croatian's `one` is 21 too.
    const theirs =
      source.has(part) && messageKind(english) === 'select' ? [source.get(part)!] : source.values();
    const [ours, needed] = [placesIn([text]), placesIn(theirs)];
    if (ours !== needed) found.push(`${at(name, part)}: places ${ours}, not ${needed}`);
    const said = NEVER_SAID[language].filter((word) => neverSaid(word).test(text));
    found.push(
      ...[...wordProblems(text), ...said.map((word) => `says "${word}"`)].map(
        (problem) => `${at(name, part)}: ${problem}`
      )
    );
  }
  return found;
}

/** Whether every part a translation shares with its English is the English, and has words in it. */
function readsAsEnglish(message: Message, english: Message): boolean {
  const source = textsOf(english);
  const shared = [...textsOf(message)].filter(([part]) => source.has(part));
  return (
    shared.some(([, text]) => hasWords(text)) &&
    shared.every(([part, text]) => source.get(part) === text)
  );
}

/** What is wrong with a translation of one screen, a line for each. */
export function translationProblems(
  catalog: Catalog,
  english: Messages,
  language: Translated
): string[] {
  const names = [...new Set([...Object.keys(english), ...Object.keys(catalog.messages)])];
  return names.flatMap((name) => {
    const [message, source] = [catalog.messages[name], english[name]];
    if (source === undefined) return [`${name}: the English has none`];
    if (message === undefined) return [`${name}: missing`];
    const same = readsAsEnglish(message, source);
    const meant = catalog.sameAsEnglish?.includes(name) ?? false;
    return [
      ...messageProblems(name, message, source, language),
      ...(same && !meant ? [`${name}: still English; say so in sameAsEnglish if it is meant`] : []),
      ...(meant && !same ? [`${name}: in sameAsEnglish, and is not the English`] : []),
    ];
  });
}
