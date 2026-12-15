/**
 * What an import of a Google Sheet asked, remembered for that sheet (F4): the columns, by header
 * name; the Category types, and which of them the person picked by hand; the type, starting
 * balance and date of each account an import may make; the tracking start date; and the handling
 * the person picked on the preview (whether the two records of a move link). Every import of the
 * sheet writes them, saved sheet or not, and the next import of it starts from them, whichever
 * screen runs it: Map columns on the Google Sheet tab, a saved sheet's Sync and Fetch & preview,
 * Add a sheet, and the Worker's daily sync. The person can change any of them there, and that
 * import keeps the change.
 *
 * A sheet is its spreadsheet's id and the tab's gid, '0' when the link names none, the way Keep
 * this sheet finds a saved sheet (frontend/src/features/import/keepSheet.ts). The choices belong
 * to the profile, apart from its saved sheets: removing a sheet and adding it again, Delete all
 * transactions and Clear Profile Data keep them. Deleting the profile deletes them, and a backup
 * carries them both ways.
 *
 * Those three also mark the sheet to check (`check_reason`): its next import opens Map columns
 * filled in from the choices, whichever screen starts it, and the daily sync leaves it alone until
 * an import has run, which clears the mark.
 *
 * Both runtimes read a body and a stored row here, in one set of words (GET and PUT
 * /api/import-choices), and both import paths start from `rememberedImport`.
 */
import { readAccountType } from './accountSchema';
import {
  accountValues,
  categoryValues,
  IMPORT_VALUE_TYPES,
  syncTypes,
} from './importCategoryTypes';
import type { ImportTypeHints, ImportValueType } from './importCategoryTypes';
import { autoDetectMapping, FIELD_NAMES } from './importMapping';
import { readImportHandling } from './importPlan';
import type { ImportHandling } from './importPlan';
import { readSheetUrl } from './importSourceSchema';
import { asRecord, isBlank, readDate } from './fieldReaders';
import type { Read } from './fieldReaders';
import type { Checked, FieldErrors } from './refusal';

/** A sheet as the choices are kept for it: the spreadsheet's id and the tab's gid. */
export interface SheetKey {
  sheet_id: string;
  tab: string;
}

/** The sheet a link names, or the words for a link that names none (readSheetUrl's). */
export function sheetKeyOf(raw: unknown): Read<SheetKey> {
  const link = readSheetUrl(raw);
  if ('error' in link) return link;
  return { value: { sheet_id: link.value.id, tab: link.value.gid ?? '0' } };
}

/** The choices one import of a sheet made. */
export interface ImportChoices {
  /** Each field's column, by its header; '' for a field the import left unmapped. */
  mapping: Record<string, string>;
  /** The type of each value in the category and account columns, picked by hand or not. */
  category_types: Record<string, ImportValueType>;
  /** The values whose type the person picked by hand (shared/importPlan.ts pickedCategoryTypes). */
  picked_types: string[];
  /** The type, starting balance and starting date of each account the import may make, by name. */
  account_types: Record<string, string>;
  account_balances: Record<string, string>;
  account_balance_dates: Record<string, string>;
  /** The tracking start date, YYYY-MM-DD, or '' for none. */
  start_date: string;
  /** Only the handling the person picked: the profile's rule set decides the rest. */
  handling: Partial<ImportHandling>;
}

/**
 * Why a sheet's next import opens Map columns first: its rows were deleted (Delete all
 * transactions, Clear Profile Data), or its saved sheet was removed, which keeps the rows.
 */
export const IMPORT_CHECK_REASONS = ['deleted', 'removed'] as const;
export type ImportCheckReason = (typeof IMPORT_CHECK_REASONS)[number];

/** A reason to check the sheet, or null for none: anything else is no reason. */
export function importCheckReasonOf(value: unknown): ImportCheckReason | null {
  return (IMPORT_CHECK_REASONS as readonly unknown[]).includes(value)
    ? (value as ImportCheckReason)
    : null;
}

/**
 * The choices of a sheet, as both runtimes answer them, with the mark that says to check them
 * before the next import, or null for none.
 */
export type ImportChoicesRecord = SheetKey &
  ImportChoices & { check_reason: ImportCheckReason | null };

/** The fields a body may send, each replacing what is kept. */
export const IMPORT_CHOICE_FIELDS = [
  'mapping',
  'category_types',
  'picked_types',
  'account_types',
  'account_balances',
  'account_balance_dates',
  'start_date',
  'handling',
] as const satisfies ReadonlyArray<keyof ImportChoices>;

/** What a sheet starts from before any import of it: nothing chosen. */
export function noImportChoices(): ImportChoices {
  return {
    mapping: {},
    category_types: {},
    picked_types: [],
    account_types: {},
    account_balances: {},
    account_balance_dates: {},
    start_date: '',
    handling: {},
  };
}

/** The most names one field keeps. A household's sheet names a few hundred at most. */
export const IMPORT_CHOICE_NAMES_MAX = 1000;
/** The longest name, header or starting balance kept: longer ones are left out. */
const NAME_MAX = 200;
const BALANCE_MAX = 40;

/** The words for each refusal. */
export const IMPORT_CHOICES_MESSAGES = {
  mapping: 'Send the columns as an object of fields and header names, like {"date": "Date"}.',
  category_types:
    'Send the Category types as an object of names and types, like {"Groceries": "expense"}.',
  picked_types: 'Send the names picked by hand as a list, like ["Savings"].',
  account_types:
    'Send the account types as an object of names and types, like {"Savings": "savings"}.',
  account_balances:
    'Send the starting balances as an object of names and amounts, like {"Savings": "250.00"}.',
  account_balance_dates:
    'Send the starting dates as an object of names and dates, like {"Savings": "2026-01-31"}.',
  start_date: 'Enter the tracking start date written like 2026-01-31, or leave it blank.',
  handling: 'Send the handling as an object, like {"mirroredMoves": "keep-both"}.',
  tooMany: `Keep it to ${IMPORT_CHOICE_NAMES_MAX} names or fewer.`,
  check_reason: 'Send the check reason as null, which clears it, or leave it out.',
} as const;

const M = IMPORT_CHOICES_MESSAGES;

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const FIELD_KEYS: ReadonlySet<string> = new Set(FIELD_NAMES.map((field) => field.key));

/**
 * A map of names to values, keeping each entry `keep` reads. An entry that does not read is left
 * out rather than refused: the import writes what the person typed, a starting balance included,
 * and one odd entry must not lose every other choice. Null clears the map.
 */
function readNames<T>(
  raw: unknown,
  message: string,
  keep: (value: unknown) => T | undefined
): Read<Record<string, T>> {
  if (raw === null) return { value: {} };
  if (!isObject(raw)) return { error: message };
  const out: Record<string, T> = {};
  for (const [name, value] of Object.entries(raw)) {
    if (name.trim() === '' || name.length > NAME_MAX) continue;
    const read = keep(value);
    if (read !== undefined) out[name] = read;
  }
  return Object.keys(out).length > IMPORT_CHOICE_NAMES_MAX ? { error: M.tooMany } : { value: out };
}

function readMapping(raw: unknown): Read<Record<string, string>> {
  if (raw === null) return { value: {} };
  if (!isObject(raw)) return { error: M.mapping };
  const out: Record<string, string> = {};
  for (const [field, header] of Object.entries(raw)) {
    if (FIELD_KEYS.has(field) && typeof header === 'string' && header.length <= NAME_MAX) {
      out[field] = header;
    }
  }
  return { value: out };
}

const readTypes = (raw: unknown) =>
  readNames(raw, M.category_types, (value) =>
    typeof value === 'string' && (IMPORT_VALUE_TYPES as readonly string[]).includes(value)
      ? (value as ImportValueType)
      : undefined
  );

function readPicked(raw: unknown): Read<string[]> {
  if (raw === null) return { value: [] };
  if (!Array.isArray(raw)) return { error: M.picked_types };
  const names = [
    ...new Set(
      raw.filter(
        (name): name is string =>
          typeof name === 'string' && name.trim() !== '' && name.length <= NAME_MAX
      )
    ),
  ];
  return names.length > IMPORT_CHOICE_NAMES_MAX ? { error: M.tooMany } : { value: names };
}

const readAccountTypes = (raw: unknown) =>
  readNames(raw, M.account_types, (value) =>
    isBlank(value) ? undefined : (readAccountType(value) ?? undefined)
  );

const readBalances = (raw: unknown) =>
  readNames(raw, M.account_balances, (value) => {
    if (typeof value === 'number') return Number.isFinite(value) ? String(value) : undefined;
    if (typeof value !== 'string') return undefined;
    const text = value.trim();
    return text !== '' && text.length <= BALANCE_MAX ? text : undefined;
  });

const readDates = (raw: unknown) =>
  readNames(raw, M.account_balance_dates, (value) => {
    if (isBlank(value)) return undefined;
    const read = readDate(value, M.account_balance_dates);
    return 'error' in read ? undefined : (read.value ?? undefined);
  });

function readStartDate(raw: unknown): Read<string> {
  const read = readDate(raw, M.start_date);
  return 'error' in read ? read : { value: read.value ?? '' };
}

function readHandling(raw: unknown): Read<Partial<ImportHandling>> {
  if (raw === null) return { value: {} };
  if (!isObject(raw)) return { error: M.handling };
  return { value: readImportHandling(raw) };
}

const READERS: { [K in keyof ImportChoices]: (raw: unknown) => Read<ImportChoices[K]> } = {
  mapping: readMapping,
  category_types: readTypes,
  picked_types: readPicked,
  account_types: readAccountTypes,
  account_balances: readBalances,
  account_balance_dates: readDates,
  start_date: readStartDate,
  handling: readHandling,
};

/**
 * What PUT /api/import-choices writes: the sheet, the choices the body sends, and `check: null`
 * when it clears the mark. An import sends `check_reason: null`; a write without it, such as a
 * saved sheet's new columns, leaves the mark as it is. Only a delete sets one, so a body cannot.
 */
export interface ImportChoicesWrite {
  key: SheetKey;
  choices: Partial<ImportChoices>;
  check?: null;
}

/**
 * A PUT body, checked: the sheet's link (`url`), and each choice it sends, which replaces the one
 * kept. A choice it leaves out keeps the one kept, or starts empty for a sheet with none.
 */
export function checkImportChoices(body: unknown): Checked<ImportChoicesWrite> {
  const b = asRecord(body);
  const fields: FieldErrors = {};
  const key = sheetKeyOf(b.url);
  if ('error' in key) fields.url = key.error;
  const choices: Record<string, unknown> = {};
  for (const field of IMPORT_CHOICE_FIELDS) {
    if (b[field] === undefined) continue;
    const read = READERS[field](b[field]);
    if ('error' in read) fields[field] = read.error;
    else choices[field] = read.value;
  }
  if (b.check_reason !== undefined && b.check_reason !== null) {
    fields.check_reason = M.check_reason;
  }
  if ('error' in key || Object.keys(fields).length > 0) return { ok: false, fields };
  return {
    ok: true,
    value: {
      key: key.value,
      choices: choices as Partial<ImportChoices>,
      ...(b.check_reason === null ? { check: null } : {}),
    },
  };
}

/**
 * What a change to a saved sheet (PUT /api/import-sources/:id) changes in the sheet's memory: its
 * columns and its Category types, which Sync and the daily sync would otherwise go on taking from
 * the memory. A field the saved mapping leaves out is one Sync leaves unmapped
 * (resolveHeaderMapping), so the memory keeps it unmapped; no saved mapping at all is one Sync
 * detects, as the memory does with no columns kept. Null for a change to neither, such as the sync
 * time or the schedule.
 */
export function savedSheetChoices(change: {
  mapping?: Record<string, unknown> | null;
  category_types?: Record<string, unknown> | null;
}): Partial<ImportChoices> | null {
  const out: Partial<ImportChoices> = {};
  if (change.mapping !== undefined) {
    const read = readMapping(change.mapping);
    const named = 'error' in read ? {} : read.value;
    out.mapping =
      Object.keys(named).length === 0
        ? {}
        : Object.fromEntries(FIELD_NAMES.map(({ key }) => [key, named[key] ?? '']));
  }
  if (change.category_types !== undefined) {
    const read = readTypes(change.category_types);
    out.category_types = 'error' in read ? {} : read.value;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** A stored value as an object: the Worker keeps each choice as JSON text, local-first as itself. */
function parsed(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

/**
 * A stored row as both runtimes answer it, read as a body is: the Worker's row, local-first's or a
 * backup's from either. A choice that does not read is empty.
 */
export function storedImportChoices(row: Record<string, unknown>): ImportChoicesRecord {
  const choices = noImportChoices() as unknown as Record<string, unknown>;
  for (const field of IMPORT_CHOICE_FIELDS) {
    const raw = field === 'start_date' ? row[field] : parsed(row[field]);
    if (raw === undefined || raw === null) continue;
    const read = READERS[field](raw);
    if (!('error' in read)) choices[field] = read.value;
  }
  return {
    sheet_id: String(row.sheet_id ?? ''),
    tab: isBlank(row.tab) ? '0' : String(row.tab),
    ...(choices as unknown as ImportChoices),
    check_reason: importCheckReasonOf(row.check_reason),
  };
}

/**
 * Every field's column, by header, as the import's mapping names it: '' for a field it left
 * unmapped, so the next import leaves that field unmapped too instead of guessing it again.
 */
export function mappingByHeader(
  mapping: Readonly<Record<string, number | undefined>>,
  headers: readonly string[]
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const { key } of FIELD_NAMES) {
    const index = mapping[key];
    const mapped =
      typeof index === 'number' && Number.isInteger(index) && index >= 0 && index < headers.length;
    out[key] = mapped ? String(headers[index]) : '';
  }
  return out;
}

/**
 * The columns the next import starts from. A field remembered with a header takes that header's
 * column, matched exactly, then without case; one remembered as unmapped stays unmapped. A field
 * whose header the sheet no longer has, or that the choices do not name, takes the column Map
 * columns finds for it, unless a remembered field has that column.
 */
export function rememberedMapping(
  remembered: Readonly<Record<string, string>>,
  headers: readonly string[]
): Record<string, number> {
  const out: Record<string, number> = {};
  const lower = headers.map((header) => String(header).toLowerCase());
  const open: string[] = [];
  for (const { key } of FIELD_NAMES) {
    if (!Object.prototype.hasOwnProperty.call(remembered, key)) {
      open.push(key);
      continue;
    }
    const name = remembered[key];
    if (name === '') continue;
    let index = headers.indexOf(name);
    if (index === -1) index = lower.indexOf(name.toLowerCase());
    if (index === -1) open.push(key);
    else out[key] = index;
  }
  if (open.length > 0) {
    const used = new Set(Object.values(out));
    const found = autoDetectMapping([...headers]);
    for (const key of open) {
      const index = found[key];
      if (index !== undefined && !used.has(index)) {
        out[key] = index;
        used.add(index);
      }
    }
  }
  return out;
}

/** What an import of a sheet starts from, the import's own options by their request names. */
export interface RememberedImport {
  mapping: Record<string, number>;
  /** Null when there is nothing to type: each row keeps its Type column or its amount's sign. */
  categoryTypes: Record<string, ImportValueType> | null;
  pickedCategoryTypes: string[];
  accountTypes: Record<string, string>;
  accountBalances: Record<string, string>;
  accountBalanceDates: Record<string, string>;
  startDate: string;
  handling: Partial<ImportHandling>;
}

/**
 * What an import of the sheet starts from, its rows read: the remembered columns
 * (`rememberedMapping`); the remembered types over the ones a fresh import gives (syncTypes), so a
 * value the sheet gained since is typed as Map columns types it; every pick, account choice and
 * the handling as remembered; and the tracking start date for each account the rows name that has
 * no date of its own, as Map columns gives it to every account in its table.
 */
export function rememberedImport(
  choices: ImportChoices,
  headers: readonly string[],
  rows: readonly (readonly (string | undefined)[])[],
  hints: ImportTypeHints = {}
): RememberedImport {
  const mapping = rememberedMapping(choices.mapping, headers);
  const categoryTypes = syncTypes(rows, mapping, choices.category_types, hints);
  const accountBalanceDates = { ...choices.account_balance_dates };
  if (choices.start_date && categoryTypes) {
    for (const name of [...categoryValues(rows, mapping), ...accountValues(rows, mapping)]) {
      if (categoryTypes[name] === 'account' && !accountBalanceDates[name]) {
        accountBalanceDates[name] = choices.start_date;
      }
    }
  }
  return {
    mapping,
    categoryTypes,
    pickedCategoryTypes: [...choices.picked_types],
    accountTypes: { ...choices.account_types },
    accountBalances: { ...choices.account_balances },
    accountBalanceDates,
    startDate: choices.start_date,
    handling: { ...choices.handling },
  };
}
