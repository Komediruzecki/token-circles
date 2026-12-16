/**
 * Whether a name looks like a database dump or backup: an artifact name, a file path, a glob.
 *
 * Shared by the two guards that keep a database out of this public repository's Actions artifacts:
 * scripts/check-workflow-artifacts.mjs (CI: no workflow may upload one) and scripts/artifact-guard.mjs
 * (deletes any artifact that got uploaded anyway, for example by an old workflow file run from an
 * old tag). From 1 July to 5 November 2026 deploy-worker.yml uploaded a plain `d1 export` of the
 * database as `d1-backup-<env>-<sha>`, kept for 30 days, where any signed-in GitHub account could
 * download it.
 *
 * The test is deliberately broad. A false positive costs one deleted artifact and a red run; a miss
 * publishes a copy of the database.
 */

/** Whole words that, on their own, mark a database file or a dump. */
const DUMP_WORDS = new Set([
  'd1',
  'db',
  'sql',
  'sqlite',
  'sqlite3',
  'database',
  'databases',
  'dump',
  'dumps',
  'backup',
  'backups',
  'bak',
  'pgdump',
  'mysqldump',
]);

/** Fragments that mark a dump wherever they appear inside a word: `d1backup`, `heapdump`. */
const DUMP_FRAGMENTS = ['backup', 'dump', 'sqlite', 'database', 'd1export', 'dbexport'];

/** A GitHub Actions expression, `${{ … }}`. Its words name variables, not the file. */
const EXPRESSION = /\$\{\{[^}]*\}\}/g;

/** The lower-case words of `text`, split on anything that is not a letter or digit. */
export function nameWords(text) {
  return String(text)
    .replace(EXPRESSION, ' ')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/**
 * True when `text` names, or could name, a database dump or backup: `d1-backup-prod-<sha>`,
 * `worker/d1-backup.sql`, `**\/*.sqlite`, `prod.db`, `db-dump`, `nightly_backup.tar`.
 * `${{ … }}` expressions are left out first, so `${{ steps.db.outputs.file }}` alone says nothing.
 */
export function looksLikeDatabaseDump(text) {
  return nameWords(text).some(
    (word) => DUMP_WORDS.has(word) || DUMP_FRAGMENTS.some((fragment) => word.includes(fragment))
  );
}
