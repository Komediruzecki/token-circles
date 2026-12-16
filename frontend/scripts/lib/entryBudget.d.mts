// Types for entryBudget.mjs, for the TypeScript test that imports it
// (src/__tests__/entryBudget.test.ts).

export interface EntrySize {
  file: string
  raw: number
  gzip: number
}

export const ENTRY_GZIP_LIMIT: number

export function entryScript(html: string): string

export function measureEntry(distDir: string): EntrySize

export function checkEntry(entry: EntrySize, limit?: number): { ok: boolean; message: string }
