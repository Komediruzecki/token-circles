#!/usr/bin/env node
/**
 * CI check: no workflow in this repository may upload a database export, or a .sql, .sqlite, .db,
 * dump or backup file, where the public can download it.
 *
 * The repository is public, so any signed-in GitHub account can download its Actions artifacts, and
 * anyone can download its release assets. From 1 July to 5 November 2026 deploy-worker.yml ran
 * `d1 export` and uploaded the plain SQL as `d1-backup-<env>-<sha>` on every deploy (36 prod and 422
 * dev deploys). This check fails on that workflow and on anything shaped like it:
 *
 *   1. An upload step whose artifact name, path or file looks like a database dump or backup
 *      (scripts/database-dump-names.mjs).
 *   2. An upload step that takes wrangler's local state (`.wrangler/`, which holds D1's SQLite files),
 *      apart from its logs.
 *   3. A job that exports a database (`d1 export`, `d1 execute --remote` into a file, sqlite3's
 *      `.dump`/`.backup`, pg_dump, mysqldump, mongodump) and uploads anything at all: the file can
 *      carry any name, so the only safe rule is that such a job uploads nothing.
 *
 * Uploads are actions/upload-artifact, actions/upload-pages-artifact, softprops/action-gh-release
 * and `gh release upload|create`.
 *
 *   node scripts/check-workflow-artifacts.mjs [file-or-folder ...]   (default: .github/workflows)
 *
 * Exit status: 0 clean, 1 a finding, 2 a file that cannot be read or parsed.
 * scripts/artifact-guard.mjs is the other half: it deletes such an artifact if one gets uploaded.
 */
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { looksLikeDatabaseDump } from './database-dump-names.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const UPLOAD_ACTION =
  /(?:^|\/)(?:upload-artifact|upload-pages-artifact|action-gh-release)(?:[/@]|$)/i;
const UPLOAD_COMMAND = /\bgh\s+release\s+(?:upload|create)\b/;
const EXPORT_COMMANDS = [
  /\bd1\s+export\b/,
  /\bd1\s+execute\b.*--remote\b.*(?:>|--output\b|\btee\b)/,
  /\bd1\s+execute\b.*(?:>|--output\b|\btee\b).*--remote\b/,
  /\bsqlite3\b.*\.(?:dump|backup)\b/,
  /\bpg_dump(?:all)?\b/,
  /\bmysqldump\b/,
  /\bmongodump\b/,
];

/** Shell text with backslash-continued lines joined, so one command is one line. */
function logicalLines(text) {
  return String(text)
    .replace(/\\\r?\n/g, ' ')
    .split(/\r?\n/);
}

/** The shell a step runs: `run`, plus the commands wrangler-action takes as inputs. */
function shellTexts(step) {
  const texts = [];
  if (typeof step.run === 'string') texts.push(step.run);
  for (const key of ['command', 'preCommands', 'postCommands']) {
    const value = step.with?.[key];
    if (typeof value === 'string') texts.push(value);
  }
  return texts;
}

function exportsDatabase(step) {
  return shellTexts(step).some((text) =>
    logicalLines(text).some((line) => EXPORT_COMMANDS.some((pattern) => pattern.test(line)))
  );
}

/** What an upload step uploads: its artifact name, paths and files, or the shell that uploads. */
function uploadTargets(step) {
  const targets = [];
  if (typeof step.uses === 'string' && UPLOAD_ACTION.test(step.uses)) {
    const inputs = step.with ?? {};
    if (inputs.name != null) targets.push({ kind: 'name', value: String(inputs.name) });
    for (const key of ['path', 'files']) {
      if (inputs[key] == null) continue;
      for (const line of String(inputs[key]).split(/[\n,]/)) {
        const value = line.trim();
        // An exclusion (`!**/*.sql`) keeps a file out; it uploads nothing.
        if (value && !value.startsWith('!')) targets.push({ kind: 'path', value });
      }
    }
    return { uploads: true, targets };
  }
  const commands = shellTexts(step).flatMap((text) =>
    logicalLines(text).filter((line) => UPLOAD_COMMAND.test(line))
  );
  return {
    uploads: commands.length > 0,
    targets: commands.map((value) => ({ kind: 'command', value: value.trim() })),
  };
}

/** True for a path into wrangler's local state, where D1 keeps SQLite files; its logs are fine. */
function takesWranglerState(path) {
  const segments = path.replace(/\\/g, '/').split('/');
  const at = segments.indexOf('.wrangler');
  if (at === -1) return false;
  return segments[at + 1] !== 'logs';
}

function stepLabel(step, index) {
  return step.name ? `step "${step.name}"` : `step ${index + 1}`;
}

/** Every finding in one parsed workflow. */
export function findingsIn(workflow) {
  const findings = [];
  const jobs = workflow && typeof workflow === 'object' ? (workflow.jobs ?? {}) : {};
  for (const [jobId, job] of Object.entries(jobs)) {
    const steps = Array.isArray(job?.steps) ? job.steps : [];
    const exporting = [];
    const uploading = [];
    steps.forEach((step, index) => {
      if (!step || typeof step !== 'object') return;
      const label = stepLabel(step, index);
      if (exportsDatabase(step)) exporting.push(label);
      const { uploads, targets } = uploadTargets(step);
      if (!uploads) return;
      uploading.push(label);
      for (const target of targets) {
        if (looksLikeDatabaseDump(target.value)) {
          findings.push(
            `job "${jobId}", ${label}: uploads ${target.kind} "${target.value}", which looks like a database dump or backup.`
          );
        }
        if (target.kind === 'path' && takesWranglerState(target.value)) {
          findings.push(
            `job "${jobId}", ${label}: uploads "${target.value}", wrangler's local state, where D1 keeps its SQLite files.`
          );
        }
      }
    });
    if (exporting.length > 0 && uploading.length > 0) {
      findings.push(
        `job "${jobId}" exports a database (${exporting.join(', ')}) and uploads (${uploading.join(', ')}). A job that exports a database must not upload anything.`
      );
    }
  }
  return findings;
}

function workflowFiles(target) {
  if (statSync(target).isDirectory()) {
    return readdirSync(target)
      .filter((name) => /\.ya?ml$/.test(name))
      .sort()
      .map((name) => join(target, name));
  }
  return [target];
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    console.log('Usage: node scripts/check-workflow-artifacts.mjs [file-or-folder ...]');
    return 0;
  }
  const targets = args.length > 0 ? args : [join(ROOT, '.github', 'workflows')];
  const inActions = process.env.GITHUB_ACTIONS === 'true';
  let failed = false;
  let checked = 0;
  for (const target of targets) {
    let files;
    try {
      files = workflowFiles(target);
    } catch (err) {
      console.error(`Cannot read ${target}: ${err.message}`);
      return 2;
    }
    for (const file of files) {
      let workflow;
      try {
        workflow = parse(readFileSync(file, 'utf8'), { merge: true });
      } catch (err) {
        console.error(`Cannot parse ${file}: ${err.message}`);
        return 2;
      }
      checked += 1;
      const fromCwd = relative(process.cwd(), file);
      const shown = fromCwd && !fromCwd.startsWith('..') ? fromCwd : file;
      for (const finding of findingsIn(workflow)) {
        failed = true;
        console.error(`${shown}: ${finding}`);
        if (inActions) console.log(`::error file=${shown},title=Database dump upload::${finding}`);
      }
    }
  }
  if (failed) {
    console.error(
      'This repository is public: anyone signed in to GitHub can download its artifacts. Keep database exports on the runner and delete them there.'
    );
    return 1;
  }
  console.log(`Checked ${checked} workflow file(s): none uploads a database dump.`);
  return 0;
}

function isEntryPoint() {
  try {
    return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) process.exit(main());
