#!/usr/bin/env node
// Pre-deploy check: verifies every required production Worker secret is configured
// on Cloudflare (`wrangler secret list --env prod --format json`) before a prod
// deploy touches D1 backups, migrations, or the live Worker.
//
// Safe to run in CI and locally: `wrangler secret list` returns only secret names
// and types, never secret values.
//
// Usage:
//   node scripts/check-prod-secrets.mjs [--secrets <json-file>] [--help]

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PRODUCTION_ENV = 'prod';

/**
 * Secrets required for the production API Worker (env.prod in worker/wrangler.jsonc).
 * Optional/feature-gated secrets (such as EMAIL_INGEST_SECRET) are intentionally omitted.
 */
export const REQUIRED_PROD_SECRETS = [
  'JWT_SECRET',
  'GOOGLE_CLIENT_SECRET',
  'TURNSTILE_SECRET',
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'RESEND_API_KEY',
  'SUPPORT_EMAIL',
];

/**
 * Extracts secret names from `wrangler secret list --format json` stdout, ignoring
 * any leading diagnostic or warning lines before the JSON array.
 * Returns null if the output does not contain a valid JSON array.
 */
export function parseSecretNames(text) {
  if (typeof text !== 'string') return null;
  const start = text.search(/^\[\s*(?:$|\{|\])/m);
  if (start === -1) return null;
  const end = text.lastIndexOf(']');
  if (end < start) return null;
  try {
    const list = JSON.parse(text.slice(start, end + 1));
    if (!Array.isArray(list)) return null;
    return list
      .map((entry) => entry?.name)
      .filter((name) => typeof name === 'string' && name.length > 0);
  } catch {
    return null;
  }
}

/** Returns required production secret names that are absent from `configuredNames`. */
export function findMissingProdSecrets(configuredNames) {
  const configured = new Set(configuredNames);
  return REQUIRED_PROD_SECRETS.filter((name) => !configured.has(name));
}

function listProdSecretsFromCloudflare() {
  const req = createRequire(import.meta.url);
  const wranglerPkgPath = req.resolve('wrangler/package.json');
  const wranglerPkg = req(wranglerPkgPath);
  const binRel = typeof wranglerPkg.bin === 'string' ? wranglerPkg.bin : wranglerPkg.bin?.wrangler;
  if (typeof binRel !== 'string' || binRel.length === 0) {
    return {
      status: 1,
      stdout: '',
      stderr: 'Could not locate wrangler CLI entrypoint from worker/node_modules/wrangler.',
    };
  }
  const wranglerBin = join(dirname(wranglerPkgPath), binRel);
  const workerDir = dirname(dirname(fileURLToPath(import.meta.url)));
  const result = spawnSync(
    process.execPath,
    [wranglerBin, 'secret', 'list', '--env', PRODUCTION_ENV, '--format', 'json'],
    {
      cwd: workerDir,
      encoding: 'utf8',
      shell: false,
      env: { ...process.env, CI: 'true' },
    }
  );
  if (result.error) {
    return { status: 1, stdout: '', stderr: result.error.message };
  }
  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

function printUsage() {
  console.log(
    [
      'Usage: node scripts/check-prod-secrets.mjs [--secrets <json-file>] [--help]',
      '',
      'Verifies all required production Worker secrets exist on env.prod before deploy.',
      `Required secrets (${REQUIRED_PROD_SECRETS.length}): ${REQUIRED_PROD_SECRETS.join(', ')}`,
    ].join('\n')
  );
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    printUsage();
    process.exit(0);
  }

  let secretsFile = null;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--secrets') {
      const value = args[i + 1];
      if (!value) {
        console.error('Missing file path after --secrets.');
        process.exit(1);
      }
      secretsFile = value;
      i += 1;
    } else {
      console.error(`Unknown argument: ${arg}`);
      printUsage();
      process.exit(1);
    }
  }

  const listed = secretsFile
    ? { status: 0, stdout: readFileSync(secretsFile, 'utf8'), stderr: '' }
    : listProdSecretsFromCloudflare();

  if (listed.status !== 0) {
    console.error(`wrangler secret list --env ${PRODUCTION_ENV} failed (exit ${listed.status}).`);
    if (listed.stderr.trim()) {
      console.error(listed.stderr.trim());
    }
    process.exit(1);
  }

  const names = parseSecretNames(listed.stdout);
  if (names === null) {
    console.error(
      `wrangler secret list --env ${PRODUCTION_ENV} --format json did not return a valid JSON secret list.`
    );
    if (listed.stderr.trim()) {
      console.error(listed.stderr.trim());
    }
    process.exit(1);
  }

  const missing = findMissingProdSecrets(names);
  if (missing.length > 0) {
    console.error(
      `Missing required production Worker secret(s) on env.${PRODUCTION_ENV}: ${missing.join(', ')}`
    );
    console.error(
      'Set each missing secret before deploying to prod with: pnpm -C worker exec wrangler secret put <NAME> --env prod'
    );
    process.exit(1);
  }

  console.log(
    `Verified all ${REQUIRED_PROD_SECRETS.length} required production secrets are configured on env.${PRODUCTION_ENV}.`
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
