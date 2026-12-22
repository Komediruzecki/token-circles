#!/usr/bin/env node
/**
 * Looks at every address and every project in shared/freeAlternatives.json, and says what a person
 * should look at: a page that is gone or leads elsewhere, a project that is archived, was renamed
 * or changed its licence, and an answer the app is about to stop showing because nobody has checked
 * it for twelve months.
 *
 *   node scripts/check-free-alternatives.mjs                print what it found
 *   node scripts/check-free-alternatives.mjs --issue        ... and keep one GitHub issue about it
 *   node scripts/check-free-alternatives.mjs --repo <owner/name>
 *
 * Many sites turn away a request that comes from GitHub's own addresses, or any that is not a
 * browser's. That is not a dead link, so a refusal, a timeout and a server's own error are counted
 * in the log and never reported. Only a page the site itself says is gone counts, asked twice.
 *
 * With --issue there is at most one open issue: the one this script opened, found by its author and
 * by MARKER in its text. It is rewritten in place. When nothing is left to look at it says so and
 * stays open for a person to close; when nothing is found and none is open, nothing is opened.
 *
 * Runs `gh`: signed in as you on your machine, or with GH_TOKEN in a workflow
 * (.github/workflows/free-alternatives.yml, once a month). It changes no file.
 *
 * Exit status: 0 when the check ran, whatever it found; 2 on a usage error or a failed GitHub call.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const MARKER = '<!-- free-alternatives-check -->';
export const TITLE = 'Free alternatives: links and projects to look at';
/** Who opens the issue: the workflow's own token. */
export const AUTHOR = 'github-actions[bot]';

/** Months after which the app hides an answer (ALTERNATIVES_MONTHS in shared/freeAlternatives.ts). */
export const MONTHS_SHOWN = 12;
/** How long before that it is reported: two monthly checks. */
const DAYS_AHEAD = 62;

/**
 * Projects whose licence GitHub reads wrongly, with what it reads. LibreOffice keeps three licence
 * files side by side, and GitHub reads the first; its own site says MPL-2.0. Another answer than
 * the one here is news again.
 */
const READ_WRONGLY = { 'https://github.com/LibreOffice/core': 'GPL-3.0' };

const GITLAB = new Set(['gitlab.com', 'invent.kde.org']);
const GITEA = new Set(['codeberg.org', 'gitea.wildfiregames.com']);

class CheckError extends Error {}

/** Every address in the index once, with what it belongs to. */
export function addressesOf(index) {
  const found = new Map();
  const add = (url, what) => {
    if (!url) return;
    const names = found.get(url) ?? [];
    if (!names.includes(what)) names.push(what);
    found.set(url, names);
  };
  for (const tool of Object.values(index.tools)) add(tool.link, tool.name);
  for (const entry of index.entries)
    for (const plan of entry.freePlans ?? []) add(plan.link, `${plan.service}'s free plan`);
  return [...found].map(([url, names]) => ({ url, names }));
}

const bare = (host) => host.replace(/^www\./, '');

/**
 * What an answer to `url` means: 'gone' when the site says the page is not there, 'moved' when it
 * leads to another site or drops a deep link on the front page, 'refused' when the answer says
 * nothing about the page, and 'fine'.
 */
export function verdictOf(url, { status, finalUrl, error }) {
  if (error) return error === 'ENOTFOUND' ? 'gone' : 'refused';
  if (status === 404 || status === 410) return 'gone';
  if (status < 200 || status > 299) return 'refused';
  const from = new URL(url);
  const to = new URL(finalUrl || url);
  if (bare(from.hostname) !== bare(to.hostname)) return 'moved';
  if (from.pathname !== '/' && to.pathname === '/' && !to.hash && !to.search) return 'moved';
  return 'fine';
}

/** An SPDX identifier: a name with its version (AGPL-3.0, BSD-3-Clause), or one that has none. */
const IDENTIFIER = /^(?:[A-Za-z]+-\d[\w.-]*|MIT|ISC|Zlib|Unlicense)$/;

/**
 * Whether `spdx`, as GitHub reads it from the project, is a licence the index does not name. The
 * index may name more than one ("AGPL-3.0 or GPL-3.0"). When GitHub cannot tell ("NOASSERTION", or
 * none), or the index has only words of its own ("Public domain"), there is nothing to compare.
 */
export function licenceChanged(line, spdx) {
  if (!line || !spdx || spdx === 'NOASSERTION') return false;
  const plain = (id) => id.replace(/-(?:only|or-later)$/, '');
  const named = line.split(/[\s,()]+/).filter((word) => IDENTIFIER.test(word));
  return named.length > 0 && !named.map(plain).includes(plain(spdx));
}

const pad = (n) => String(n).padStart(2, '0');

/** `date` (YYYY-MM-DD) `months` calendar months on, kept inside the month it lands in. */
export function monthsOn(date, months) {
  const [y, m, d] = date.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return `${first.getUTCFullYear()}-${pad(first.getUTCMonth() + 1)}-${pad(Math.min(d, last))}`;
}

/** What the app stops showing within DAYS_AHEAD of `today`, by the last day it shows it. */
export function dueOf(index, today) {
  const [y, m, d] = today.split('-').map(Number);
  const limit = new Date(Date.UTC(y, m - 1, d + DAYS_AHEAD)).toISOString().slice(0, 10);
  const due = new Map();
  const add = (checkedOn, what) => {
    const until = monthsOn(checkedOn, MONTHS_SHOWN);
    if (until <= limit) due.set(until, [...(due.get(until) ?? []), what]);
  };
  for (const entry of index.entries) add(entry.checkedOn, entry.id);
  for (const tool of Object.values(index.tools)) add(tool.checkedOn, tool.name);
  return [...due].sort(([a], [b]) => (a < b ? -1 : 1)).map(([until, what]) => ({ until, what }));
}

/** Text from outside, as inert code: no Markdown, no mention, no line of its own. */
export const code = (text) =>
  `\`${String(text)
    .replace(/[`\s]+/g, '')
    .slice(0, 200)}\``;

/** The issue's text. `found` is what checkIndex returns. */
export function issueBody(found, today) {
  const { gone, moved, archived, renamed, licences, due, counted } = found;
  const section = (title, lines) => (lines.length ? [`### ${title}`, '', ...lines, ''] : []);
  const parts = [
    MARKER,
    `Checked on ${today}: ${counted.addresses} addresses and ${counted.projects} projects in \`shared/freeAlternatives.json\`.`,
    '',
    ...section(
      'Page gone',
      gone.map((f) => `- ${f.names.join(', ')}: ${code(f.url)}`)
    ),
    ...section(
      'Leads somewhere else',
      moved.map((f) => `- ${f.names.join(', ')}: ${code(f.url)} now opens ${code(f.to)}`)
    ),
    ...section(
      'Project archived',
      archived.map((f) => `- ${f.name}: ${code(f.url)}`)
    ),
    ...section(
      'Project renamed',
      renamed.map((f) => `- ${f.name}: ${code(f.url)} is now ${code(f.to)}`)
    ),
    ...section(
      'Licence changed',
      licences.map((f) => `- ${f.name}: the index says ${f.index}, the project says ${code(f.now)}`)
    ),
    ...section(
      'Due for another look',
      due.map((f) => `- Shown until ${f.until}: ${f.what.join(', ')}`)
    ),
  ];
  if (anything(found))
    parts.push('Open each page, correct the file, and set `checkedOn` to the day you looked.');
  else parts.push('Nothing to look at any more, so this can be closed.');
  return `${parts.join('\n').trim()}\n`;
}

export const anything = (found) =>
  ['gone', 'moved', 'archived', 'renamed', 'licences', 'due'].some((k) => found[k].length > 0);

/** What to do with the issue: open one, rewrite the open one, or nothing. */
export function issuePlan(openIssues, found) {
  const mine = openIssues.find(
    (issue) =>
      !issue.pull_request && issue.user?.login === AUTHOR && (issue.body ?? '').includes(MARKER)
  );
  if (mine) return { do: 'update', number: mine.number };
  return anything(found) ? { do: 'open' } : { do: 'nothing' };
}

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

async function ask(url) {
  try {
    const answer = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(20_000),
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; link check)', accept: 'text/html,*/*' },
    });
    await answer.body?.cancel().catch(() => {});
    return { status: answer.status, finalUrl: answer.url };
  } catch (error) {
    return { error: error?.cause?.code ?? error?.name ?? 'failed' };
  }
}

/** The answer to `url`, asked again when the first one says it is gone: one bad minute is not that. */
async function askTwice(url, asking, pause) {
  const first = await asking(url);
  if (verdictOf(url, first) !== 'gone') return first;
  await pause(5_000);
  return asking(url);
}

/**
 * What a project's forge says about it through its API: `{ archived, licence, url }`, 'gone', or
 * null when it did not answer. Only GitHub names the licence. A project on a site of its own has
 * no API to ask, so its page is asked for like any address.
 */
async function projectOf(source, io) {
  const { hostname, pathname } = new URL(source);
  const path = pathname.replace(/^\/|\/$/g, '');
  if (hostname === 'github.com') {
    const answer = io.gh(`repos/${path}`);
    if (answer === 'gone' || !answer) return answer;
    return { archived: answer.archived, licence: answer.license?.spdx_id, url: answer.html_url };
  }
  if (GITLAB.has(hostname)) {
    const at = `https://${hostname}/api/v4/projects/${encodeURIComponent(path)}`;
    const answer = await io.fetchJson(at);
    return answer && { archived: answer.archived, url: answer.web_url };
  }
  if (GITEA.has(hostname)) {
    const answer = await io.fetchJson(`https://${hostname}/api/v1/repos/${path}`);
    return answer && { archived: answer.archived, url: answer.html_url };
  }
  const answer = await askTwice(source, io.ask, io.wait);
  const verdict = verdictOf(source, answer);
  if (verdict === 'gone') return 'gone';
  return verdict === 'refused' ? null : { archived: false, url: answer.finalUrl };
}

/** Runs `job` over `items`, `width` at a time, in order. */
async function each(items, width, job) {
  const out = [];
  for (let i = 0; i < items.length; i += width)
    out.push(...(await Promise.all(items.slice(i, i + width).map(job))));
  return out;
}

const sameAddress = (a, b) =>
  a.replace(/\/$/, '').toLowerCase() === b.replace(/\/$/, '').toLowerCase();

/** The whole check. `io` is how it reaches the outside, so a test can answer instead. */
export async function checkIndex(index, today, io) {
  const found = { gone: [], moved: [], archived: [], renamed: [], licences: [], refused: [] };
  const addresses = addressesOf(index);
  await each(addresses, 6, async ({ url, names }) => {
    const answer = await askTwice(url, io.ask, io.wait);
    const verdict = verdictOf(url, answer);
    if (verdict === 'gone') found.gone.push({ url, names });
    if (verdict === 'moved') found.moved.push({ url, names, to: answer.finalUrl });
    if (verdict === 'refused') found.refused.push({ url, why: answer.error ?? answer.status });
  });
  const sources = Object.values(index.tools).filter((tool) => tool.source);
  await each(sources, 4, async ({ name, source, licence }) => {
    const project = await projectOf(source, io);
    if (project === 'gone') return found.gone.push({ url: source, names: [name] });
    if (!project) return found.refused.push({ url: source, why: 'project' });
    if (project.archived) found.archived.push({ name, url: source });
    if (project.url && !sameAddress(project.url, source))
      found.renamed.push({ name, url: source, to: project.url });
    if (READ_WRONGLY[source] !== project.licence && licenceChanged(licence, project.licence))
      found.licences.push({ name, index: licence, now: project.licence });
  });
  const counted = { addresses: addresses.length, projects: sources.length };
  return { ...found, due: dueOf(index, today), counted };
}

function ghApi(args, input) {
  const run = spawnSync('gh', ['api', ...args], { encoding: 'utf8', input, timeout: 60_000 });
  if (run.error) throw new CheckError(`gh did not run: ${run.error.message}`);
  return run;
}

/** A project on GitHub, 'gone' when GitHub says there is none, or null when it did not answer. */
function ghProject(path) {
  const run = ghApi([path]);
  if (run.status === 0) return JSON.parse(run.stdout);
  return /HTTP 404/.test(run.stderr) ? 'gone' : null;
}

async function fetchJson(url) {
  try {
    const answer = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    return answer.ok ? await answer.json() : null;
  } catch {
    return null;
  }
}

/** One call to GitHub's API that has to work, with what it answered. */
function mustGh(args, input) {
  const run = ghApi(args, input);
  if (run.status !== 0) throw new CheckError(`GitHub refused: ${run.stderr.trim()}`);
  return JSON.parse(run.stdout);
}

/** Opens the issue, rewrites the open one, or does nothing; says which. */
export function keepIssue(repo, found, today, gh = mustGh) {
  const creator = encodeURIComponent(AUTHOR);
  const open = gh([`repos/${repo}/issues?state=open&creator=${creator}&per_page=100`]);
  const plan = issuePlan(open, found);
  if (plan.do === 'nothing') return 'Nothing to report, so no issue.';
  const text = JSON.stringify({ title: TITLE, body: issueBody(found, today) });
  if (plan.do === 'update') {
    const path = `repos/${repo}/issues/${plan.number}`;
    gh(['--method', 'PATCH', path, '--input', '-'], text);
    return `Rewrote issue #${plan.number}.`;
  }
  const made = gh(['--method', 'POST', `repos/${repo}/issues`, '--input', '-'], text);
  return `Opened issue #${made.number}.`;
}

export function parseArgs(argv) {
  const options = { issue: false, repo: process.env.GITHUB_REPOSITORY ?? null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--issue') options.issue = true;
    else if (argv[i] === '--repo' && /^[\w.-]+\/[\w.-]+$/.test(argv[i + 1] ?? '')) {
      options.repo = argv[i + 1];
      i += 1;
    } else throw new CheckError(`Unknown or incomplete option: ${argv[i]}`);
  }
  if (options.issue && !options.repo) throw new CheckError('--issue needs --repo <owner/name>.');
  return options;
}

async function main(argv) {
  const options = parseArgs(argv);
  const index = JSON.parse(
    readFileSync(new URL('../shared/freeAlternatives.json', import.meta.url))
  );
  const today = new Date().toISOString().slice(0, 10);
  const found = await checkIndex(index, today, { ask, wait, gh: ghProject, fetchJson });
  console.log(anything(found) ? issueBody(found, today) : 'Nothing to look at.');
  console.log(`Said nothing about the page (${found.refused.length}):`);
  for (const { url, why } of found.refused) console.log(`  ${why}  ${url}`);
  if (options.issue) console.log(keepIssue(options.repo, found, today));
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof CheckError ? error.message : error);
    process.exitCode = 2;
  });
}
