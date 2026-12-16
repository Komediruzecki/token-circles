#!/usr/bin/env node
/**
 * Checks the deploy workflows run, so a deploy proves what went live through the Cloudflare API
 * instead of trusting a public probe that the Cloudflare WAF may challenge (it answers 403 to
 * GitHub's runners at times, and the probes then skip with a warning).
 *
 * Both deploy workflows stamp every Worker version they upload:
 *   wrangler deploy --tag <first 12 of the commit> --message "$(node scripts/deploy-checks.mjs stamp …)"
 * and read it back with `wrangler deployments status --json` and `wrangler versions view --json`.
 *
 * Commands (each reads files the workflow wrote; exit 1 stops the deploy, exit 2 is a usage error or
 * a file that cannot be read):
 *
 *   stamp --version <v> --sha <commit> [--db-version <n>]
 *       Prints the version message: `version=<v> sha=<commit>` plus ` db=<n>` for the frontend.
 *   active-version-id <deployment.json>
 *       Prints the id of the version serving all traffic, from `wrangler deployments status --json`.
 *   verify-active <version.json> --sha <commit> [--version <v>] [--db-version <n>]
 *       Checks that version's stamp (`wrangler versions view <id> --json`) names this build.
 *   db-version-guard --env <dev|prod> --build <version.json> [--live <version.json>] [--live-version <version.json>]
 *       Refuses a frontend build whose IndexedDB version (version.json's dbVersion) is below the live
 *       build's. --live is the live site's /version.json, --live-version is `wrangler versions view`
 *       of the active frontend version. Pass whichever the workflow could read.
 */
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

class CheckError extends Error {}
class Refusal extends Error {}

const SHA = /^[0-9a-f]{40}$/;
// A release tag without its `v` (5.18.0) or `git describe` (5.17.6-12-gabc1234): no spaces or
// quotes, so it can sit in a version message and in a JavaScript string the build defines.
const VERSION = /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,63}$/;

function positiveInteger(value) {
  const number = typeof value === 'number' ? value : Number(String(value ?? '').trim());
  return Number.isInteger(number) && number > 0 ? number : null;
}

/** The message a deploy stamps on the Worker version it uploads. */
export function stampMessage({ version, sha, dbVersion }) {
  if (!VERSION.test(String(version ?? '')))
    throw new CheckError(`Not a release version: "${version}".`);
  if (!SHA.test(String(sha ?? ''))) throw new CheckError(`Not a full commit SHA: "${sha}".`);
  const parts = [`version=${version}`, `sha=${sha}`];
  if (dbVersion != null) {
    const db = positiveInteger(dbVersion);
    if (db === null) throw new CheckError(`Not an IndexedDB version: "${dbVersion}".`);
    parts.push(`db=${db}`);
  }
  return parts.join(' ');
}

/** The fields of a stamp message, `{version, sha, db}`; {} for a version nobody stamped. */
export function parseStamp(message) {
  const fields = {};
  for (const part of String(message ?? '')
    .trim()
    .split(/\s+/)) {
    const at = part.indexOf('=');
    if (at > 0) fields[part.slice(0, at)] = part.slice(at + 1);
  }
  return fields;
}

/** The first JSON value in `text`, skipping any warning lines a CLI printed around it. */
export function extractJson(text) {
  const trimmed = String(text).trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    // Look for the first balanced object or array instead.
  }
  for (let start = 0; start < trimmed.length; start += 1) {
    const open = trimmed[start];
    if (open !== '{' && open !== '[') continue;
    const close = open === '{' ? '}' : ']';
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < trimmed.length; i += 1) {
      const ch = trimmed[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === open) depth += 1;
      else if (ch === close) {
        depth -= 1;
        if (depth === 0) {
          try {
            return JSON.parse(trimmed.slice(start, i + 1));
          } catch {
            break;
          }
        }
      }
    }
  }
  throw new CheckError('No JSON found.');
}

function readJson(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (err) {
    throw new CheckError(`Cannot read ${path}: ${err.message}`);
  }
  try {
    return extractJson(text);
  } catch {
    throw new CheckError(`${path} holds no JSON.`);
  }
}

/** The version serving all traffic in a `wrangler deployments status --json` deployment. */
export function activeVersionId(deployment) {
  const versions = Array.isArray(deployment?.versions) ? deployment.versions : [];
  const full = versions.filter(
    (v) => Number(v?.percentage) === 100 && typeof v?.version_id === 'string'
  );
  if (versions.length !== 1 || full.length !== 1) {
    const split = versions.map((v) => `${v?.version_id} at ${v?.percentage}%`).join(', ');
    throw new Refusal(
      `The active deployment does not send all traffic to one version (${split || 'no versions'}).`
    );
  }
  return full[0].version_id;
}

/** What is wrong with the active version's stamp for this build; [] when it is this build. */
export function verifyActive(version, expected) {
  const stamp = parseStamp(version?.annotations?.['workers/message']);
  const id = version?.id ?? 'the active version';
  const problems = [];
  if (stamp.sha !== expected.sha) {
    problems.push(
      `${id} was built from ${stamp.sha ?? 'an unstamped commit'}, not ${expected.sha}.`
    );
  }
  if (expected.version != null && stamp.version !== expected.version) {
    problems.push(`${id} is version ${stamp.version ?? '(none)'}, not ${expected.version}.`);
  }
  if (expected.dbVersion != null && stamp.db !== String(expected.dbVersion)) {
    problems.push(
      `${id} opens IndexedDB ${stamp.db ?? '(not stamped)'}, not ${expected.dbVersion}.`
    );
  }
  return problems;
}

/**
 * Whether a frontend build may replace the live one, judged by IndexedDB version alone.
 *
 * A browser that opened the database at version N refuses any later open below N with a
 * VersionError, so a lower build in front of upgraded browsers cannot read their local data. The
 * live number comes from the live site's version.json, or from the active version's stamp when the
 * WAF challenges the probe; the higher of the two counts.
 *
 * A live build that predates the stamp (version.json without dbVersion, or a version nobody stamped)
 * cannot be compared. Any build made since this check exists carries dbVersion in version.json, so
 * one that lacks it is older, and the deploy goes ahead. When nothing at all can be read, prod
 * refuses and dev goes ahead with a warning.
 *
 * @returns {{ ok: boolean, message: string, warning?: string }}
 */
export function dbVersionGuard({ env, build, liveSite, liveVersion }) {
  const built = positiveInteger(build?.dbVersion);
  if (built === null) {
    throw new CheckError(`The build's version.json has no IndexedDB version (dbVersion).`);
  }
  const known = [];
  if (liveSite && typeof liveSite === 'object') {
    const fromSite = positiveInteger(liveSite.dbVersion);
    if (fromSite !== null) known.push({ number: fromSite, source: 'the live version.json' });
  }
  if (liveVersion && typeof liveVersion === 'object') {
    const fromStamp = positiveInteger(parseStamp(liveVersion.annotations?.['workers/message']).db);
    if (fromStamp !== null)
      known.push({ number: fromStamp, source: 'the active version on Cloudflare' });
  }

  if (known.length > 0) {
    const live = known.reduce((a, b) => (b.number > a.number ? b : a));
    if (built < live.number) {
      return {
        ok: false,
        message:
          `This build opens IndexedDB at version ${built}, below the live build's ${live.number} (${live.source}). ` +
          `Browsers that opened version ${live.number} refuse ${built} with a VersionError, and the app could not read ` +
          `their local data. Never deploy an older build over a newer one: revert on main and deploy forward.`,
      };
    }
    return {
      ok: true,
      message: `IndexedDB version ${built}, live ${live.number} (${live.source}): not going down.`,
    };
  }

  const readSomething = Boolean(liveSite) || Boolean(liveVersion);
  if (readSomething) {
    return {
      ok: true,
      message: `IndexedDB version ${built}. The live build predates the dbVersion stamp, so it is older than this check.`,
    };
  }
  if (env === 'prod') {
    return {
      ok: false,
      message:
        `Could not read the live build's IndexedDB version: the public version.json probe and the Cloudflare API ` +
        `both failed. Refusing to deploy prod without it. Rerun this job once either answers.`,
    };
  }
  return {
    ok: true,
    message: `IndexedDB version ${built}. The live version could not be read; ${env} deploys anyway.`,
    warning: `Could not read the live build's IndexedDB version on ${env}; deployed without the check.`,
  };
}

function options(argv, names) {
  const found = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const name = arg.slice(2);
      if (!names.includes(name)) throw new CheckError(`Unknown option ${arg}.`);
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--'))
        throw new CheckError(`${arg} needs a value.`);
      found[name] = value;
      i += 1;
    } else {
      found._.push(arg);
    }
  }
  return found;
}

function run(argv) {
  const [command, ...rest] = argv;
  switch (command) {
    case 'stamp': {
      const o = options(rest, ['version', 'sha', 'db-version']);
      console.log(stampMessage({ version: o.version, sha: o.sha, dbVersion: o['db-version'] }));
      return 0;
    }
    case 'active-version-id': {
      const o = options(rest, []);
      if (o._.length !== 1) throw new CheckError('active-version-id takes one file.');
      console.log(activeVersionId(readJson(o._[0])));
      return 0;
    }
    case 'verify-active': {
      const o = options(rest, ['sha', 'version', 'db-version']);
      if (o._.length !== 1 || !o.sha)
        throw new CheckError('verify-active takes one file and --sha.');
      const version = readJson(o._[0]);
      const problems = verifyActive(version, {
        sha: o.sha,
        version: o.version,
        dbVersion: o['db-version'],
      });
      if (problems.length > 0) {
        for (const problem of problems)
          console.error(`::error title=Active Worker version::${problem}`);
        return 1;
      }
      console.log(`Cloudflare serves ${version.id} to all traffic, built from ${o.sha}.`);
      return 0;
    }
    case 'db-version-guard': {
      const o = options(rest, ['env', 'build', 'live', 'live-version']);
      if (!o.env || !o.build) throw new CheckError('db-version-guard takes --env and --build.');
      const readIfGiven = (path) => {
        if (!path) return undefined;
        try {
          return readJson(path);
        } catch {
          return undefined;
        }
      };
      const verdict = dbVersionGuard({
        env: o.env,
        build: readJson(o.build),
        liveSite: readIfGiven(o.live),
        liveVersion: readIfGiven(o['live-version']),
      });
      if (verdict.warning)
        console.log(`::warning title=IndexedDB version check::${verdict.warning}`);
      if (!verdict.ok) {
        console.error(`::error title=IndexedDB version check::${verdict.message}`);
        return 1;
      }
      console.log(verdict.message);
      return 0;
    }
    default:
      throw new CheckError(
        'Usage: node scripts/deploy-checks.mjs <stamp|active-version-id|verify-active|db-version-guard> …'
      );
  }
}

function main() {
  try {
    return run(process.argv.slice(2));
  } catch (err) {
    if (err instanceof Refusal) {
      console.error(`::error title=Active Worker version::${err.message}`);
      return 1;
    }
    console.error(err instanceof CheckError ? err.message : String(err?.stack ?? err));
    return 2;
  }
}

function isEntryPoint() {
  try {
    return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) process.exit(main());
