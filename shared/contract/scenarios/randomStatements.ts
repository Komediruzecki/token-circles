/**
 * Payments typed by hand and the bank's statements for them, in random order (shared/joinedLines.ts,
 * shared/importPlan.ts). The person types some payments before or after the bank's line comes,
 * under their own words and up to four days off; three statements overlap and come in any order,
 * more than once, with every sure pair joined, with the pairs the person kept, or with none. In
 * between a line is separated, a row deleted or an import undone. After every step each line of an
 * import that stands is in the app exactly once, as its own row or joined to a typed row it can
 * belong to, which holds no other; each typed row reads as it was typed; and the balance is the
 * opening plus the rows. A deleted line stays away. Words, dates and amounts are invented.
 */
import { dice, inCents, nthDay, written } from '../dice';
import { addCategory, addTransaction, balanceOf, listTransactions } from '../helpers';
import { expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import { account } from './accounts';

const LIVES = 10;
const FIRST_DAY = '2026-10-05';
/** The statements' days, from and up to: each shares ten days or more with the next. */
const STATEMENTS = [
  [0, 30],
  [20, 55],
  [40, 70],
] as const;
/** How far apart a line and a typed row may be and still be one payment. */
const DAYS_APART = 5;
const MAPPING = {
  date: 0,
  description: 1,
  amount: 2,
  category: 3,
  means_of_payment: 4,
  type: 5,
  notes: 6,
};
const BANK_WORDS =
  'ALDERO BIRKANA CEDRIX DOGMARO ELDORIN FIRENTO GORSANA HAZELO IVANTRA JUNIPRO KAPOKI LARCHEN MAPLIN NUTMEGA OLIVARO POPLARO'.split(
    ' '
  );
const OWN_WORDS =
  'Basket Book Bread Breakfast Button Candle Chair Dinner Gift Haircut Hammer Kettle Ladder Lamp Lunch Milk Mirror Paint Pencil Pillow Ribbon Rope Shoes Teapot Ticket'.split(
    ' '
  );

/** A line of the bank's. */
interface Line {
  text: string;
  /** Days after FIRST_DAY. */
  at: number;
  cents: number;
  type: 'expense' | 'income';
  /** The import that brought it, while that stands. */
  by: string | null;
  deleted: boolean;
}

interface TypedRow {
  id: number;
  text: string;
  at: number;
  cents: number;
  type: 'expense' | 'income';
  category: number | null;
}

const dayOf = (at: number): string => nthDay(FIRST_DAY, at);
const counted = (n: number, text: string): string => `${text}, ${n} times`;

const life = (seed: number) =>
  scenario(
    `life ${seed}: every bank line once, every typed payment as typed`,
    async (api, expect) => live(seed, api, expect)
  );

async function live(seed: number, api: ContractApi, expect: Expect): Promise<void> {
  const d = dice(seed);
  const checking = await account(api, expect, 'Checking', 1000);
  const fun = await addCategory(api, expect, 'Fun');
  const bankWords = d.shuffled(BANK_WORDS);
  const ownWords = d.shuffled(OWN_WORDS);
  // A few amounts come back, as coffees do, so a typed payment has more than one line to join.
  const usual = Array.from({ length: 3 }, () => 200 + d.below(5000));
  const lines = Array.from({ length: 5 + d.below(10) }, (): Line => ({
    text: `${bankWords.pop()} 00${10 + d.below(89)} ZAGREB`,
    at: d.below(70),
    cents: d.chance(0.5) ? d.one(usual) : 200 + d.below(9000),
    type: d.chance(0.85) ? 'expense' : 'income',
    by: null,
    deleted: false,
  })).sort((a, b) => a.at - b.at);
  const typed: TypedRow[] = [];
  const imports = new Map<string, number>();
  const steps: string[] = [];
  const here = () => `life ${seed}: ${steps.join(', ')}`;

  const joinedTo = async (id: number): Promise<string[]> => {
    const reply = await api.get(`/api/transactions/${id}`);
    expectOk(expect, reply, `GET /api/transactions/${id}`);
    return (reply.body.joined_lines as Json[]).map((line) => String(line.description));
  };

  /** Everything the app holds, against the lines and the typed rows. Answers the joined lines. */
  const compare = async (step: string): Promise<Map<string, number>> => {
    steps.push(step);
    const rows = await listTransactions(api, expect);
    const signed = rows.map((row) => (row.type === 'income' ? 1 : -1) * inCents(row.amount));
    expect(inCents(await balanceOf(api, expect, checking)), `${here()}: balance`).toBe(
      signed.reduce((total, cents) => total + cents, 100_000)
    );
    const times = new Map<string, number>();
    const add = (text: string) => times.set(text, (times.get(text) ?? 0) + 1);
    const joined = new Map<string, number>();
    const seen: Json[] = [];
    for (const row of rows) {
      const own = typed.find((t) => t.id === row.id);
      if (!own) {
        add(String(row.description));
        continue;
      }
      seen.push([
        own.id,
        row.description,
        String(row.date).slice(0, 10),
        inCents(row.amount),
        row.type,
        row.category_id ?? null,
      ]);
      const held = await joinedTo(own.id);
      // Each line is a payment of its own: a second one on a row would be lost.
      expect(held.length, `${here()}: ${held.join(' and ')} on ${own.text}`).toBeLessThan(2);
      for (const text of held) {
        add(text);
        joined.set(text, own.id);
        const line = lines.find((l) => l.text === text)!;
        expect(
          line.cents === own.cents &&
            line.type === own.type &&
            Math.abs(line.at - own.at) <= DAYS_APART,
          `${here()}: ${text} can be ${own.text}`
        ).toBe(true);
      }
    }
    expect(
      seen.sort((a, b) => a[0] - b[0]),
      `${here()}: the typed rows`
    ).toEqual(typed.map((t) => [t.id, t.text, dayOf(t.at), t.cents, t.type, t.category]));
    expect(
      [...times].map(([text, n]) => counted(n, text)).sort(),
      `${here()}: the bank's lines`
    ).toEqual(
      lines
        .filter((line) => line.by !== null && !line.deleted)
        .map((line) => counted(1, line.text))
        .sort()
    );
    return joined;
  };

  const importStatement = async (at: number): Promise<void> => {
    const [from, upTo] = STATEMENTS[at]!;
    const part = lines.filter((line) => line.at >= from && line.at < upTo);
    if (part.length === 0) return;
    const body = {
      rows: part.map((line) => [
        dayOf(line.at),
        line.text,
        `${line.type === 'expense' ? '-' : ''}${written(line.cents)}`,
        '',
        'Checking',
        line.type === 'expense' ? 'Expense' : 'Income',
        '',
      ]),
      mapping: MAPPING,
      categoryTypes: { Checking: 'account' },
      defaultCurrency: 'EUR',
      source: { kind: 'csv', ref: `statement-${at}.csv`, statement: true },
      statementAccounts: part.map(() => 'Checking'),
    };
    // As a Sync asks, as the preview does with some pairs unticked, or as an API caller.
    const asks = d.one(['sure', 'sure', 'pairs', 'pairs', 'none'] as const);
    let joins: unknown = asks === 'sure' ? 'sure' : undefined;
    if (asks === 'pairs') {
      const preview = await api.post('/api/import/execute', { ...body, dry_run: true });
      expectOk(expect, preview, 'POST /api/import/execute, dry run');
      joins = (preview.body.join_pairs as Json[])
        .filter(() => d.chance(0.7))
        .map((pair) => ({ row: pair.row, transaction_id: pair.transaction_id }));
    }
    const importId = `statement-${seed}-${imports.size + 1}-${steps.length}`;
    const done = await api.post('/api/import/execute', { ...body, importId, joins });
    expectOk(expect, done, 'POST /api/import/execute');
    const log = await api.post('/api/import-logs', {
      import_id: importId,
      source: `statement-${at}.csv`,
      imported: done.body.imported,
      duplicates_skipped: done.body.duplicates,
      accounts_created: 0,
      categories_created: 0,
    });
    expectOk(expect, log, 'POST /api/import-logs');
    imports.set(importId, log.body.id as number);
    for (const index of [...done.body.imported_indices, ...done.body.joined_indices] as number[]) {
      const line = part[index]!;
      expect(line.by === null && !line.deleted, `${here()}: ${line.text} was not here`).toBe(true);
      line.by = importId;
    }
    await compare(`statement ${at + 1} (${asks})`);
  };

  const typePayment = async (line: Line | null): Promise<void> => {
    const text = ownWords.pop();
    if (text === undefined) return;
    const off = d.chance(0.5) ? 0 : d.below(9) - 4;
    const row = {
      text,
      at: Math.max(0, (line?.at ?? d.below(70)) + off),
      cents: line?.cents ?? d.one(usual),
      type: line?.type ?? 'expense',
      category: d.chance(0.6) ? fun : null,
    };
    const id = await addTransaction(api, expect, {
      type: row.type,
      description: text,
      amount: row.cents / 100,
      date: dayOf(row.at),
      account_id: checking,
      category_id: row.category,
    });
    typed.push({ ...row, id });
    await compare(`type ${text}`);
  };

  for (const line of lines) if (d.chance(0.45)) await typePayment(line);
  let joined = await compare('typed payments');
  for (let step = 0; step < 14; step++) {
    const what = d.one(['import', 'import', 'import', 'type', 'separate', 'delete', 'undo']);
    if (what === 'import') {
      await importStatement(d.below(3));
    } else if (what === 'type') {
      await typePayment(d.chance(0.7) ? d.one(lines) : null);
    } else if (what === 'separate' && joined.size > 0) {
      const [text, id] = d.one([...joined]);
      expectOk(expect, await api.post(`/api/transactions/${id}/separate`, {}), 'POST separate');
      steps.push(`separate ${text}`);
    } else if (what === 'delete') {
      const rows = await listTransactions(api, expect);
      if (rows.length === 0) continue;
      const row = d.one(rows);
      const own = typed.findIndex((t) => t.id === row.id);
      const gone = own < 0 ? [String(row.description)] : await joinedTo(row.id as number);
      expectOk(expect, await api.delete(`/api/transactions/${row.id}`), 'DELETE transaction');
      if (own >= 0) typed.splice(own, 1);
      for (const line of lines) if (gone.includes(line.text)) line.deleted = true;
      steps.push(`delete ${row.description}`);
    } else if (what === 'undo' && imports.size > 0) {
      const [importId, id] = d.one([...imports]);
      expectOk(expect, await api.delete(`/api/import-logs/${id}`), 'DELETE /api/import-logs/:id');
      imports.delete(importId);
      for (const line of lines) {
        if (line.by === importId) Object.assign(line, { by: null, deleted: false });
      }
      steps.push(`undo ${importId}`);
    }
    joined = await compare('look');
  }
  for (const at of [0, 1, 2]) await importStatement(at);
  expect(
    lines.filter((line) => line.by === null && !line.deleted).map((line) => line.text),
    `${here()}: lines missing in the end`
  ).toEqual([]);
}

export const randomStatements = Array.from({ length: LIVES }, (_, i) => life(i + 1));
