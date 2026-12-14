/**
 * fuzzySearch — lightweight, zero-dependency, diacritic-insensitive fuzzy search
 * inspired by mercurypitch's fuzzy-match utility and tuned for financial records
 * (merchants, accented names, bills, loans, accounts, amounts, and badges).
 *
 * Scoring tiers per query token (in [0, 1], 0 = no match):
 *   1.00  exact field match
 *   0.95  prefix match
 *   0.90  word-boundary substring match
 *   0.82  substring match anywhere
 *   0.56..0.78  ordered subsequence / acronym match ("eb" -> "Electricity Bill")
 *   0.42..0.54  1-edit Damerau-Levenshtein typo tolerance on words >= 4 chars
 *
 * Multi-token queries require every token to match at least one searchable field
 * (AND semantics), weighted by field priority.
 */

export interface SearchField {
  text: string;
  /** Relative importance multiplier (default 1). */
  weight?: number;
}

export interface HighlightSegment {
  text: string;
  hit: boolean;
}

export interface RankedMatch<T> {
  item: T;
  score: number;
}

const COMBINING_MARKS_RE = /[\u0300-\u036f]/g;
const WORD_SPLIT_RE = /[\s/_.,\-()€$£]+/;

/** Lowercase and strip Unicode diacritics so "Tržnica" matches "trznica". */
export function normalizeSearchText(value: string): string {
  return value.normalize('NFD').replace(COMBINING_MARKS_RE, '').toLowerCase();
}

/** True when `a` and `b` are within edit distance 1 (insert, delete, substitute, or adjacent swap). */
function withinOneEdit(a: string, b: string): boolean {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  if (a === b) return true;

  // Same length: 1 substitution or 1 adjacent transposition
  if (la === lb) {
    let diff = 0;
    for (let i = 0; i < la; i++) {
      if (a[i] === b[i]) continue;
      if (i + 1 < la && a[i] === b[i + 1] && a[i + 1] === b[i]) {
        diff++;
        i++;
      } else {
        diff++;
      }
      if (diff > 1) return false;
    }
    return diff === 1;
  }

  // Length differs by 1: 1 insertion / deletion
  const shorter = la < lb ? a : b;
  const longer = la < lb ? b : a;
  let si = 0;
  let li = 0;
  let skipped = false;
  while (si < shorter.length && li < longer.length) {
    if (shorter[si] === longer[li]) {
      si++;
      li++;
    } else {
      if (skipped) return false;
      skipped = true;
      li++;
    }
  }
  return true;
}

/** Ordered subsequence score in [0, 0.78]; 0 when not a subsequence. */
function subsequenceScore(needle: string, haystack: string): number {
  if (!needle || !haystack || needle.length > haystack.length) return 0;

  // Check consecutive word-initial acronym first (e.g. "eb" -> "Electricity Bill",
  // "emg" -> "Emergency Medical Grant"), which never matches scattered non-adjacent words.
  const words = haystack.split(WORD_SPLIT_RE).filter(Boolean);
  if (needle.length >= 2 && words.length >= needle.length) {
    for (let start = 0; start <= words.length - needle.length; start++) {
      let ok = true;
      for (let k = 0; k < needle.length; k++) {
        if (words[start + k]![0] !== needle[k]) {
          ok = false;
          break;
        }
      }
      if (ok) return 0.76;
    }
  }

  let hi = 0;
  let firstIdx = -1;
  let lastIdx = -1;
  let boundaryHits = 0;
  let consecutive = 0;
  let prevIdx = -2;

  for (let ni = 0; ni < needle.length; ni++) {
    const ch = needle[ni]!;
    let found = -1;
    for (let j = hi; j < haystack.length; j++) {
      if (haystack[j] === ch) {
        found = j;
        break;
      }
    }
    if (found === -1) return 0;
    if (firstIdx === -1) firstIdx = found;
    lastIdx = found;
    if (found === 0 || WORD_SPLIT_RE.test(haystack[found - 1]!)) boundaryHits++;
    if (found === prevIdx + 1) consecutive++;
    prevIdx = found;
    hi = found + 1;
  }

  const span = Math.max(needle.length, lastIdx - firstIdx + 1);
  const compactness = needle.length / span;
  // Reject sparse scattered-letter noise (e.g. "xyz" across "with x and y and z").
  if (needle.length >= 3 && compactness < 0.35) return 0;
  const boundaryBonus = (boundaryHits / needle.length) * 0.14;
  const runBonus = (consecutive / Math.max(1, needle.length - 1)) * 0.06;
  return Math.min(0.75, 0.54 + compactness * 0.14 + boundaryBonus + runBonus);
}

/** Score a single normalized query token against a single normalized field string. */
export function scoreToken(rawToken: string, rawField: string): number {
  const token = normalizeSearchText(rawToken).trim();
  if (!token) return 1;
  const field = normalizeSearchText(rawField).trim();
  if (!field) return 0;

  if (field === token) return 1;
  const idx = field.indexOf(token);
  if (idx === 0) return 0.95;
  if (idx > 0) {
    const prev = field[idx - 1]!;
    return WORD_SPLIT_RE.test(prev) ? 0.9 : 0.82;
  }

  // Word-level prefix / 1-edit typo match (e.g. "elctricity" -> "electricity", "netflx" -> "netflix")
  const words = field.split(WORD_SPLIT_RE).filter(Boolean);
  if (token.length >= 4) {
    for (const word of words) {
      if (word.length >= 3 && withinOneEdit(token, word)) {
        return 0.52;
      }
      // Also allow 1-edit prefix match when the user hasn't finished typing a long word.
      if (word.length > token.length + 1 && withinOneEdit(token, word.slice(0, token.length))) {
        return 0.48;
      }
      if (word.length > token.length && withinOneEdit(token, word.slice(0, token.length + 1))) {
        return 0.46;
      }
    }
  }

  return subsequenceScore(token, field);
}

/**
 * Score a multi-word query against weighted fields.
 * Every whitespace-separated token must match at least one field; returns 0 otherwise.
 */
export function fuzzyScoreFields(query: string, fields: readonly SearchField[]): number {
  const trimmed = normalizeSearchText(query).trim();
  if (!trimmed) return 1;
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return 1;

  const nonEmptyFields = fields.filter((f) => f.text.trim().length > 0);
  if (nonEmptyFields.length === 0) return 0;

  let totalScore = 0;
  for (const token of tokens) {
    let bestForToken = 0;
    for (const field of nonEmptyFields) {
      const s = scoreToken(token, field.text);
      if (s > 0) {
        const weighted = s * (field.weight ?? 1);
        if (weighted > bestForToken) bestForToken = weighted;
      }
    }
    if (bestForToken <= 0) return 0;
    totalScore += bestForToken;
  }

  // Small boost if the entire multi-word query appears verbatim in the primary field.
  const fullPhrase = tokens.length > 1 ? scoreToken(trimmed, nonEmptyFields[0]!.text) : 0;
  return totalScore / tokens.length + (fullPhrase >= 0.82 ? 0.12 : 0);
}

/** Filter and rank items descending by fuzzy score (stable tie-breaker on original order). */
export function rankFuzzyItems<T>(
  query: string,
  items: readonly T[],
  getFields: (item: T) => readonly SearchField[],
  limit = 40
): RankedMatch<T>[] {
  const trimmed = query.trim();
  if (!trimmed) {
    return items.slice(0, limit).map((item) => ({ item, score: 1 }));
  }
  const matches: Array<{ item: T; score: number; index: number }> = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    const score = fuzzyScoreFields(trimmed, getFields(item));
    if (score > 0) matches.push({ item, score, index: i });
  }
  matches.sort((a, b) => b.score - a.score || a.index - b.index);
  return matches.slice(0, limit).map(({ item, score }) => ({ item, score }));
}

/**
 * Split `text` into matched / unmatched segments for safe JSX highlighting without innerHTML.
 * Preserves original casing and diacritics while matching diacritic-insensitively.
 */
export function highlightMatches(query: string, text: string): HighlightSegment[] {
  const trimmed = normalizeSearchText(query).trim();
  if (!trimmed || !text) return [{ text, hit: false }];

  // Map each index in the normalized string back to its character index in `text`.
  const chars = [...text];
  const normChars: string[] = [];
  const normToOrig: number[] = [];
  for (let i = 0; i < chars.length; i++) {
    const folded = normalizeSearchText(chars[i]!);
    for (const ch of folded) {
      normChars.push(ch);
      normToOrig.push(i);
    }
  }
  const normText = normChars.join('');
  const hitMask = new Array<boolean>(chars.length).fill(false);

  const tokens = trimmed.split(/\s+/).filter(Boolean);
  for (const token of tokens) {
    const idx = normText.indexOf(token);
    if (idx >= 0) {
      for (let k = idx; k < idx + token.length; k++) {
        const origIdx = normToOrig[k];
        if (origIdx !== undefined) hitMask[origIdx] = true;
      }
      continue;
    }
    // Fallback: mark ordered subsequence positions if compact enough.
    if (subsequenceScore(token, normText) > 0) {
      let hi = 0;
      for (let ti = 0; ti < token.length; ti++) {
        const pos = normText.indexOf(token[ti]!, hi);
        if (pos === -1) break;
        const origIdx = normToOrig[pos];
        if (origIdx !== undefined) hitMask[origIdx] = true;
        hi = pos + 1;
      }
    }
  }

  const segments: HighlightSegment[] = [];
  let curText = '';
  let curHit = hitMask[0] ?? false;
  for (let i = 0; i < chars.length; i++) {
    const isHit = hitMask[i] ?? false;
    if (isHit === curHit) {
      curText += chars[i];
    } else {
      if (curText) segments.push({ text: curText, hit: curHit });
      curText = chars[i]!;
      curHit = isHit;
    }
  }
  if (curText) segments.push({ text: curText, hit: curHit });
  return segments;
}
