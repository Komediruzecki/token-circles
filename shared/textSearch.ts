/**
 * A search for text in SQL that finds what `text.toLowerCase().includes(needle)` finds in the
 * browser, on D1 as in SQLite.
 *
 * Not with LIKE or GLOB. D1 refuses a pattern over 50 bytes ("LIKE or GLOB pattern too complex"),
 * which `%needle%` reaches at 49 ASCII characters, and LIKE reads `%` and `_` in a search as
 * wildcards, so a search for "100%" found every row. instr() takes the needle as it is, at any
 * length. SQLite's lower() folds ASCII letters only, so the capital of each letter beyond ASCII in
 * the needle is folded with replace() as well, given as char() code points: nothing but numbers
 * enters the SQL.
 */

/** The capitals to fold for a search beyond ASCII, as `[capital, letter]` code points. */
export function searchFolds(needle: string): Array<[capital: number, letter: number]> {
  const folds = new Map<number, number>();
  for (const ch of needle.toLowerCase()) {
    const letter = ch.codePointAt(0)!;
    if (letter < 128) continue;
    const capital = ch.toUpperCase();
    if (capital !== ch && [...capital].length === 1) folds.set(capital.codePointAt(0)!, letter);
  }
  return [...folds];
}

/**
 * SQL that is true when `column`, its case folded, contains the needle. It takes one parameter:
 * the needle lower-cased (`needle.toLowerCase()`). `column` is SQL the caller writes, never input.
 */
export function containsFolded(column: string, needle: string): string {
  let folded = `lower(${column})`;
  for (const [capital, letter] of searchFolds(needle)) {
    folded = `replace(${folded}, char(${String(capital)}), char(${String(letter)}))`;
  }
  return `instr(${folded}, ?) > 0`;
}
