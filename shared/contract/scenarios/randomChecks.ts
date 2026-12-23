/**
 * Rows that wait at a balance check, answered in random order (shared/checkedPeriod.ts,
 * shared/waitingQuestion.ts). Two accounts with typed and statement checks, some off by a little;
 * a file brings rows inside and after them; the waiting ones are imported with the check moved or
 * kept, or skipped, and today's balance is typed in between. After every step the balances, each
 * check with its difference, the rows in the app and the rows that wait equal a count kept here in
 * cents, apart from the app's. The scenarios in waitingQuestion.ts show one rule each; these look
 * for an order of steps nobody thought of. Words, dates and amounts are invented.
 */
import { dice, inCents, nthDay, written } from '../dice';
import { balanceOf, listTransactions } from '../helpers';
import { expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import { account, run, waiting } from './checkedPeriod';

const LIVES = 12;
const OPENING_DAY = '2026-10-01';
const OPENING_CENTS = 100_000;
const NAMES = ['Everyday', 'Jar'] as const;
const WORDS =
  'Alder Aspen Beech Birch Cedar Cherry Damson Dogwood Elder Elm Fig Fir Ginkgo Gorse Hazel Holly Ironwood Ivy Jasmine Juniper Kapok Kauri Larch Laurel Maple Myrtle Neem Nutmeg Oak Olive Poplar Quince Rowan Spruce Teak Viburnum Willow Yew Zelkova'.split(
    ' '
  );
const PATH = '/api/transfer-reviews/checked-period';

/** A row of the file, and what it does to each account. */
interface FileRow {
  name: string;
  day: string;
  effects: Array<{ account: number; cents: number }>;
  cells: string[];
}

interface Check {
  day: string;
  cents: number;
  /** Typed by the person, so it may move; a statement's may not. */
  typed: boolean;
}

/** One account as counted here. Its first check is the opening balance. */
interface Count {
  checks: Check[];
  rows: Array<{ day: string; cents: number }>;
}

const sum = (rows: Count['rows'], after: string, upTo = '9999-12-31'): number =>
  rows
    .filter((row) => row.day > after && row.day <= upTo)
    .reduce((total, row) => total + row.cents, 0);

/** The latest check plus the rows after it. */
function balance({ checks, rows }: Count): number {
  const last = checks[checks.length - 1]!;
  return last.cents + sum(rows, last.day);
}

/** What check `at` says beyond the check before it and the rows between the two. */
function difference({ checks, rows }: Count, at: number): number {
  const [before, check] = [checks[at - 1]!, checks[at]!];
  return check.cents - before.cents - sum(rows, before.day, check.day);
}

const life = (seed: number) =>
  scenario(
    `life ${seed}: rows wait, and each answer leaves both counts equal`,
    async (api, expect) => live(seed, api, expect)
  );

async function live(seed: number, api: ContractApi, expect: Expect): Promise<void> {
  const d = dice(seed);
  const names = d.shuffled(WORDS);
  const ids = [await account(api, expect, NAMES[0]), await account(api, expect, NAMES[1])];
  const counts = new Map<number, Count>(
    ids.map((id) => [
      id,
      { checks: [{ day: OPENING_DAY, cents: OPENING_CENTS, typed: false }], rows: [] },
    ])
  );
  const steps: string[] = [];
  const inApp = new Set<string>();
  const waits = new Set<string>();

  // No two amounts alike: two equal moves on near days are one move read twice.
  let nextAmount = 100 + d.below(400);
  const newRow = (): FileRow => {
    const name = `${names.pop()} ${names.pop()}`;
    const day = nthDay(OPENING_DAY, 1 + d.below(80));
    nextAmount += 1 + d.below(900);
    const amount = written(nextAmount);
    const at = d.below(2);
    const [here, there] = [ids[at]!, ids[1 - at]!];
    const [mine, other] = [NAMES[at]!, NAMES[1 - at]!];
    if (d.chance(0.2)) {
      return {
        name,
        day,
        effects: [
          { account: here, cents: -nextAmount },
          { account: there, cents: nextAmount },
        ],
        cells: [day, name, amount, other, mine, 'transfer'],
      };
    }
    const spent = d.chance(0.75);
    return {
      name,
      day,
      effects: [{ account: here, cents: spent ? -nextAmount : nextAmount }],
      cells: spent
        ? [day, name, `-${amount}`, 'Food', mine, 'expense']
        : [day, name, amount, 'Gifts', mine, 'income'],
    };
  };

  const anchorsOf = async (id: number): Promise<Json[]> => {
    const reply = await api.get(`/api/accounts/${id}/anchors`);
    expectOk(expect, reply, 'GET anchors');
    return (reply.body.anchors as Json[]).filter((a) => a.source !== 'migrated');
  };

  /** The app and the count say the same, everywhere a person reads it. */
  const compare = async (step: string): Promise<Json[]> => {
    steps.push(step);
    const at = `life ${seed}: ${steps.join(', ')}`;
    for (const [index, id] of ids.entries()) {
      const count = counts.get(id)!;
      const read = await balanceOf(api, expect, id);
      expect(inCents(read), `${at}: balance of ${NAMES[index]}`).toBe(balance(count));
      expect(
        (await anchorsOf(id)).map((a) => [a.as_of_date, inCents(a.balance), inCents(a.drift)]),
        `${at}: checks of ${NAMES[index]}`
      ).toEqual(count.checks.slice(1).map((c, i) => [c.day, c.cents, difference(count, i + 1)]));
    }
    const stored = (await listTransactions(api, expect)).map((row) => String(row.description));
    expect(stored.sort(), `${at}: rows in the app`).toEqual([...inApp].sort());
    const list = await waiting(api, expect);
    const items = list.items as Json[];
    const listed = items.map((item) => String(item.description));
    expect(listed.sort(), `${at}: rows that wait`).toEqual([...waits].sort());
    for (const view of list.accounts as Json[]) {
      const count = counts.get(view.account_id as number)!;
      expect(inCents(view.balance), `${at}: the list's balance`).toBe(balance(count));
    }
    return items;
  };

  /** A row goes in; with the checks moved, unless the row lands past the last that counts. */
  const enter = (row: FileRow, counting?: Map<number, string>) => {
    inApp.add(row.name);
    waits.delete(row.name);
    for (const { account: id, cents } of row.effects) {
      const count = counts.get(id)!;
      count.rows.push({ day: row.day, cents });
      const lands = count.checks.find((check, i) => i > 0 && check.day >= row.day);
      if (!counting || !lands || !(lands.day <= (counting.get(id) ?? ''))) continue;
      for (const check of count.checks.slice(1)) if (check.day >= row.day) check.cents += cents;
    }
  };

  const first = Array.from({ length: 3 + d.below(4) }, newRow);
  await run(
    api,
    expect,
    first.map((row) => row.cells),
    { importId: `checks-${seed}-1` }
  );
  for (const row of first) enter(row);
  await compare('a first file');

  for (const id of ids) {
    const count = counts.get(id)!;
    const days = new Set(Array.from({ length: 1 + d.below(3) }, () => 10 + d.below(69)));
    for (const n of [...days].sort((a, b) => a - b)) {
      const day = nthDay(OPENING_DAY, n);
      const before = count.checks[count.checks.length - 1]!;
      const cents =
        before.cents + sum(count.rows, before.day, day) + d.one([0, 0, 0, 0, 0, 50, -20, 2500]);
      const typed = d.chance(0.88);
      const reply = await api.post(`/api/accounts/${id}/anchors`, {
        as_of_date: day,
        balance: cents / 100,
        source: typed ? 'you' : 'statement',
      });
      expectOk(expect, reply, 'POST anchors');
      count.checks.push({ day, cents, typed });
    }
  }
  await compare('checks');

  const second = Array.from({ length: 3 + d.below(7) }, newRow);
  const file = d.shuffled([...first, ...second]).map((row) => row.cells);
  await run(api, expect, file, { importId: `checks-${seed}-2` });
  for (const item of (await waiting(api, expect)).items as Json[]) waits.add(item.description);
  for (const row of second) if (!waits.has(row.name)) enter(row);
  let items = await compare(`a second file, ${waits.size} wait`);

  for (let step = 0; waits.size > 0 && step < 30; step++) {
    if (d.chance(0.12)) {
      const id = d.one(ids);
      const count = counts.get(id)!;
      const cents = balance(count) + d.one([0, 0, 130, -4000]);
      const reply = await api.post(`/api/accounts/${id}/history`, { balance: cents / 100 });
      expectOk(expect, reply, 'POST history');
      const today = (await anchorsOf(id)).map((a) => String(a.as_of_date)).sort();
      const day = today[today.length - 1]!;
      count.checks = count.checks.filter((check) => check.day !== day);
      count.checks.push({ day, cents, typed: true });
      items = await compare("today's balance");
    }
    const picked = items.filter(() => d.chance(0.6));
    if (picked.length === 0) continue;
    const rows = picked.map((item) => second.find((row) => row.name === item.description)!);
    const body: Record<string, unknown> = { ids: picked.map((item) => item.id) };
    const said = rows.map((row) => row.name).join(' and ');

    if (d.chance(0.2)) {
      expectOk(expect, await api.post(`${PATH}/skip`, body), 'POST skip');
      for (const row of rows) waits.delete(row.name);
      items = await compare(`skip ${said}`);
      continue;
    }

    const move = d.chance(0.55);
    const counting = new Map<number, string>();
    for (const id of ids) {
      for (const a of await anchorsOf(id)) if (!a.flagged) counting.set(id, String(a.as_of_date));
    }
    const reply = await api.post(`${PATH}/import`, move ? { ...body, check: 'move' } : body);
    if (reply.status === 409) {
      items = await compare(`${said} refused as ${String(reply.body.code)}`);
      if (move) {
        const statement = rows.some((row) =>
          row.effects.some(({ account: id }) =>
            counts.get(id)!.checks.some((c, i) => i > 0 && c.day >= row.day && !c.typed)
          )
        );
        expect(statement, `life ${seed}: only a statement's check refuses to move`).toBe(true);
        continue;
      }
      const yes = await api.post(`${PATH}/import`, { ...body, confirmCheckChange: true });
      expectOk(expect, yes, 'POST import, confirmed');
    } else {
      expectOk(expect, reply, 'POST import');
    }
    for (const row of rows) enter(row, move ? counting : undefined);
    items = await compare(`import ${said}, checks ${move ? 'moved' : 'kept'}`);
  }

  const again = await run(api, expect, file, { importId: `checks-${seed}-3` });
  expect(again.imported, `life ${seed}: the same file again brings nothing`).toBe(0);
  await compare('the same file again');
}

export const randomChecks = Array.from({ length: LIVES }, (_, i) => life(i + 1));
