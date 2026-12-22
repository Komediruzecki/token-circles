#!/usr/bin/env node
/**
 * The yearly refresh of shared/pay/hrTownRows.ts. docs/pay-rules.md says when and why.
 *
 *   node scripts/pay-towns.mjs year 2028 table.xlsx --made 2027-12-17 [--set "2208=21/31 NN 148/26"]
 *   node scripts/pay-towns.mjs gazette 2028
 *
 * `year` reads the tax administration's table for a year and writes it as a new column (or over the
 * column that is there), printing every town that differs from the year before. `--set` is for a
 * decision printed after the table was made; repeat it for more than one town.
 *
 * `gazette` lists the rate decisions Narodne novine printed in the year before, so a decision the
 * table misses is seen. It compares by name and never changes the file.
 *
 * The table also holds each town's payment account. It is not read.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const FILE = fileURLToPath(new URL('../shared/pay/hrTownRows.ts', import.meta.url));

/** The rows between the backticks, as a header and records. */
export function readRows(source) {
  const [, table] = /HR_TOWN_ROWS = `\n([\s\S]*?)\n`;/.exec(source);
  const [head, ...lines] = table.split('\n');
  const years = head.split('|').slice(4);
  const towns = new Map(
    lines.map((line) => {
      const [code, name, county, cut, ...cells] = line.split('|');
      return [
        code,
        { name, county, cut, rates: Object.fromEntries(years.map((y, i) => [y, cells[i]])) },
      ];
    })
  );
  return { years, towns };
}

/** The same file with the towns in Croatian order and `made`/`checked` set for the year. */
export function writeRows(source, { years, towns }, year, made, checked) {
  const order = new Intl.Collator('hr');
  const rows = [...towns]
    .sort(([, a], [, b]) => order.compare(a.name, b.name) || order.compare(a.county, b.county))
    .map(([code, t]) => [code, t.name, t.county, t.cut, ...years.map((y) => t.rates[y])].join('|'));
  const head = ['code', 'name', 'county', 'cut', ...years].join('|');
  const entry = `  ${year}: { made: '${made}', checked: '${checked}' },`;
  return source
    .replace(/(HR_TOWN_ROWS = `\n)[\s\S]*?(\n`;)/, (_, a, b) => a + [head, ...rows].join('\n') + b)
    .replace(/((?:  \d{4}: \{ made: .*\},\n)+)/, (dates) => {
      const kept = dates.split('\n').filter((line) => line && !line.startsWith(`  ${year}:`));
      return [...kept, entry].sort().join('\n') + '\n';
    });
}

/** Percent as the table has it (0.215 or 21.5) to "21.5". */
const percent = (cell) => String(Math.round((cell > 1 ? cell : cell * 100) * 100) / 100);

/** code -> "20/30 NN 114/23" from the workbook's rows; the header row names the columns. */
export function readTable(rows) {
  const at = rows.findIndex((r) => r.some((c) => /ni[žz]a/i.test(String(c ?? ''))));
  if (at < 0) throw new Error('No header row with "niža" in it: has the table changed?');
  const head = rows[at].map((c) => String(c ?? '').toLowerCase());
  const column = (pattern) => {
    const i = head.findIndex((c) => pattern.test(c));
    if (i < 0) throw new Error(`No column ${pattern} in: ${head.join(' | ')}`);
    return i;
  };
  const code = column(/[šs]ifra/);
  const low = column(/ni[žz]a/);
  const high = column(/vi[šs]a/);
  const decision = column(/narodn|\bnn\b/);
  const found = new Map();
  for (const row of rows.slice(at + 1)) {
    if (typeof row[low] !== 'number' || row[code] == null) continue;
    // some rates come from a decision and its later correction: "143/23, 75/24"
    const number = String(row[decision] ?? '')
      .match(/\d+\/\d+/g)
      ?.join(', ');
    if (!number) throw new Error(`No decision for town ${row[code]}`);
    found.set(String(Number(row[code])), `${percent(row[low])}/${percent(row[high])} NN ${number}`);
  }
  return found;
}

function addYear(year, path, args) {
  const require = createRequire(new URL('../frontend/package.json', import.meta.url));
  const xlsx = require('xlsx');
  const book = xlsx.read(readFileSync(path));
  const rows = xlsx.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1 });
  const table = readTable(rows);
  const value = (name) => args.flatMap((a, i) => (a === name ? [args[i + 1]] : []));
  for (const fix of value('--set')) {
    const [code, cell] = fix.split('=');
    if (!table.has(code)) throw new Error(`--set names no town of the table: ${code}`);
    table.set(code, cell);
  }
  const [made] = value('--made');
  if (!/^\d{4}-\d\d-\d\d$/.test(made ?? '')) throw new Error("--made YYYY-MM-DD: the table's date");

  const source = readFileSync(FILE, 'utf8');
  const { years, towns } = readRows(source);
  const missing = [...towns.keys()].filter((code) => !table.has(code));
  const unknown = [...table.keys()].filter((code) => !towns.has(code));
  if (missing.length || unknown.length)
    throw new Error(`Towns differ. Not in the table: ${missing}. Not in the file: ${unknown}`);

  const before = String(Number(year) - 1);
  for (const [code, town] of towns) {
    town.rates[year] = table.get(code);
    const old = town.rates[before]?.split(' ')[0];
    const now = town.rates[year].split(' ')[0];
    if (old && old !== now)
      console.log(`${town.name} (${town.county}): ${old} to ${town.rates[year]}`);
  }
  const all = [...new Set([...years, year])].sort();
  const today = new Date().toLocaleDateString('sv');
  writeFileSync(FILE, writeRows(source, { years: all, towns }, year, made, today));
  console.log(`${table.size} towns written for ${year}.`);
}

async function listGazette(year) {
  const url =
    'https://narodne-novine.nn.hr/search.aspx?upit=visini+poreznih+stopa&naslovi=da&sortiraj=4' +
    `&kategorija=1&godina=${year - 1}&rpp=200&qtype=3&pretraga=da`;
  const answer = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' } });
  if (!answer.ok) throw new Error(`The gazette answered ${answer.status}`);
  const page = await answer.text();
  const { towns } = readRows(readFileSync(FILE, 'utf8'));
  const known = new Set([...towns.values()].map((t) => t.rates[year]?.split(' ').at(-1)));
  const link = /href="\/clanci\/sluzbeni\/(\d{4})_(\d\d)_(\d+)_(\d+)\.html"[^>]*>([\s\S]*?)<\/a>/g;
  const seen = new Set();
  for (const [, y, , issue, , inner] of page.matchAll(link)) {
    const title = inner
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!/poreznih stopa/i.test(title) || seen.has(title)) continue;
    seen.add(title);
    const number = `${Number(issue)}/${y.slice(2)}`;
    console.log(
      `${known.has(number) ? 'issue in the file' : 'NOT IN THE FILE  '}  NN ${number}  ${title}`
    );
  }
  console.log(
    `${seen.size} decisions printed in ${year - 1}. Read each one against its town's row.`
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , what, year, path, ...rest] = process.argv;
  if (what === 'year' && /^\d{4}$/.test(year ?? '') && path) addYear(year, path, rest);
  else if (what === 'gazette' && /^\d{4}$/.test(year ?? '')) await listGazette(Number(year));
  else {
    console.error(
      'node scripts/pay-towns.mjs year 2028 table.xlsx --made 2027-12-17\nnode scripts/pay-towns.mjs gazette 2028'
    );
    process.exit(1);
  }
}
