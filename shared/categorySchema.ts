/**
 * A category as the forms, the local-first router and the Worker accept it.
 *
 * One set of rules and one set of messages, so both runtimes refuse the same body for the same
 * reason, in the same words, and a form can run the same check before it sends anything. The two
 * used to disagree: local-first refused a body with no type or color and any type but income and
 * expense, so an imported category could not be edited there; the Worker stored any type, any
 * color and a blank name on an edit, and cleared `tax_deductible` and the parent on every edit
 * that left them out (docs/plans/2026-10-07-form-errors.md).
 *
 * - A blank optional field takes its default, on a create and on an edit. A blank icon is `tag`,
 *   which the app reads as "pick one from the name".
 * - A field an edit leaves out is left alone.
 * - Valid means what storage holds and the read schema accepts (`CategorySchema` in
 *   frontend/src/schemas/models.ts): four types, not the two the forms offer.
 * - Checks that need the database (a name already in use, a parent in another profile) stay in
 *   the local handler and the Worker route, with their wording from here.
 * - Only an expense category takes a kind and a choice of whether it is needed every month
 *   (shared/guidance/kinds.ts). A body that gives either one to another type is refused; an edit
 *   that makes a category another type clears both.
 */
import { readKind } from './guidance/kinds';
import type { Kind } from './guidance/kinds';
import type { Checked, FieldErrors } from './refusal';

export const CATEGORY_TYPES = ['expense', 'income', 'transfer', 'account'] as const;
export type CategoryType = (typeof CATEGORY_TYPES)[number];

export const CATEGORY_NAME_MAX = 100;
export const DEFAULT_CATEGORY_TYPE: CategoryType = 'expense';
export const DEFAULT_CATEGORY_COLOR = '#6b7280';
export const DEFAULT_CATEGORY_ICON = 'tag';

/** The words for each refusal. A form shows them under the field; a summary joins them. */
export const CATEGORY_MESSAGES = {
  name: 'Give the category a name.',
  nameLength: `Keep the name to ${CATEGORY_NAME_MAX} characters or fewer.`,
  type: 'Choose Expense or Income.',
  color: "That color can't be used. Pick another one.",
  icon: 'Type an icon name, like utensils, or leave it blank.',
  parent: 'Choose a parent category from the list, or leave it empty.',
  taxDeductible: 'Set tax deductible to true or false.',
  excludeFromTotals: 'Set exclude from totals to true or false.',
  holdsLoans: 'Set holds loans to true or false.',
  holdsLoansExclude: 'A loan category must stay excluded from totals and charts.',
  holdsLoansType: 'Only an expense or income category can hold loans.',
  kind: 'Choose a kind from the list, or leave it empty.',
  essential: 'Set needed every month to true or false, or leave it empty for the kind to decide.',
  kindOnExpense: 'Only an expense category takes a kind.',
  essentialOnExpense: 'Only an expense category can be needed every month.',
} as const;

/**
 * The refusal for a name the profile already has, quoting the category that holds it. Without
 * the stray spaces an older version may have stored it with: `"Gym "` reads as a typo.
 */
export function categoryNameTaken(existingName: string): FieldErrors {
  return {
    name: `You already have a category called "${existingName.trim()}". Choose another name.`,
  };
}

/** The fields a category body may carry, in the order the forms show them. */
export interface CategoryInput {
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
  parent_id: number | null;
  tax_deductible: boolean;
  /** When true, excluded from income/expense totals and charts by default (balances stay intact). */
  exclude_from_totals: boolean;
  /** When true, rows in this category are tracked in Who owes whom; keeps exclude_from_totals on. */
  holds_loans: boolean;
  /** What the category holds, or null: the app then goes by the name (`effectiveKind`). */
  kind: Kind | null;
  /** 1 or 0 once the person says whether it is needed every month; null while the kind decides. */
  essential: 0 | 1 | null;
}

type Read<T> = { value: T } | { error: string };

const isBlank = (raw: unknown): boolean =>
  raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '');

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

const READERS: { [K in keyof CategoryInput]: (raw: unknown) => Read<CategoryInput[K]> } = {
  name: (raw) => {
    if (typeof raw !== 'string' || raw.trim() === '') return { error: CATEGORY_MESSAGES.name };
    const name = raw.trim();
    if (name.length > CATEGORY_NAME_MAX) return { error: CATEGORY_MESSAGES.nameLength };
    return { value: name };
  },
  type: (raw) => {
    if (isBlank(raw)) return { value: DEFAULT_CATEGORY_TYPE };
    const type = typeof raw === 'string' ? raw.trim().toLowerCase() : raw;
    return (CATEGORY_TYPES as readonly unknown[]).includes(type)
      ? { value: type as CategoryType }
      : { error: CATEGORY_MESSAGES.type };
  },
  icon: (raw) => {
    if (isBlank(raw)) return { value: DEFAULT_CATEGORY_ICON };
    return typeof raw === 'string' ? { value: raw.trim() } : { error: CATEGORY_MESSAGES.icon };
  },
  color: (raw) => {
    if (isBlank(raw)) return { value: DEFAULT_CATEGORY_COLOR };
    const color = typeof raw === 'string' ? raw.trim() : '';
    return HEX_COLOR.test(color) ? { value: color } : { error: CATEGORY_MESSAGES.color };
  },
  parent_id: (raw) => {
    if (isBlank(raw)) return { value: null };
    const id = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw.trim()) : NaN;
    return Number.isInteger(id) && id > 0 ? { value: id } : { error: CATEGORY_MESSAGES.parent };
  },
  tax_deductible: (raw) => {
    if (isBlank(raw)) return { value: false };
    if (raw === true || raw === 1 || raw === 'true' || raw === '1') return { value: true };
    if (raw === false || raw === 0 || raw === 'false' || raw === '0') return { value: false };
    return { error: CATEGORY_MESSAGES.taxDeductible };
  },
  exclude_from_totals: (raw) => {
    if (isBlank(raw)) return { value: false };
    if (raw === true || raw === 1 || raw === 'true' || raw === '1') return { value: true };
    if (raw === false || raw === 0 || raw === 'false' || raw === '0') return { value: false };
    return { error: CATEGORY_MESSAGES.excludeFromTotals };
  },
  holds_loans: (raw) => {
    if (isBlank(raw)) return { value: false };
    if (raw === true || raw === 1 || raw === 'true' || raw === '1') return { value: true };
    if (raw === false || raw === 0 || raw === 'false' || raw === '0') return { value: false };
    return { error: CATEGORY_MESSAGES.holdsLoans };
  },
  kind: (raw) => {
    if (isBlank(raw)) return { value: null };
    const kind = readKind(raw);
    return kind ? { value: kind } : { error: CATEGORY_MESSAGES.kind };
  },
  essential: (raw) => {
    if (isBlank(raw)) return { value: null };
    if (raw === true || raw === 1 || raw === 'true' || raw === '1') return { value: 1 };
    if (raw === false || raw === 0 || raw === 'false' || raw === '0') return { value: 0 };
    return { error: CATEGORY_MESSAGES.essential };
  },
};

const FIELDS = Object.keys(READERS) as (keyof CategoryInput)[];

function asRecord(body: unknown): Record<string, unknown> {
  return body !== null && typeof body === 'object' && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {};
}

/** The raw value a body gives a field. The parent may also come as `parentId`. */
function rawField(body: Record<string, unknown>, field: keyof CategoryInput): unknown {
  if (field === 'parent_id' && body.parent_id === undefined) return body.parentId;
  return body[field];
}

/**
 * `type` is the type the category has once the body is stored: the body's, or on an edit that
 * leaves it out, the row's.
 */
function check(
  body: unknown,
  partial: boolean,
  storedRow?: Readonly<Record<string, unknown>>
): Checked<Partial<CategoryInput>> {
  const record = asRecord(body);
  const value: Partial<Record<keyof CategoryInput, unknown>> = {};
  const fields: FieldErrors = {};
  for (const field of FIELDS) {
    const raw = rawField(record, field);
    // On an edit, a field the body leaves out is not touched, so it is not checked either.
    if (partial && raw === undefined) continue;
    const read = READERS[field](raw);
    if ('error' in read) fields[field] = read.error;
    else value[field] = read.value;
  }
  const storedType = storedRow?.type;
  // A kind, and whether it is needed every month, belong to an expense category only.
  const type =
    value.type ??
    (typeof storedType === 'string' ? storedType.trim().toLowerCase() : DEFAULT_CATEGORY_TYPE);
  if (type !== 'expense' && fields.type === undefined) {
    if (value.kind !== undefined && value.kind !== null) {
      fields.kind = CATEGORY_MESSAGES.kindOnExpense;
    }
    if (value.essential !== undefined && value.essential !== null) {
      fields.essential = CATEGORY_MESSAGES.essentialOnExpense;
    }
    // An edit that makes the category another type clears both: they would mean nothing there.
    if (partial && value.type !== undefined) {
      value.kind = null;
      value.essential = null;
    }
  }
  // A loan category holds money lent or borrowed, so it only applies to expense/income and keeps
  // "Exclude from totals & charts" on.
  const storedHoldsLoans = storedRow
    ? READERS.holds_loans(storedRow.holds_loans)
    : { value: false };
  const effectiveHoldsLoans =
    value.holds_loans !== undefined
      ? Boolean(value.holds_loans)
      : 'value' in storedHoldsLoans
        ? storedHoldsLoans.value
        : false;
  if (effectiveHoldsLoans && fields.holds_loans === undefined) {
    if (type !== 'expense' && type !== 'income' && fields.type === undefined) {
      fields.holds_loans = CATEGORY_MESSAGES.holdsLoansType;
    }
    const rawExclude = rawField(record, 'exclude_from_totals');
    const explicitExcludeFalse = !isBlank(rawExclude) && value.exclude_from_totals === false;
    if (explicitExcludeFalse) {
      fields.exclude_from_totals = CATEGORY_MESSAGES.holdsLoansExclude;
    } else if (fields.exclude_from_totals === undefined) {
      // Turning holds_loans on keeps exclude_from_totals on automatically.
      const storedExclude = storedRow
        ? READERS.exclude_from_totals(storedRow.exclude_from_totals)
        : { value: false };
      if (!partial || !('value' in storedExclude) || !storedExclude.value) {
        value.exclude_from_totals = true;
      }
    }
  }
  return Object.keys(fields).length > 0
    ? { ok: false, fields }
    : { ok: true, value: value as Partial<CategoryInput> };
}

/** A new category: every field, defaults filled in, or why not. Unknown keys are dropped. */
export function checkCategoryCreate(body: unknown): Checked<CategoryInput> {
  return check(body, false) as Checked<CategoryInput>;
}

/**
 * An edit of a stored category: only the fields whose value the body changes, defaults for the
 * blank ones, or why not.
 *
 * A field sent with the value the row already holds is neither checked nor written. Rows saved
 * under older, looser rules hold values these rules refuse: a 3-digit or named color, a name over
 * 100 characters, a type the app does not read. The edit forms send every field they show on
 * every save, so a color-only edit of such a row would otherwise be refused for its name. What
 * the edit changes is checked like anything else.
 *
 * `stored` is the row as either runtime holds it, or the values a form opened with.
 */
export function checkCategoryEdit(body: unknown, stored: object): Checked<Partial<CategoryInput>> {
  const record = asRecord(body);
  const row = stored as Readonly<Record<string, unknown>>;
  const changed: Record<string, unknown> = {};
  for (const field of FIELDS) {
    const raw = rawField(record, field);
    if (raw !== undefined && !holds(field, raw, row[field])) changed[field] = raw;
  }
  return check(changed, true, row);
}

/**
 * Whether an edit's value for `field` says what the row holds. Both are read the way the field
 * reads a body: a parent sent as "771104", the text a form field holds, is the 771104 the row
 * holds, and a tax flag sent as false is the 0 D1 keeps. A value these rules refuse is the same
 * only as it is stored.
 *
 * A name is the same name without the space around it, even one these rules refuse: older versions
 * stored a name as typed, and a client that trims the name it sends back has not changed it. A
 * long name with a trailing space, sent back trimmed, would otherwise be checked as new and
 * refused for its length.
 */
function holds(field: keyof CategoryInput, raw: unknown, stored: unknown): boolean {
  if (raw === stored) return true;
  if (field === 'name') {
    return typeof raw === 'string' && typeof stored === 'string' && raw.trim() === stored.trim();
  }
  const sent = READERS[field](raw);
  const kept = READERS[field](stored);
  return 'value' in sent && 'value' in kept && sent.value === kept.value;
}

/**
 * Whether an edit that sets `name` renames the category it edits, so the name has to be checked
 * against the profile's other names. A change of case or surrounding space is not a rename: a
 * profile that holds "Coffee" and "coffee" from before the check can still tidy either one.
 */
export function renamesCategory(storedName: unknown, name: string): boolean {
  return !(typeof storedName === 'string' && sameCategoryName(storedName, name));
}

/** Whether two names are the same category name: case and surrounding space do not count. */
export function sameCategoryName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/**
 * The name of the category in `existing` that `name` would duplicate, or null. `exceptId` leaves
 * out the category being renamed. Both runtimes call this with the profile's categories, so they
 * agree on what a duplicate is.
 */
export function clashingCategoryName(
  existing: readonly { id: unknown; name: unknown }[],
  name: string,
  exceptId?: number
): string | null {
  for (const row of existing) {
    if (exceptId !== undefined && Number(row.id) === exceptId) continue;
    if (typeof row.name === 'string' && sameCategoryName(row.name, name)) return row.name;
  }
  return null;
}
