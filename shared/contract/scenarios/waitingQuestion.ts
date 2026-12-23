import { addTransaction, balanceOf, expectMoney, transactionForm } from '../helpers';
import { expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import {
  account,
  act,
  check,
  descriptions,
  everydayChecked,
  FILE,
  idOf,
  MAPPING,
  run,
  waiting,
} from './checkedPeriod';

// Rows waiting at a balance check, asked as one question (6.1.0, shared/waitingQuestion.ts): what
// does the bank show now? `check: 'move'` moves the checks with the rows, so no difference
// changes; `keep` imports them under the soft lock, as before. The list gives each account's two
// figures and each row's twin. Invented accounts, dates and amounts only.

async function anchorsOf(api: ContractApi, expect: Expect, accountId: number): Promise<Json[]> {
  const reply = await api.get(`/api/accounts/${accountId}/anchors`);
  expectOk(expect, reply, `GET /api/accounts/${accountId}/anchors`);
  return (reply.body.anchors as Json[]).filter((a) => a.source !== 'migrated');
}

const pick = (anchor: Json) => ({
  as_of_date: anchor.as_of_date,
  balance: Number(anchor.balance),
  drift: Number(anchor.drift),
  drift_at_save: anchor.drift_at_save === null ? null : Number(anchor.drift_at_save),
  accepted: anchor.accepted,
  flagged: anchor.flagged,
});

const SHEET = { source: { kind: 'sheet', ref: 'household-ledger' } };

export const waitingQuestion = [
  scenario(
    'the list gives each account its balance, its checks and the rows’ effects',
    async (api, expect) => {
      const { id } = await everydayChecked(api, expect);
      await run(api, expect, FILE, { importId: 'ask-1' });
      const list = await waiting(api, expect);
      expect(list.accounts).toEqual([
        {
          account_id: id,
          account: 'Everyday',
          type: 'giro',
          balance: 995.25,
          checks: [{ as_of_date: '2026-11-30', balance: 1000, source: 'you' }],
          asks: true,
        },
      ]);
      expect(
        (list.items as Json[]).map((item) => [item.description, item.effect, item.twin])
      ).toEqual([
        ['Market', -10.25, null],
        ['Bakery', -2.5, null],
      ]);
      // The same answer after an import, and for one account.
      expect((await waiting(api, expect, id)).accounts).toEqual(list.accounts);
    }
  ),

  scenario(
    'move: the check moves with the row, its difference and acceptance stay, later rows still wait',
    async (api, expect) => {
      const { id, checkId } = await everydayChecked(api, expect);
      await run(api, expect, FILE, { importId: 'move-1' });
      const [before] = await anchorsOf(api, expect, id);
      const market = await idOf(api, expect, 'Market');

      // Nothing asks: moving the check changes no difference.
      const done = await act(api, expect, 'import', { ids: [market], check: 'move' });
      expect(done).toMatchObject({
        dry_run: false,
        imported: 1,
        items: [{ id: market, outcome: 'imported' }],
        refused: [],
        balances: [{ account_id: id, account: 'Everyday', balance: 985 }],
        check_moves: [
          {
            anchor_id: checkId,
            account_id: id,
            as_of_date: '2026-11-30',
            from: 1000,
            to: 989.75,
            change: -10.25,
            rows: 1,
          },
        ],
      });
      expectMoney(expect, await balanceOf(api, expect, id), 985, 'balance');
      const [after] = await anchorsOf(api, expect, id);
      expect(pick(after!)).toEqual({ ...pick(before!), balance: 989.75 });
      expect(after!.flagged).toBe(false);
      expect(await descriptions(api, expect)).toEqual(['Cafe', 'Market']);

      // Bakery still waits at it, and so does a row a later import brings.
      const left = await waiting(api, expect);
      expect((left.items as Json[]).map((item) => item.description)).toEqual(['Bakery']);
      const kiosk = await run(api, expect, [
        ['2026-11-20', 'Kiosk', '-3.25', 'Food', 'Everyday', 'expense'],
      ]);
      expect(kiosk.waiting_at_checks.total).toBe(1);

      // The check counts the row it moved with: once the rows are gone, it holds none.
      await act(api, expect, 'skip', { account_id: id });
      expectOk(expect, await api.delete('/api/transactions'), 'DELETE /api/transactions');
      const again = await run(api, expect, FILE, { importId: 'move-2' });
      expect(again.waiting_at_checks.total, 'the check no longer has its rows').toBe(0);
    }
  ),

  scenario('move: every check on or after the row moves by it', async (api, expect) => {
    const id = await account(api, expect, 'Everyday');
    await check(api, expect, id, '2026-11-20');
    await check(api, expect, id, '2026-11-30');
    await run(api, expect, FILE, { importId: 'move-two' });
    expect((await waiting(api, expect)).accounts[0].checks).toEqual([
      { as_of_date: '2026-11-20', balance: 1000, source: 'you' },
      { as_of_date: '2026-11-30', balance: 1000, source: 'you' },
    ]);
    const before = (await anchorsOf(api, expect, id)).map(pick);

    const done = await act(api, expect, 'import', { account_id: id, check: 'move' });
    expect(done).toMatchObject({ imported: 2, balances: [{ account_id: id, balance: 982.5 }] });
    expect((done.check_moves as Json[]).map((m) => [m.as_of_date, m.from, m.to, m.rows])).toEqual([
      ['2026-11-20', 1000, 987.25, 2],
      ['2026-11-30', 1000, 987.25, 0],
    ]);
    const after = (await anchorsOf(api, expect, id)).map(pick);
    expect(after).toEqual(before.map((a) => ({ ...a, balance: 987.25 })));
    expectMoney(expect, await balanceOf(api, expect, id), 982.5, 'balance');
    expect((await waiting(api, expect)).total).toBe(0);
  }),

  scenario(
    "move is refused at a statement's check, and nothing is written",
    async (api, expect) => {
      const id = await account(api, expect, 'Everyday');
      await check(api, expect, id, '2026-11-30', 1000, 'statement');
      await run(api, expect, FILE, { importId: 'move-statement' });
      expect((await waiting(api, expect)).accounts[0]).toMatchObject({ asks: false });
      const market = await idOf(api, expect, 'Market');

      const refused = await api.post('/api/transfer-reviews/checked-period/import', {
        ids: [market],
        check: 'move',
      });
      expect(refused.status).toBe(409);
      expect(refused.body).toMatchObject({
        code: 'check_not_yours',
        error:
          "Your 30 Nov 2026 check came from a statement, so it can't move with the rows. Import them with the check kept as it is.",
      });
      expect((await waiting(api, expect)).total).toBe(2);
      expect(await descriptions(api, expect)).toEqual(['Cafe']);
      expectMoney(expect, await balanceOf(api, expect, id), 995.25, 'balance');
      expect((await anchorsOf(api, expect, id))[0]).toMatchObject({ balance: 1000 });
    }
  ),

  scenario('keep: as before, the soft lock asks, and the check stays', async (api, expect) => {
    const { id } = await everydayChecked(api, expect);
    await run(api, expect, FILE, { importId: 'keep-1' });
    const market = await idOf(api, expect, 'Market');
    const asked = await api.post('/api/transfer-reviews/checked-period/import', {
      ids: [market],
      check: 'keep',
    });
    expect(asked.status).toBe(409);
    expect(asked.body.code).toBe('anchor_check_changes');

    const done = await act(api, expect, 'import', {
      ids: [market],
      check: 'keep',
      confirmCheckChange: true,
    });
    expect(done).toMatchObject({
      imported: 1,
      balances: [{ account_id: id, balance: 995.25 }],
    });
    expect(done.check_moves).toBeUndefined();
    const [kept] = await anchorsOf(api, expect, id);
    expect(kept).toMatchObject({ balance: 1000 });
    expectMoney(expect, Number(kept!.drift), 10.25, 'drift');
  }),

  scenario(
    'move: a transfer moves the check of the side that waits, and the other balance',
    async (api, expect) => {
      const checking = await account(api, expect, 'Checking');
      const jar = await account(api, expect, 'Jar', 0);
      await check(api, expect, checking, '2026-11-30');
      await run(api, expect, [
        ['2026-11-20', 'To the jar', '30.00', 'Jar', 'Checking', 'transfer'],
      ]);
      const list = await waiting(api, expect);
      expect((list.accounts as Json[]).map((a) => a.account_id)).toEqual([checking]);
      expect((list.items as Json[])[0]).toMatchObject({ effect: -30, to_account_id: jar });

      const done = await act(api, expect, 'import', { account_id: checking, check: 'move' });
      expect(done).toMatchObject({
        imported: 1,
        balances: [
          { account_id: checking, balance: 970 },
          { account_id: jar, balance: 30 },
        ],
      });
      expect((await anchorsOf(api, expect, checking))[0]).toMatchObject({ balance: 970 });
    }
  ),

  scenario('move: an income moves the check up', async (api, expect) => {
    const { id } = await everydayChecked(api, expect);
    await run(api, expect, [['2026-11-15', 'Refund', '20.00', 'Gifts', 'Everyday', 'income']]);
    expect(((await waiting(api, expect)).items as Json[])[0]).toMatchObject({ effect: 20 });
    const done = await act(api, expect, 'import', { account_id: id, check: 'move' });
    expect(done).toMatchObject({ imported: 1, balances: [{ account_id: id, balance: 1020 }] });
    expect((await anchorsOf(api, expect, id))[0]).toMatchObject({ balance: 1020 });
  }),

  scenario('move: the same request twice moves the check once', async (api, expect) => {
    const { id } = await everydayChecked(api, expect);
    await run(api, expect, FILE, { importId: 'twice-1' });
    const market = await idOf(api, expect, 'Market');
    await act(api, expect, 'import', { ids: [market], check: 'move' });
    const again = await api.post('/api/transfer-reviews/checked-period/import', {
      ids: [market],
      check: 'move',
    });
    expect(again.status).toBe(404);
    expect(await descriptions(api, expect)).toEqual(['Cafe', 'Market']);
    expect((await anchorsOf(api, expect, id))[0]).toMatchObject({ balance: 989.75 });
    expectMoney(expect, await balanceOf(api, expect, id), 985, 'balance');
  }),

  scenario('move: a dry run says what would move, and writes nothing', async (api, expect) => {
    const { id, checkId } = await everydayChecked(api, expect);
    await run(api, expect, FILE, { importId: 'dry-move' });
    const preview = await act(api, expect, 'import', {
      account_id: id,
      check: 'move',
      dryRun: true,
    });
    expect(preview).toMatchObject({
      dry_run: true,
      imported: 2,
      check_moves: [{ anchor_id: checkId, from: 1000, to: 987.25, change: -12.75, rows: 2 }],
      balances: [{ account_id: id, balance: 995.25 }],
    });
    expect((await waiting(api, expect)).total).toBe(2);
    expect((await anchorsOf(api, expect, id))[0]).toMatchObject({ balance: 1000 });
    expectMoney(expect, await balanceOf(api, expect, id), 995.25, 'balance');
  }),

  scenario(
    "a row with the bank's own id comes in, and a later import knows it",
    async (api, expect) => {
      const { id } = await everydayChecked(api, expect);
      const file = [['2026-11-10', 'Market', '-10.25', 'Food', 'Everyday', 'expense', 'bank-7001']];
      const fields = { mapping: { ...MAPPING, external_id: 6 } };
      await run(api, expect, file, { ...fields, importId: 'bank-id-1' });

      const done = await act(api, expect, 'import', { account_id: id, check: 'move' });
      expect(done).toMatchObject({ imported: 1, refused: [] });
      expect((await waiting(api, expect)).total).toBe(0);
      expect(await run(api, expect, file, { ...fields, importId: 'bank-id-2' })).toMatchObject({
        imported: 0,
        duplicates: 1,
      });
    }
  ),

  scenario(
    'a dozen rows link at once with the other records of their transfers',
    async (api, expect) => {
      const checking = await account(api, expect, 'Checking', 1000);
      await account(api, expect, 'Jar', 0);
      const moves = Array.from({ length: 12 }, (_, i) => {
        const day = `2026-11-${String(i + 3).padStart(2, '0')}`;
        return { day, amount: (20 + i * 1.5).toFixed(2) };
      });
      const total = moves.reduce((sum, m) => sum + Number(m.amount), 0);
      // The Checking statement's rows first, then a check they match.
      await run(
        api,
        expect,
        moves.map((m) => [m.day, `To the jar ${m.amount}`, m.amount, 'Jar', 'Checking', 'transfer'])
      );
      await check(api, expect, checking, '2026-11-30', 1000 - total);
      // The Jar statement's records of the same moves: inside the check, so they wait.
      const later = await run(
        api,
        expect,
        moves.map((m) => [
          m.day,
          `From checking ${m.amount}`,
          m.amount,
          'Jar',
          'Checking',
          'transfer',
        ])
      );
      expect(later.waiting_at_checks.total).toBe(12);

      const done = await act(api, expect, 'import', { account_id: checking, check: 'move' });
      expect(done).toMatchObject({ imported: 0, linked: 12, refused: [], check_moves: [] });
      expect((await waiting(api, expect)).total).toBe(0);
      expect(await descriptions(api, expect)).toHaveLength(12);
      expectMoney(expect, await balanceOf(api, expect, checking), 1000 - total, 'Checking');
    }
  ),

  scenario('rows of two imports are one question, one change and one move', async (api, expect) => {
    const { id, checkId } = await everydayChecked(api, expect);
    await run(api, expect, FILE, { importId: 'two-1' });
    await run(
      api,
      expect,
      [
        ['2026-11-15', 'Pharmacy', '-6.50', 'Food', 'Everyday', 'expense'],
        ['2026-11-25', 'Refund', '4.00', 'Gifts', 'Everyday', 'income'],
      ],
      { importId: 'two-2' }
    );
    // 10.25 and 2.50 from the first, 6.50 less 4.00 from the second.
    const asked = await api.post('/api/transfer-reviews/checked-period/import', { account_id: id });
    expect(asked.status).toBe(409);
    expect(asked.body.error).toBe(
      'This changes your 30 Nov 2026 check by 15.25. Change it anyway?'
    );
    expect(asked.body.changes).toHaveLength(1);
    expect(asked.body.changes[0]).toMatchObject({ anchor_id: checkId, change: 15.25 });

    const moved = { anchor_id: checkId, from: 1000, to: 984.75, change: -15.25, rows: 4 };
    const move = { account_id: id, check: 'move' };
    const preview = await act(api, expect, 'import', { ...move, dryRun: true });
    expect(preview.check_moves).toHaveLength(1);
    expect(preview.check_moves[0]).toMatchObject(moved);
    const done = await act(api, expect, 'import', move);
    expect(done).toMatchObject({ imported: 4, refused: [] });
    expect(done.check_moves).toHaveLength(1);
    expect(done.check_moves[0]).toMatchObject(moved);
    expect((await anchorsOf(api, expect, id))[0]).toMatchObject({ balance: 984.75, drift: 0 });
  }),

  scenario('rows of two imports that cancel out ask nothing', async (api, expect) => {
    const { id } = await everydayChecked(api, expect);
    const [paid, back] = [
      ['2026-11-15', 'Pharmacy', '-6.50', 'Food', 'Everyday', 'expense'],
      ['2026-11-25', 'Refund', '6.50', 'Gifts', 'Everyday', 'income'],
    ];
    await run(api, expect, [paid!], { importId: 'even-1' });
    await run(api, expect, [back!], { importId: 'even-2' });
    const done = await act(api, expect, 'import', { account_id: id });
    expect(done).toMatchObject({ imported: 2, refused: [] });
    expect((await anchorsOf(api, expect, id))[0]).toMatchObject({ balance: 1000, drift: 0 });
  }),

  scenario('two rows that read the same come in one after the other', async (api, expect) => {
    const { id } = await everydayChecked(api, expect);
    const tram = ['2026-11-10', 'Tram ticket', '-1.90', 'Food', 'Everyday', 'expense'];
    await run(api, expect, [tram, tram], { importId: 'same-1' });
    const items = (await waiting(api, expect)).items as Json[];
    expect(items.map((item) => item.twin)).toEqual([null, null]);
    for (const item of items) {
      const done = await act(api, expect, 'import', { ids: [item.id], check: 'move' });
      expect(done).toMatchObject({ imported: 1, refused: [] });
    }
    expect(await descriptions(api, expect)).toEqual(['Tram ticket', 'Tram ticket']);
    expect((await anchorsOf(api, expect, id))[0]).toMatchObject({ balance: 996.2, drift: 0 });
    // The next import knows both.
    expect(await run(api, expect, [tram, tram], { importId: 'same-2' })).toMatchObject({
      imported: 0,
      duplicates: 2,
    });
  }),

  scenario(
    'nothing is asked, and nothing moves, past an opening between the checks',
    async (api, expect) => {
      const id = await account(api, expect, 'Everyday');
      await check(api, expect, id, '2026-11-30');
      // Checks for days before the opening of 1 Oct: the second counts, as no row lies between.
      await check(api, expect, id, '2026-09-10', 700);
      await check(api, expect, id, '2026-09-20', 700);
      await run(api, expect, [['2026-09-15', 'Market', '-10.25', 'Food', 'Everyday', 'expense']]);
      const list = await waiting(api, expect);
      expect(list.total).toBe(1);
      expect(list.accounts[0]).toMatchObject({ balance: 1000, asks: false });

      const refused = await api.post('/api/transfer-reviews/checked-period/import', {
        account_id: id,
        check: 'move',
      });
      expect(refused.status).toBe(409);
      expect(refused.body).toMatchObject({
        code: 'check_not_yours',
        error:
          "This account's count starts again at its opening balance on 1 Oct 2026, so its checks can't move with rows from before. Import them with the checks kept as they are.",
      });
      const kept = await act(api, expect, 'import', { account_id: id, confirmCheckChange: true });
      expect(kept).toMatchObject({ imported: 1 });
      expectMoney(expect, await balanceOf(api, expect, id), 1000, 'balance');
    }
  ),

  scenario(
    'the twin: a row typed by hand, gone from the list once that row changes',
    async (api, expect) => {
      const id = await account(api, expect, 'Everyday');
      const typed = await addTransaction(api, expect, {
        description: 'Market',
        amount: 10.25,
        date: '2026-11-09',
        account_id: id,
      });
      await check(api, expect, id, '2026-11-30', 989.75);
      await run(api, expect, FILE, { importId: 'twin-1' });
      const items = (await waiting(api, expect)).items as Json[];
      expect(items.map((item) => [item.description, item.twin])).toEqual([
        ['Market', { transaction_id: typed, date: '2026-11-09', description: 'Market' }],
        ['Bakery', null],
      ]);

      const changed = await api.put(
        `/api/transactions/${typed}`,
        transactionForm({
          description: 'Market',
          amount: 11,
          date: '2026-11-09',
          account_id: id,
          confirmCheckChange: true,
        })
      );
      expectOk(expect, changed, `PUT /api/transactions/${typed}`);
      const after = (await waiting(api, expect)).items as Json[];
      expect(after.map((item) => item.twin)).toEqual([null, null]);
    }
  ),

  scenario(
    'the twin: a line the sheet no longer has, never a second coffee it still lists',
    async (api, expect) => {
      const id = await account(api, expect, 'Everyday');
      await run(
        api,
        expect,
        [
          ['2026-11-10', 'Example Coffee', '-3.20', 'Food', 'Everyday', 'expense'],
          ['2026-11-14', 'Example Bakery', '-4.10', 'Food', 'Everyday', 'expense'],
        ],
        { ...SHEET, importId: 'sheet-1' }
      );
      await check(api, expect, id, '2026-11-30', 992.7);
      const coffee = (await descriptions(api, expect)).indexOf('Example Coffee');
      expect(coffee).toBeGreaterThanOrEqual(0);

      // The sheet now lists the coffee twice, and the bakery in other words on another day.
      await run(
        api,
        expect,
        [
          ['2026-11-10', 'Example Coffee', '-3.20', 'Food', 'Everyday', 'expense'],
          ['2026-11-11', 'Example Coffee', '-3.20', 'Food', 'Everyday', 'expense'],
          ['2026-11-16', 'Bakery, Example', '-4.10', 'Food', 'Everyday', 'expense'],
        ],
        { ...SHEET, importId: 'sheet-2' }
      );
      const items = (await waiting(api, expect)).items as Json[];
      expect(items.map((item) => item.description)).toEqual(['Example Coffee', 'Bakery, Example']);
      expect(items[0]!.twin, 'the first coffee is still in the sheet').toBeNull();
      expect(items[1]!.twin).toMatchObject({ date: '2026-11-14', description: 'Example Bakery' });
    }
  ),
];
