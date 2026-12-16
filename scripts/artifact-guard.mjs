#!/usr/bin/env node
/**
 * Lists this repository's GitHub Actions artifacts whose name looks like a database dump
 * (scripts/database-dump-names.mjs), and with --delete deletes them.
 *
 * The repository is public, so any signed-in GitHub account can download its artifacts. From
 * 1 July to 5 November 2026 deploy-worker.yml uploaded a plain `d1 export` of the database as
 * `d1-backup-<env>-<sha>` on every deploy. #696 stopped that, but a tag or a manual dispatch on an
 * older commit runs that commit's own workflow files and would upload one again.
 *
 * Runs `gh`: signed in as you on your machine, or with GH_TOKEN in a workflow.
 *
 *   node scripts/artifact-guard.mjs                list every such artifact in the repository
 *   node scripts/artifact-guard.mjs --delete       ... and delete them
 *   node scripts/artifact-guard.mjs --run <id>     only the artifacts of one workflow run
 *   node scripts/artifact-guard.mjs --repo <owner/name>
 *
 * Exit status: 0 when none can still be downloaded; 1 when at least one can, or could until this
 * run deleted it, so a workflow run goes red; 2 on a usage error or a failed GitHub call.
 *
 * .github/workflows/artifact-guard.yml runs it with --delete after every workflow that can upload
 * an artifact finishes, and once a day.
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { looksLikeDatabaseDump } from './database-dump-names.mjs';

/** One compact JSON object per artifact, whatever the page size. */
export const ARTIFACT_JQ =
  '.artifacts[] | {id, name, expired, size_in_bytes, created_at, run_id: .workflow_run.id} | tojson';

class GuardError extends Error {}

const USAGE = [
  'Usage: node scripts/artifact-guard.mjs [--delete] [--run <run-id>] [--repo <owner/name>]',
  '',
  "Lists the repository's Actions artifacts whose name looks like a database dump;",
  '--delete deletes them. Exit 0: none downloadable. Exit 1: found one. Exit 2: error.',
].join('\n');

export function parseArgs(argv) {
  const options = { delete: false, run: null, repo: null, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--delete') options.delete = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--run' || arg === '--repo') {
      const value = argv[i + 1];
      if (!value) throw new GuardError(`${arg} needs a value.`);
      if (arg === '--run') {
        if (!/^\d+$/.test(value))
          throw new GuardError(`--run takes a workflow run id, not "${value}".`);
        options.run = value;
      } else {
        if (!/^[\w.-]+\/[\w.-]+$/.test(value))
          throw new GuardError(`--repo takes owner/name, not "${value}".`);
        options.repo = value;
      }
      i += 1;
    } else throw new GuardError(`Unknown argument: ${arg}`);
  }
  return options;
}

/**
 * The repository to ask about: --repo, else the one a workflow runs in, else gh's own `{owner}/{repo}`
 * placeholders, which gh fills in from the git remote of the folder you run it in.
 */
function repository(options) {
  return options.repo || process.env.GITHUB_REPOSITORY || process.env.GH_REPO || '{owner}/{repo}';
}

function gh(args) {
  const result = spawnSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.error) throw new GuardError(`Could not run gh: ${result.error.message}`);
  if (result.status !== 0) {
    throw new GuardError(
      `gh ${args.join(' ')} failed (exit ${result.status}): ${(result.stderr || '').trim()}`
    );
  }
  return result.stdout;
}

/** The artifacts `gh api --paginate … --jq ARTIFACT_JQ` printed, one JSON object per line. */
export function parseArtifactLines(stdout) {
  return stdout
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function listArtifacts(repo, runId) {
  const path = runId
    ? `repos/${repo}/actions/runs/${runId}/artifacts?per_page=100`
    : `repos/${repo}/actions/artifacts?per_page=100`;
  return parseArtifactLines(gh(['api', '--paginate', path, '--jq', ARTIFACT_JQ]));
}

function deleteArtifact(repo, id) {
  gh(['api', '--method', 'DELETE', `repos/${repo}/actions/artifacts/${id}`]);
}

function describe(artifact) {
  const megabytes = (Number(artifact.size_in_bytes || 0) / 1e6).toFixed(1);
  const state = artifact.expired ? 'expired, its files already gone' : 'downloadable';
  return `${artifact.name}  (id ${artifact.id}, run ${artifact.run_id}, created ${artifact.created_at}, ${megabytes} MB, ${state})`;
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err.message);
    console.error(USAGE);
    return 2;
  }
  if (options.help) {
    console.log(USAGE);
    return 0;
  }

  const repo = repository(options);
  const scope = options.run ? `workflow run ${options.run}` : 'the repository';
  const inActions = process.env.GITHUB_ACTIONS === 'true';

  let artifacts;
  try {
    artifacts = listArtifacts(repo, options.run);
  } catch (err) {
    console.error(err.message);
    return 2;
  }

  const found = artifacts.filter((artifact) => looksLikeDatabaseDump(artifact.name));
  const downloadable = found.filter((artifact) => !artifact.expired);
  console.log(`Checked ${artifacts.length} artifact(s) of ${scope} in ${repo}.`);
  if (found.length === 0) {
    console.log('None of them looks like a database dump.');
    return 0;
  }

  console.log(`${found.length} look(s) like a database dump:`);
  for (const artifact of found) console.log(`  ${describe(artifact)}`);

  const deleted = [];
  const failed = [];
  if (options.delete) {
    for (const artifact of found) {
      try {
        deleteArtifact(repo, artifact.id);
        deleted.push(artifact);
        console.log(`Deleted ${artifact.name} (id ${artifact.id}).`);
      } catch (err) {
        failed.push(artifact);
        console.error(`Could not delete ${artifact.name} (id ${artifact.id}): ${err.message}`);
      }
    }
  } else {
    console.log('Nothing was deleted. Run again with --delete to delete them.');
  }

  if (inActions) {
    for (const artifact of downloadable) {
      const outcome = deleted.includes(artifact) ? 'It has been deleted' : 'It is still there';
      console.log(
        `::error title=Database dump artifact::${artifact.name} (id ${artifact.id}) from run ${artifact.run_id} looks like a database dump and was downloadable by anyone signed in to GitHub. ${outcome}. Find the workflow that uploaded it and treat its contents as published.`
      );
    }
    if (process.env.GITHUB_STEP_SUMMARY) {
      const lines = [
        '### Database dump artifacts found',
        '',
        ...found.map(
          (artifact) =>
            `- \`${artifact.name}\` (id ${artifact.id}, run ${artifact.run_id}): ${deleted.includes(artifact) ? 'deleted' : 'NOT deleted'}${artifact.expired ? ', already expired' : ''}`
        ),
        '',
      ];
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n'));
    }
  }

  if (failed.length > 0) return 2;
  return downloadable.length > 0 ? 1 : 0;
}

function isEntryPoint() {
  try {
    return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) process.exit(main());
