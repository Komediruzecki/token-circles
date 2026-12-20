/**
 * Table by table, row by row: what a backup restored against what it was taken from, with the
 * ids a restore gives out again left out of the comparison.
 *
 * A row's own id goes. A column that names another row (an account, a category, a transaction)
 * is replaced by what that row holds, so a transaction restored under new ids still matches its
 * original when it names the same account. Every other value is compared as it is stored.
 */
export type Row = Record<string, unknown>;
export type Tables = Record<string, Row[]>;

/** Which table a column names a row of, or null for a plain value. */
export type RefOf = (table: string, column: string) => string | null;

export interface ChangedRow {
  /** column -> [before, after], for each column whose value differs. */
  fields: Record<string, [unknown, unknown]>;
  label: string;
}

export interface TableDiff {
  table: string;
  before: number;
  after: number;
  onlyBefore: Row[];
  onlyAfter: Row[];
  changed: ChangedRow[];
}

function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0').slice(0, 6);
}

function sorted(row: Row): Row {
  return Object.fromEntries(Object.entries(row).sort(([a], [b]) => a.localeCompare(b)));
}

const LABELS = ['name', 'description', 'label', 'ticker', 'property_name', 'pattern', 'key'];

function labelOf(row: Row | undefined): string {
  if (!row) return '';
  for (const key of LABELS) if (typeof row[key] === 'string') return String(row[key]);
  return '';
}

/**
 * Each table's rows without their own id (`id`, `__rowid`) or the columns `drop` names, and with
 * every column `refOf` names replaced by the row it names: `@table:<label>#<hash of that row>`.
 */
export function canonical(
  tables: Tables,
  refOf: RefOf,
  drop: (table: string, column: string) => boolean = () => false,
  /** Tables whose rows are named by their label alone, as a profile is by its name. */
  byLabel: (table: string) => boolean = () => false
): Tables {
  const base = new Map<string, Map<string, string>>();
  const keep = (table: string, column: string) =>
    column !== 'id' && column !== '__rowid' && !drop(table, column);
  for (const [table, rows] of Object.entries(tables)) {
    const byId = new Map<string, string>();
    for (const row of rows) {
      const plain: Row = {};
      for (const [column, value] of Object.entries(row)) {
        if (keep(table, column) && !refOf(table, column)) plain[column] = value;
      }
      const text = JSON.stringify(sorted(plain));
      if (row.id !== undefined && row.id !== null) {
        byId.set(String(row.id), byLabel(table) ? labelOf(row) : `${labelOf(row)}#${hash(text)}`);
      }
    }
    base.set(table, byId);
  }
  const out: Tables = {};
  for (const [table, rows] of Object.entries(tables)) {
    out[table] = rows.map((row) => {
      const next: Row = {};
      for (const [column, value] of Object.entries(row)) {
        if (!keep(table, column)) continue;
        const target = refOf(table, column);
        if (!target || value === null || value === undefined || value === '') {
          next[column] = value;
          continue;
        }
        const named = base.get(target)?.get(String(value));
        next[column] =
          named === undefined ? `@${target}:missing(${String(value)})` : `@${target}:${named}`;
      }
      return sorted(next);
    });
  }
  return out;
}

function differing(a: Row, b: Row): Record<string, [unknown, unknown]> {
  const fields: Record<string, [unknown, unknown]> = {};
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) fields[key] = [a[key], b[key]];
  }
  return fields;
}

/**
 * Every table of either side: the rows that match exactly are left out; a row with no exact match
 * is paired with the unmatched row of the other side it differs from least, and what differs is
 * listed; what is left has no counterpart at all.
 */
export function diffTables(before: Tables, after: Tables): TableDiff[] {
  const out: TableDiff[] = [];
  for (const table of [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()) {
    const a = before[table] ?? [];
    const b = after[table] ?? [];
    const left = [...b];
    const unmatched: Row[] = [];
    for (const row of a) {
      const text = JSON.stringify(row);
      const i = left.findIndex((r) => JSON.stringify(r) === text);
      if (i >= 0) left.splice(i, 1);
      else unmatched.push(row);
    }
    const changed: ChangedRow[] = [];
    const onlyBefore: Row[] = [];
    for (const row of unmatched) {
      let best = -1;
      let fewest = Infinity;
      left.forEach((r, i) => {
        const n = Object.keys(differing(row, r)).length;
        const total = new Set([...Object.keys(row), ...Object.keys(r)]).size;
        // Paired only when most of the row is the same; otherwise it is a row of its own.
        if (n < fewest && n <= Math.max(2, Math.floor(total / 3))) {
          fewest = n;
          best = i;
        }
      });
      if (best < 0) {
        onlyBefore.push(row);
        continue;
      }
      const [match] = left.splice(best, 1);
      changed.push({ label: labelOf(row) || labelOf(match), fields: differing(row, match) });
    }
    if (changed.length || onlyBefore.length || left.length || a.length !== b.length) {
      out.push({ table, before: a.length, after: b.length, onlyBefore, onlyAfter: left, changed });
    }
  }
  return out;
}

/** A diff as one line per finding, for a test's failure message and a report. */
export function describeDiff(diffs: TableDiff[]): string[] {
  const lines: string[] = [];
  for (const d of diffs) {
    lines.push(`${d.table}: ${d.before} rows -> ${d.after}`);
    for (const c of d.changed) {
      for (const [field, [x, y]] of Object.entries(c.fields)) {
        lines.push(
          `  ~ ${c.label || '(row)'} .${field}: ${JSON.stringify(x)} -> ${JSON.stringify(y)}`
        );
      }
    }
    for (const r of d.onlyBefore) lines.push(`  - ${JSON.stringify(r)}`);
    for (const r of d.onlyAfter) lines.push(`  + ${JSON.stringify(r)}`);
  }
  return lines;
}
