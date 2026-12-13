/**
 * What an import's log keeps about the rows it held back and what it found, so Recent imports can
 * say which rows to fix. The Import page and the daily sheet sync write it into import_logs.details.
 */

/** At most this many held rows go into an import's log. */
export const LOGGED_SKIPPED_ROWS = 50;

export interface LoggedSkippedRow {
  /** The row in the source: row 1 is the header, so the first data row is row 2. */
  row: number;
  /** The row's date and description, as the import labels it. */
  label?: string;
  reason: string;
}

/**
 * The rows an import held back, for its log. `sent` maps the rows the import was sent back to the
 * source's rows: a subset when rows were unticked or a date range was set. Without it, the import
 * was sent every row.
 */
export function skippedRowsForLog(skipped: unknown, sent?: readonly number[]): LoggedSkippedRow[] {
  if (!Array.isArray(skipped)) return [];
  const out: LoggedSkippedRow[] = [];
  for (const item of skipped as unknown[]) {
    if (out.length >= LOGGED_SKIPPED_ROWS) break;
    if (!item || typeof item !== 'object') continue;
    const { index, label, reason } = item as { index?: unknown; label?: unknown; reason?: unknown };
    if (typeof index !== 'number' || typeof reason !== 'string') continue;
    const source = sent ? sent[index] : index;
    if (source === undefined) continue;
    out.push({
      row: source + 2,
      ...(typeof label === 'string' && label ? { label } : {}),
      reason,
    });
  }
  return out;
}

/** The sentences an import's issues said (shared/importPlan.ts), for its log. */
export function issueMessagesForLog(issues: unknown): string[] {
  if (!Array.isArray(issues)) return [];
  return (issues as unknown[])
    .map((issue) =>
      issue && typeof issue === 'object' ? (issue as { message?: unknown }).message : undefined
    )
    .filter((message): message is string => typeof message === 'string' && message !== '');
}
