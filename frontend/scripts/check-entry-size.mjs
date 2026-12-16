#!/usr/bin/env node
// check-entry-size — fail when the built entry chunk is over its gzip budget (lib/entryBudget.mjs).
//
//   pnpm -C frontend run build && pnpm -C frontend run check:entry-size [distDir]
//
// distDir defaults to frontend/dist.
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkEntry, measureEntry } from './lib/entryBudget.mjs'

const distDir = resolve(process.argv[2] ?? fileURLToPath(new URL('../dist', import.meta.url)))
const { ok, message } = checkEntry(measureEntry(distDir))
if (ok) {
  console.log(message)
} else {
  console.error(message)
  process.exitCode = 1
}
