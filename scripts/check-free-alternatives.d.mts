/** Types for check-free-alternatives.mjs, for its test (frontend/src/__tests__/freeAlternativesCheck.test.ts). */
export const MARKER: string;
export const TITLE: string;
export const AUTHOR: string;

export interface CheckedIndex {
  tools: Record<
    string,
    { name: string; link?: string; source?: string; licence?: string; checkedOn: string }
  >;
  entries: { id: string; checkedOn: string; freePlans?: { service: string; link: string }[] }[];
}

/** What asking for a page came to: an answer, or why there was none. */
export interface PageAnswer {
  status?: number;
  finalUrl?: string;
  error?: string;
}

/** How the check reaches the outside. */
export interface Outside {
  ask: (url: string) => Promise<PageAnswer>;
  wait: (ms: number) => Promise<void>;
  gh: (path: string) => unknown;
  fetchJson: (url: string) => Promise<unknown>;
}

export interface Found {
  gone: { url: string; names: string[] }[];
  moved: { url: string; names: string[]; to: string }[];
  archived: { name: string; url: string }[];
  renamed: { name: string; url: string; to: string }[];
  licences: { name: string; index: string; now: string }[];
  refused: { url: string; why: string | number }[];
  due: { until: string; what: string[] }[];
  counted: { addresses: number; projects: number };
}

export function verdictOf(url: string, answer: PageAnswer): 'fine' | 'gone' | 'moved' | 'refused';
export function licenceChanged(line: string | undefined, spdx: string | undefined): boolean;
export function dueOf(index: CheckedIndex, today: string): Found['due'];
export function code(text: string): string;
export function issueBody(found: Found, today: string): string;
export function issuePlan(
  openIssues: object[],
  found: Found
): { do: 'open' | 'nothing' } | { do: 'update'; number: number };
export function checkIndex(index: CheckedIndex, today: string, io: Outside): Promise<Found>;
export function keepIssue(
  repo: string,
  found: Found,
  today: string,
  gh?: (args: string[], input?: string) => unknown
): string;
