/**
 * The app's texts: typed, read in the language of the moment, and in English where in doubt.
 *
 * A screen, or a set of checks, keeps its English beside itself in `<name>.messages.ts`:
 *
 *   const EN = {
 *     title: 'Entries',
 *     from: 'Paid from {account}',
 *     count: plural({ one: '{n} entry', other: '{n} entries' }),
 *   } as const;
 *   export type EntryMessages = typeof EN;
 *   export const ENTRIES = defineCopy('i18n:entries', EN);
 *
 * and reads `ENTRIES.title`, `ENTRIES.from({ account })`, `ENTRIES.count(12)`. Its Croatian is one
 * more file, `<name>.messages.hr.ts`, of the same shape:
 *
 *   registerCatalog('i18n:entries.hr', {
 *     title: 'Stavke',
 *     ...
 *   } satisfies Translation<EntryMessages>);
 *
 * so a text that is missing, one too many, or a plain text where a count belongs fails the typecheck.
 *
 * Every read asks for the language again. A plain text is a getter and the rest are functions, so
 * what is read in JSX, a memo or a function follows a change of language, and the Worker reads each
 * in the language of the request. The one way to break that is to read a text while a module loads
 * (`const TABS = [{ label: ENTRIES.title }]`): that runs once, in English, and stays so.
 *
 * English stands in one text at a time: for a language without the file, a file without the text, a
 * text of another kind, and one marked stale because its English changed since. A hole in a
 * translation is never a crash.
 *
 * A number goes in as plain digits, 1234 as "1234", in every language: pass it through format.ts to
 * group it. How to write a text: docs/languages.md.
 */
import {
  intlTag,
  language,
  TEST_LANGUAGE,
  testWriterNow,
  type AnyLanguage,
  type Translated,
} from './languages.ts';

// ── What a text can be ───────────────────────────────────────────────

/**
 * The forms of a count, by the names CLDR gives them. `other` is the one every language has. English
 * has `one` beside it, Croatian `one` (1, 21) and `few` (2, 23).
 */
export type PluralForms = { readonly other: string } & {
  readonly [Form in Exclude<Intl.LDMLPluralRule, 'other'>]?: string;
};
export type SelectCases = Readonly<Record<string, string>>;

interface Counted<Kind extends 'plural' | 'ordinal', Forms extends PluralForms = PluralForms> {
  readonly kind: Kind;
  readonly forms: Forms;
}
interface Selected<Cases extends SelectCases = SelectCases> {
  readonly kind: 'select';
  readonly cases: Cases;
}
/** Grammar none of the others can say, as a function each language writes for itself. Rarely. */
type Worked = (...args: never[]) => string;

export type Message = string | Counted<'plural'> | Counted<'ordinal'> | Selected | Worked;
export type MessageKind = 'text' | 'function' | 'plural' | 'ordinal' | 'select';

/** The texts of one screen: a flat object, a text under each name. */
export type Messages = { readonly [name: string]: Message };

/*
 * The three below are marked free of side effects, so a build drops their words together with texts
 * nobody reads in it (heldBackQuestions.messages.ts). Unmarked, a `select` keeps its words in.
 */

/** A count in words: "1 entry", "12 entries". `{n}` is the count. */
export const plural = /* @__NO_SIDE_EFFECTS__ */ <const Forms extends PluralForms>(
  forms: Forms
): Counted<'plural', Forms> => ({
  kind: 'plural',
  forms,
});

/** A place in a row: "1st", "2nd", "4th". `{n}` is the place. */
export const ordinal = /* @__NO_SIDE_EFFECTS__ */ <const Forms extends PluralForms>(
  forms: Forms
): Counted<'ordinal', Forms> => ({ kind: 'ordinal', forms });

/**
 * One whole sentence for each case: "Keep it on this phone", "Keep it in this browser". Never a word
 * pasted into a sentence, which only English allows.
 */
export const select = /* @__NO_SIDE_EFFECTS__ */ <const Cases extends SelectCases>(
  cases: Cases
): Selected<Cases> => ({
  kind: 'select',
  cases,
});

/** Which kind a text is, or undefined for what is none. */
export function messageKind(message: unknown): MessageKind | undefined {
  if (typeof message === 'string') return 'text';
  if (typeof message === 'function') return 'function';
  if (typeof message !== 'object' || message === null) return undefined;
  return (message as { readonly kind?: MessageKind }).kind;
}

// ── What a translation must be, and what a caller gets ───────────────

/** The shape a translation of `T` has: the same names, the same kind under each, any words. */
export type Translation<T extends Messages> = {
  readonly [Name in keyof T]: T[Name] extends string
    ? string
    : T[Name] extends Counted<infer Kind>
      ? Counted<Kind>
      : T[Name] extends Selected<infer Cases>
        ? Selected<{ readonly [Case in keyof Cases]: string }>
        : T[Name];
};

export type Value = string | number;

/** What no place's name has in it, so that a text can show a piece of code: `{"currency": "EUR"}`. */
type NotInAName = ' ' | '"' | "'" | ':';
/** The `{places}` of a text, read from its literal type. */
type Places<Text> = Text extends `${string}{${infer Name}}${infer Rest}`
  ? (Name extends `${string}${NotInAName}${string}` ? never : Name) | Places<Rest>
  : never;
type Values<Name extends string> = { readonly [Each in Name]: Value };

/** What a text declared without `as const` reads as: an error that says so. */
interface NotLiteral {
  readonly error: 'Declare the English texts `as const`, so that their places are typed';
}

/** A count's own place is filled by the count, or by what the caller writes it as. */
type CountValues<Forms> = Values<Exclude<Places<Forms[keyof Forms]>, 'n'>> & { readonly n?: Value };

type Read<M extends Message> = M extends string
  ? string extends M
    ? NotLiteral
    : [Places<M>] extends [never]
      ? string
      : (values: Values<Places<M>>) => string
  : M extends Counted<'plural' | 'ordinal', infer Forms>
    ? [Exclude<Places<Forms[keyof Forms]>, 'n'>] extends [never]
      ? (n: number, values?: CountValues<Forms>) => string
      : (n: number, values: CountValues<Forms>) => string
    : M extends Selected<infer Cases>
      ? [Places<Cases[keyof Cases]>] extends [never]
        ? (name: keyof Cases & string) => string
        : (name: keyof Cases & string, values: Values<Places<Cases[keyof Cases]>>) => string
      : M;

/** What a screen reads its texts through. */
export type Copy<T extends Messages> = { readonly [Name in keyof T]: Read<T[Name]> };

export type CopyId = `i18n:${string}`;
export type CatalogId = `${CopyId}.${Translated}`;

/** What a translation says about itself. */
export interface CatalogNotes<Name extends string = string> {
  /** Texts that are the English on purpose: a name, or a word the language uses as it is. */
  readonly sameAsEnglish?: readonly Name[];
  /** Texts whose English changed since. Each is read in English until it is translated again. */
  readonly stale?: readonly Name[];
}

// ── What is defined and registered ───────────────────────────────────

export interface Catalog extends CatalogNotes {
  readonly messages: Messages;
}

const defined = new Map<string, Messages>();
const catalogs = new Map<string, Catalog>();

const PLACE = /\{(\w+)\}/gu;

function filled(text: string, values: Readonly<Record<string, Value | undefined>>): string {
  return text.replace(PLACE, (written: string, name: string) => {
    const value = values[name];
    return value === undefined ? written : String(value);
  });
}

/** The text to read now: the language's own, else the English. */
function current<M extends Message>(id: string, name: string, english: M, now: AnyLanguage): M {
  if (now === 'en' || now === TEST_LANGUAGE) return english;
  const catalog = catalogs.get(`${id}.${now}`);
  if (catalog === undefined || catalog.stale?.includes(name)) return english;
  const translated = catalog.messages[name];
  return messageKind(translated) === messageKind(english) ? (translated as M) : english;
}

const shown = (text: string): string => testWriterNow()?.text(text) ?? text;

const rules = new Map<string, Intl.PluralRules>();

function formOf(forms: PluralForms, of: AnyLanguage, type: Intl.PluralRuleType, n: number): string {
  const key = `${type}:${intlTag(of)}`;
  let rule = rules.get(key);
  if (rule === undefined) {
    rule = new Intl.PluralRules(intlTag(of), { type });
    rules.set(key, rule);
  }
  return forms[rule.select(n)] ?? forms.other;
}

type Filling = Readonly<Record<string, Value | undefined>>;

function reader(id: string, name: string, english: Message) {
  if (typeof english === 'string') {
    return (values: Filling = {}) => filled(shown(current(id, name, english, language())), values);
  }
  if (typeof english === 'function') {
    return (...args: never[]) => shown(current(id, name, english, language())(...args));
  }
  if (english.kind === 'select') {
    return (picked: string, values: Filling = {}) => {
      const { cases } = current(id, name, english, language());
      return filled(shown(cases[picked] ?? english.cases[picked] ?? ''), values);
    };
  }
  const type = english.kind === 'plural' ? 'cardinal' : 'ordinal';
  return (n: number, values: Filling = {}) => {
    const now = language();
    const message = current(id, name, english, now);
    // English forms go by English rules, also where they stand in for a translation: by Croatian's,
    // which has one form for every place, 2 would be "2th".
    const form = formOf(message.forms, message === english ? 'en' : now, type, n);
    return filled(shown(form), { n, ...values });
  };
}

/**
 * The texts of one screen, as the object it reads them through.
 *
 * @param id `i18n:<name>`, unique, and what its translations are registered under
 * @param english the texts, `as const`
 */
export function defineCopy<const T extends Messages>(id: CopyId, english: T): Copy<T> {
  defined.set(id, english);
  const copy = {};
  for (const [name, message] of Object.entries(english)) {
    const read = reader(id, name, message);
    const plain = typeof message === 'string' && message.search(PLACE) === -1;
    Object.defineProperty(copy, name, {
      enumerable: true,
      ...(plain ? { get: read as () => string } : { value: read }),
    });
  }
  return copy as Copy<T>;
}

/** Register the translation of one screen's texts. Its file does so as it loads. */
export function registerCatalog<const M extends Messages>(
  key: CatalogId,
  messages: M,
  notes: CatalogNotes<keyof M & string> = {}
): void {
  catalogs.set(key, { messages, ...notes });
}

// ── For the checks ───────────────────────────────────────────────────

/** The English of every screen defined so far, by its id. */
export const definedCopies = (): ReadonlyMap<string, Messages> => defined;

/** Every translation registered so far, by `<id>.<language>`. */
export const registeredCatalogs = (): ReadonlyMap<string, Catalog> => catalogs;

/** Forget every translation, so that one test cannot reach the next. */
export function forgetCatalogs(): void {
  catalogs.clear();
}
