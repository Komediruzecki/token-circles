#!/usr/bin/env node
// Prints the database_id an environment's D1 binding points at, read from wrangler.jsonc by
// wrangler's own config reader (comments, trailing commas and env inheritance as wrangler sees
// them). It makes no API call.
//
// deploy-worker.yml uses it so the standby prune never deletes the database the prod Worker is
// bound to: after a restore from a standby clone (docs/deploy-update-pipeline.md), that standby is
// the live database, and its name still matches the prune's `finance-manager-backup-*`.
//
// Usage: node scripts/d1-binding-id.mjs [env=prod] [binding=DB]
import { unstable_readConfig } from 'wrangler';

const [env = 'prod', binding = 'DB'] = process.argv.slice(2);
const configPath = new URL('../wrangler.jsonc', import.meta.url).pathname;
const config = unstable_readConfig({ config: configPath, env });
const database = (config.d1_databases ?? []).find((d) => d.binding === binding);
if (!database?.database_id) {
  console.error(`No D1 binding "${binding}" with a database_id in env "${env}".`);
  process.exit(1);
}
console.log(database.database_id);
