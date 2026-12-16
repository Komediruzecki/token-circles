import { ANCHOR_MESSAGES } from '../../balanceAnchors';
import { balanceOf, expectMoney, isoDay, transactionForm } from '../helpers';
import { added, expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import { accountBody } from './accounts';

// Balance anchors (L3, shared/balanceAnchors.ts): the booked balance at the end of a day, the
// drift since the anchor before it, Balance checks and accepting. Invented accounts, dates and
// amounts only.

async function account(
  api: ContractApi,
  expect: Expect,
  name: string,
  balance: number,
  fields: Record<string, unknown> = {}
): Promise<number> {
  return added(api, expect, '/api/accounts', { ...accountBody(name, balance), ...fields });
}

async function row(
  api: ContractApi,
  expect: Expect,
  accountId: number,
  amount: number,
  date: string,
  type: 'expense' | 'income' = 'expense'
): Promise<number> {
  return added(
    api,
    expect,
    '/api/transactions',
    transactionForm({ amount, date, type, account_id: accountId, description: 'Example row' })
  );
}

async function saveCheck(
  api: ContractApi,
  expect: Expect,
  accountId: number,
  body: Record<string, unknown>
): Promise<Json> {
  const reply = await api.post(`/api/accounts/${accountId}/anchors`, body);
  expectOk(expect, reply, `POST /api/accounts/${accountId}/anchors`);
  return reply.body;
}

async function anchorsOf(api: ContractApi, expect: Expect, accountId: number): Promise<Json> {
  const reply = await api.get(`/api/accounts/${accountId}/anchors`);
  expectOk(expect, reply, `GET /api/accounts/${accountId}/anchors`);
  return reply.body;
}

async function checksWaiting(api: ContractApi, expect: Expect): Promise<Json[]> {
  const reply = await api.get('/api/balance-checks');
  expectOk(expect, reply, 'GET /api/balance-checks');
  return reply.body.checks as Json[];
}

/** Rows imported as the Import page sends a file: date, text, amount, category, account, type. */
async function importRows(
  api: ContractApi,
  expect: Expect,
  rows: string[][],
  extra: Record<string, unknown> = {}
): Promise<Json> {
  const reply = await api.post('/api/import/execute', {
    rows,
    mapping: { date: 0, description: 1, amount: 2, category: 3, means_of_payment: 4, type: 5 },
    categoryTypes: { Food: 'expense' },
    defaultCurrency: 'EUR',
    ...extra,
  });
  expectOk(expect, reply, 'POST /api/import/execute');
  return reply.body;
}

/**
 * What an import answered about rows dated inside a checked period: none imported, `rows` waiting
 * at the check of `asOfDate` (L4a, shared/checkedPeriod.ts), or, without a day, none waiting.
 */
function expectWaiting(expect: Expect, imported: Json, asOfDate?: string, rows = 1): void {
  if (asOfDate === undefined) {
    expect(imported.imported, 'imported').toBe(1);
    expect(imported.waiting_at_checks.total, 'waiting').toBe(0);
    return;
  }
  expect(imported.imported, 'imported').toBe(0);
  expect(imported.waiting_at_checks.checks).toHaveLength(1);
  expect(imported.waiting_at_checks.checks[0]).toMatchObject({ as_of_date: asOfDate, rows });
}

/** Whether an edit of row `id` to `amount` asks first: 409 with the soft lock's code. */
async function editAsks(
  api: ContractApi,
  expect: Expect,
  id: number,
  amount: number
): Promise<boolean> {
  const reply = await api.put(`/api/transactions/${id}`, { amount });
  if (reply.status === 409) {
    expect(reply.body.code).toBe('anchor_check_changes');
    return true;
  }
  expectOk(expect, reply, `PUT /api/transactions/${id}`);
  return false;
}

export const anchors = [
  scenario(
    'a balance check is saved with its drift, waits in Balance checks, and is accepted',
    async (api, expect) => {
      // Started 1,000.00 on 1 Oct; -25.00 on 20 Oct and +300.00 on 5 Nov make 1,275.00.
      const id = await account(api, expect, 'Everyday', 1000, { starting_date: '2026-10-01' });
      await row(api, expect, id, 25, '2026-10-20');
      await row(api, expect, id, 300, '2026-11-05', 'income');

      // A dry run says what saving does, and saves nothing.
      const preview = await saveCheck(api, expect, id, {
        as_of_date: '2026-11-30',
        balance: 1262.6,
        dryRun: true,
      });
      expect(preview.dry_run).toBe(true);
      expectMoney(expect, preview.anchors[0].drift, -12.4, 'previewed drift');
      expect((await anchorsOf(api, expect, id)).anchors).toEqual([]);

      const saved = await saveCheck(api, expect, id, { as_of_date: '2026-11-30', balance: 1262.6 });
      // The account had no anchor: its opening comes first, on its starting date, so the check
      // has a period and a drift.
      expect(saved.opening).toMatchObject({ as_of_date: '2026-10-01', source: 'migrated' });
      expectMoney(expect, saved.opening.balance, 1000, 'opening');
      const check = saved.anchors[0];
      expect(check).toMatchObject({
        as_of_date: '2026-11-30',
        source: 'you',
        accepted: false,
        flagged: true,
        period: { from: '2026-10-01', to: '2026-11-30', rows: 2 },
      });
      expectMoney(expect, check.computed, 1275, 'computed');
      expectMoney(expect, check.drift, -12.4, 'drift');
      expectMoney(expect, check.drift_at_save, -12.4, 'drift at save');
      // The balance is the latest anchor plus the rows after it.
      expectMoney(expect, await balanceOf(api, expect, id), 1262.6, 'balance');

      const waiting = await checksWaiting(api, expect);
      expect(waiting).toHaveLength(1);
      expect(waiting[0]).toMatchObject({ id: check.id, account_id: id, account_name: 'Everyday' });

      const accepted = await api.post(`/api/accounts/${id}/anchors/${check.id}/accept`, {});
      expectOk(expect, accepted, 'accept');
      expect(accepted.body).toMatchObject({ id: check.id, accepted: true, flagged: false });
      expect(await checksWaiting(api, expect)).toEqual([]);
      // No transaction is written for the drift.
      const report = await anchorsOf(api, expect, id);
      expect(report.anchors.map((a: Json) => a.source)).toEqual(['migrated', 'you']);
      expectMoney(expect, report.balance, 1262.6, 'reported balance');

      // The opening cannot be accepted.
      const opening = report.anchors[0];
      const refused = await api.post(`/api/accounts/${id}/anchors/${opening.id}/accept`, {});
      expect(refused.status).toBe(400);
      expect(refused.body.fields).toEqual({ anchor: ANCHOR_MESSAGES.migrated });
    }
  ),

  scenario(
    'the tolerance decides the flag, and a brokerage account with the check off is never flagged',
    async (api, expect) => {
      // Cash with a tolerance of 20: a drift of 12.40 is fine.
      const cash = await account(api, expect, 'Wallet', 100, {
        type: 'cash',
        starting_date: '2026-10-01',
        drift_tolerance: 20,
      });
      await row(api, expect, cash, 50, '2026-10-10');
      const tolerated = await saveCheck(api, expect, cash, {
        as_of_date: '2026-10-31',
        balance: 37.6,
      });
      expectMoney(expect, tolerated.anchors[0].drift, -12.4, 'cash drift');
      expect(tolerated.anchors[0].flagged).toBe(false);

      // Back to the default tolerance (0.01): the same drift is flagged.
      expectOk(
        expect,
        await api.put(`/api/accounts/${cash}`, { drift_tolerance: null }),
        'clear the tolerance'
      );
      const strict = await anchorsOf(api, expect, cash);
      expectMoney(expect, strict.drift_tolerance, 0.01, 'default tolerance');
      expect(strict.anchors[1].flagged).toBe(true);

      // A brokerage account starts with the drift check off.
      const broker = await account(api, expect, 'Broker', 2000, {
        type: 'ib',
        starting_date: '2026-10-01',
      });
      const stored = await api.get(`/api/accounts/${broker}`);
      expect(Number(stored.body.drift_check)).toBe(0);
      const unchecked = await saveCheck(api, expect, broker, {
        as_of_date: '2026-10-31',
        balance: 2150,
      });
      expectMoney(expect, unchecked.anchors[0].drift, 150, 'brokerage drift');
      expect(unchecked.anchors[0].flagged).toBe(false);
      const waiting = await checksWaiting(api, expect);
      expect(waiting.map((c) => c.account_id)).toEqual([cash]);
    }
  ),

  scenario('holds show beside the balance as available, and are not drift', async (api, expect) => {
    const id = await account(api, expect, 'Everyday', 500, { starting_date: '2026-10-01' });
    const saved = await saveCheck(api, expect, id, {
      as_of_date: '2026-10-14',
      balance: 500,
      holds: 25,
    });
    const check = saved.anchors[0];
    expectMoney(expect, check.holds, 25, 'holds');
    expectMoney(expect, check.available, 475, 'available');
    expectMoney(expect, check.drift, 0, 'drift');
    expect(check.flagged).toBe(false);
    expectMoney(expect, await balanceOf(api, expect, id), 500, 'booked balance');
  }),

  scenario(
    'a row before the first anchor changes nothing after it; one inside a period moves its drift',
    async (api, expect) => {
      // No starting date and no row: the first check is the first anchor, with no opening.
      const id = await account(api, expect, 'Savings', 0);
      const first = await saveCheck(api, expect, id, { as_of_date: '2026-10-14', balance: 1250 });
      expect(first.opening).toBe(null);
      expect(first.anchors[0].drift).toBe(null);
      expectMoney(expect, await balanceOf(api, expect, id), 1250, 'balance');

      // An old row added later lands in history, not in today's figure.
      await row(api, expect, id, 40, '2026-10-01');
      expectMoney(expect, await balanceOf(api, expect, id), 1250, 'after an older row');

      // A second check, then a row inside its period: the drift moves, the balance does not.
      await saveCheck(api, expect, id, { as_of_date: '2026-11-30', balance: 1250 });
      await row(api, expect, id, 12.4, '2026-11-15');
      expectMoney(expect, await balanceOf(api, expect, id), 1250, 'after a row inside');
      const report = await anchorsOf(api, expect, id);
      expectMoney(expect, report.anchors[1].drift, 12.4, 'drift after a row inside');

      // A row after the latest anchor moves the balance as today.
      await row(api, expect, id, 50, '2026-12-01');
      expectMoney(expect, await balanceOf(api, expect, id), 1200, 'after a later row');
    }
  ),

  scenario(
    'a second balance for a day replaces the first, and an anchor is edited and deleted',
    async (api, expect) => {
      const id = await account(api, expect, 'Everyday', 300, { starting_date: '2026-10-01' });
      const first = await saveCheck(api, expect, id, { as_of_date: '2026-10-14', balance: 310 });
      const again = await saveCheck(api, expect, id, { as_of_date: '2026-10-14', balance: 305 });
      expect(again.anchors[0].id).toBe(first.anchors[0].id);
      expectMoney(expect, again.anchors[0].balance, 305, 'replaced balance');
      expect((await anchorsOf(api, expect, id)).anchors).toHaveLength(2);

      const anchorId = again.anchors[0].id;
      expectOk(
        expect,
        await api.post(`/api/accounts/${id}/anchors/${anchorId}/accept`, {}),
        'accept'
      );
      const edited = await api.put(`/api/accounts/${id}/anchors/${anchorId}`, {
        balance: 300,
        note: 'Statement',
      });
      expectOk(expect, edited, 'PUT the anchor');
      // A new balance is a new check: it starts unaccepted, with its drift worked out again.
      expect(edited.body).toMatchObject({ balance: 300, note: 'Statement', accepted: false });
      expectMoney(expect, edited.body.drift_at_save, 0, 'drift at save');
      expectMoney(expect, await balanceOf(api, expect, id), 300, 'balance');

      // Another person's account and anchors are out of reach.
      expect((await api.other.get(`/api/accounts/${id}/anchors`)).status).toBe(404);
      expect((await api.other.delete(`/api/accounts/${id}/anchors/${anchorId}`)).status).toBe(404);

      expectOk(
        expect,
        await api.delete(`/api/accounts/${id}/anchors/${anchorId}`),
        'DELETE the anchor'
      );
      expect((await anchorsOf(api, expect, id)).anchors.map((a: Json) => a.source)).toEqual([
        'migrated',
      ]);
      expectMoney(expect, await balanceOf(api, expect, id), 300, 'balance after');
    }
  ),

  scenario(
    "recording today's balance saves an anchor, and the timeline reads it",
    async (api, expect) => {
      const id = await account(api, expect, 'Everyday', 100);
      const recorded = await api.post(`/api/accounts/${id}/history`, { balance: 321.45 });
      expectOk(expect, recorded, 'POST the history');
      expect(recorded.body.anchor_id).toEqual(expect.any(Number));
      const report = await anchorsOf(api, expect, id);
      expect(report.anchors).toHaveLength(1);
      expect(report.anchors[0]).toMatchObject({
        id: recorded.body.anchor_id,
        as_of_date: isoDay(new Date()),
        source: 'you',
      });
      expectMoney(expect, await balanceOf(api, expect, id), 321.45, 'balance');
      const timeline = await api.get('/api/accounts/history/timeline');
      expectOk(expect, timeline, 'GET the timeline');
      expect(timeline.body.at(-1).date).toBe(isoDay(new Date()));
      expectMoney(expect, timeline.body.at(-1).net_worth, 321.45, 'net worth');
      const listed = await api.get('/api/accounts');
      expectOk(expect, listed, 'GET the accounts');
      const mine = (listed.body as Json[]).find((a) => a.id === id);
      expect(mine).toMatchObject({ anchor_id: recorded.body.anchor_id, flagged_anchors: 0 });
      expectMoney(expect, mine!.current_balance, 321.45, 'current balance');
    }
  ),

  scenario(
    'an account edit moves the opening, and a balance typed after a check is refused',
    async (api, expect) => {
      const id = await account(api, expect, 'Everyday', 500);
      await row(api, expect, id, 20, '2026-10-10');
      expectMoney(expect, await balanceOf(api, expect, id), 480, 'balance');

      // A balance alone moves the opening with it, so the history still adds up.
      expectOk(expect, await api.put(`/api/accounts/${id}`, { balance: 530 }), 'type a balance');
      const moved = await api.get(`/api/accounts/${id}`);
      expectMoney(expect, moved.body.balance, 530, 'balance');
      expectMoney(expect, moved.body.starting_balance, 550, 'starting balance');

      // After a check, the balance follows the check: typing one is refused.
      await saveCheck(api, expect, id, { as_of_date: '2026-10-20', balance: 530 });
      const refused = await api.put(`/api/accounts/${id}`, { balance: 600 });
      expect(refused.status).toBe(400);
      expect(refused.body.fields).toEqual({ balance: ANCHOR_MESSAGES.followsCheck });
      expectMoney(expect, await balanceOf(api, expect, id), 530, 'balance after the refusal');

      // A new starting balance moves the opening, and so the check's drift, not the balance.
      expectOk(
        expect,
        await api.put(`/api/accounts/${id}`, { starting_balance: 560 }),
        'move the start'
      );
      expectMoney(expect, await balanceOf(api, expect, id), 530, 'balance after the start');
      const report = await anchorsOf(api, expect, id);
      expectMoney(expect, report.anchors[0].balance, 560, 'opening');
      expectMoney(expect, report.anchors[1].drift, -10, 'drift');
    }
  ),

  scenario(
    'the soft lock asks before a change to a checked period, then goes through with the confirmation',
    async (api, expect) => {
      const id = await account(api, expect, 'Everyday', 1000, { starting_date: '2026-10-01' });
      const groceries = await row(api, expect, id, 25, '2026-10-20');
      const saved = await saveCheck(api, expect, id, { as_of_date: '2026-11-30', balance: 975 });
      const checkId = saved.anchors[0].id;
      expectOk(
        expect,
        await api.post(`/api/accounts/${id}/anchors/${checkId}/accept`, {}),
        'accept the check'
      );

      // An edit inside the checked period answers 409 with the change per anchor.
      const asked = await api.put(`/api/transactions/${groceries}`, { amount: 37.4 });
      expect(asked.status).toBe(409);
      expect(asked.body).toMatchObject({
        code: 'anchor_check_changes',
        error: 'This changes your 30 Nov 2026 check by 12.40. Change it anyway?',
      });
      expect(asked.body.changes).toHaveLength(1);
      expect(asked.body.changes[0]).toMatchObject({
        anchor_id: checkId,
        account_id: id,
        as_of_date: '2026-11-30',
        accepted: true,
      });
      expectMoney(expect, asked.body.changes[0].change, 12.4, 'change');
      const unchanged = await api.get(`/api/transactions/${groceries}`);
      expectMoney(expect, unchanged.body.amount, 25, 'amount after the refusal');

      // With the confirmation it goes through: the check's drift moves, the balance does not.
      expectOk(
        expect,
        await api.put(`/api/transactions/${groceries}`, { amount: 37.4, confirmCheckChange: true }),
        'confirmed edit'
      );
      expectMoney(expect, await balanceOf(api, expect, id), 975, 'balance');
      const report = await anchorsOf(api, expect, id);
      expectMoney(expect, report.anchors[1].drift, 12.4, 'drift');

      // A description change moves no money, so it does not ask.
      expectOk(
        expect,
        await api.put(`/api/transactions/${groceries}`, { description: 'Market' }),
        'description'
      );

      // A row after the check is not locked.
      const later = await row(api, expect, id, 10, '2026-12-02');
      expectOk(expect, await api.put(`/api/transactions/${later}`, { amount: 11 }), 'later edit');

      // A delete asks too, alone or in a bulk delete, and goes through when confirmed.
      expect((await api.delete(`/api/transactions/${groceries}`)).status).toBe(409);
      const bulk = await api.put('/api/transactions/bulk', {
        ids: [groceries, later],
        action: 'delete',
      });
      expect(bulk.status).toBe(409);
      expect(bulk.body.code).toBe('anchor_check_changes');
      expectOk(
        expect,
        await api.delete(`/api/transactions/${groceries}?confirmCheckChange=true`),
        'confirmed delete'
      );
      expectMoney(expect, await balanceOf(api, expect, id), 964, 'balance after the delete');
    }
  ),

  scenario(
    'a check that matched the count locks its period without being accepted',
    async (api, expect) => {
      // Started 1,000.00 on 1 Oct; -25.00 on 20 Oct makes 975.00 on 30 Nov: the check matches.
      const id = await account(api, expect, 'Everyday', 1000, { starting_date: '2026-10-01' });
      const groceries = await row(api, expect, id, 25, '2026-10-20');
      const saved = await saveCheck(api, expect, id, { as_of_date: '2026-11-30', balance: 975 });
      const check = saved.anchors[0];
      expect(check.flagged).toBe(false);
      expect(check.accepted).toBe(false);

      // An edit inside its period asks first, naming the check as a check that is not accepted.
      const asked = await api.put(`/api/transactions/${groceries}`, { amount: 37.5 });
      expect(asked.status).toBe(409);
      expect(asked.body.error).toBe(
        'This changes your 30 Nov 2026 check by 12.50. Change it anyway?'
      );
      expect(asked.body.changes[0]).toMatchObject({
        anchor_id: check.id,
        accepted: false,
        checked: true,
      });

      // An import row dated inside it waits at the check instead of being imported.
      const imported = await importRows(api, expect, [
        ['2026-11-12', 'Bakery', '-2.50', 'Food', 'Everyday', 'expense'],
      ]);
      expectWaiting(expect, imported, '2026-11-30');
    }
  ),

  scenario(
    'a check off by more than its account allows locks nothing until it is accepted',
    async (api, expect) => {
      const id = await account(api, expect, 'Everyday', 1000, { starting_date: '2026-10-01' });
      const groceries = await row(api, expect, id, 25, '2026-10-20');
      // The rows make 975.00; the bank said 928.75, 46.25 less: flagged.
      const saved = await saveCheck(api, expect, id, { as_of_date: '2026-11-30', balance: 928.75 });
      const check = saved.anchors[0];
      expect(check.flagged).toBe(true);

      expect(await editAsks(api, expect, groceries, 30)).toBe(false);
      const before = await importRows(api, expect, [
        ['2026-11-12', 'Bakery', '-2.50', 'Food', 'Everyday', 'expense'],
      ]);
      expectWaiting(expect, before);

      expectOk(
        expect,
        await api.post(`/api/accounts/${id}/anchors/${check.id}/accept`, {}),
        'accept the check'
      );
      expect(await editAsks(api, expect, groceries, 35)).toBe(true);
      const after = await importRows(api, expect, [
        ['2026-11-14', 'Market', '-4.25', 'Food', 'Everyday', 'expense'],
      ]);
      expectWaiting(expect, after, '2026-11-30');
    }
  ),

  scenario('the opening balance never counts as a check', async (api, expect) => {
    const id = await account(api, expect, 'Everyday', 1000, { starting_date: '2026-10-01' });
    await row(api, expect, id, 25, '2026-10-20');
    // A flagged check on 30 Nov gives the account its opening on 1 Oct, its starting date.
    const flagged = await saveCheck(api, expect, id, { as_of_date: '2026-11-30', balance: 928.75 });
    expect(flagged.opening).toMatchObject({ as_of_date: '2026-10-01' });
    // A check for 15 Sep, before the opening: the opening now has a period of its own.
    await saveCheck(api, expect, id, { as_of_date: '2026-09-15', balance: 1100 });
    const report = await anchorsOf(api, expect, id);
    expect(report.anchors.map((a: Json) => a.source)).toEqual(['you', 'migrated', 'you']);

    // A row in the opening's period is no row of a check: it neither asks nor waits.
    const early = await row(api, expect, id, 10, '2026-09-20');
    expect(await editAsks(api, expect, early, 12)).toBe(false);
    const imported = await importRows(api, expect, [
      ['2026-09-25', 'Bakery', '-2.50', 'Food', 'Everyday', 'expense'],
    ]);
    expectWaiting(expect, imported);
  }),

  scenario('an account with drift checks off never locks a period', async (api, expect) => {
    const id = await account(api, expect, 'Broker', 1000, {
      starting_date: '2026-10-01',
      drift_check: 0,
    });
    const groceries = await row(api, expect, id, 25, '2026-10-20');
    const saved = await saveCheck(api, expect, id, { as_of_date: '2026-11-30', balance: 975 });
    expectOk(
      expect,
      await api.post(`/api/accounts/${id}/anchors/${saved.anchors[0].id}/accept`, {}),
      'accept the check'
    );

    expect(await editAsks(api, expect, groceries, 30)).toBe(false);
    const imported = await importRows(api, expect, [
      ['2026-11-12', 'Bakery', '-2.50', 'Food', 'Broker', 'expense'],
    ]);
    expectWaiting(expect, imported);
  }),

  scenario(
    'an account with no starting balance or date works back from its first check, and an opening makes it add up',
    async (api, expect) => {
      // A card added with nothing but a check typed on 10 Mar: no rows yet, so no opening.
      const card = await account(api, expect, 'Card', 0);
      const typed = await saveCheck(api, expect, card, { as_of_date: '2026-03-10', balance: 1000 });
      expect(typed.opening).toBeNull();
      // Then its history comes in: 30.00 in January, 100.00 in February, 200.00 and 50.00 in March.
      await row(api, expect, card, 30, '2026-01-20');
      await row(api, expect, card, 100, '2026-02-05');
      await row(api, expect, card, 200, '2026-03-03');
      await row(api, expect, card, 50, '2026-03-15');
      const before = await anchorsOf(api, expect, card);
      expect(before.works_back_from).toBe('2026-03-10');
      // The account list says it too, for the account drawer.
      const listed = (await api.get('/api/accounts')).body as Json[];
      expect(listed.find((a) => a.id === card)).toMatchObject({ works_back_from: '2026-03-10' });
      expectMoney(expect, before.balance, 950, 'balance now');

      const change = async (month: number) => {
        const reply = await api.get(`/api/dashboard?month=${month}&year=2026`);
        expectOk(expect, reply, `GET /api/dashboard?month=${month}&year=2026`);
        return reply.body.momBalanceDelta;
      };
      // Each month counts its own rows: March is 200.00 and 50.00, not only the 50.00 after the
      // check, and the months before the check move too.
      expectMoney(expect, await change(1), -30, 'January');
      expectMoney(expect, await change(2), -100, 'February');
      expectMoney(expect, await change(3), -250, 'March');

      // The opening comes before the first check, with a balance from that day up to the check.
      const refused = async (body: Record<string, unknown>, id = card) => {
        const reply = await api.post(`/api/accounts/${id}/opening`, body);
        expect(reply.status, JSON.stringify(reply.body)).toBe(400);
        return reply.body.fields;
      };
      expect(await refused({ as_of_date: '2026-03-10', balance: 1000 })).toEqual({
        as_of_date: ANCHOR_MESSAGES.openingDay,
      });
      expect(
        await refused({ as_of_date: '2026-02-01', balance: 1000, balance_date: '2026-03-11' })
      ).toEqual({ balance_date: ANCHOR_MESSAGES.openingBalanceDay });
      const unchecked = await account(api, expect, 'Wallet', 0);
      expect(await refused({ as_of_date: '2026-02-01', balance: 20 }, unchecked)).toEqual({
        opening: ANCHOR_MESSAGES.openingNoCheck,
      });

      // Opened on 1 Feb, and the balance it knows is the check's, on 10 Mar.
      const opened = await api.post(`/api/accounts/${card}/opening`, {
        as_of_date: '2026-02-01',
        balance: 1000,
        balance_date: '2026-03-10',
      });
      expectOk(expect, opened, `POST /api/accounts/${card}/opening`);
      expect(opened.status).toBe(201);
      expect(opened.body.works_back_from).toBeNull();
      expect(opened.body.opening).toMatchObject({ as_of_date: '2026-02-01', source: 'migrated' });
      // Worked back: 1,000.00 plus the 100.00 and 200.00 spent between.
      expectMoney(expect, opened.body.opening.balance, 1300, 'opening');
      const check = opened.body.anchors[0];
      expect(check).toMatchObject({
        as_of_date: '2026-03-10',
        flagged: false,
        period: { from: '2026-02-01', to: '2026-03-10', rows: 2 },
      });
      expectMoney(expect, check.drift, 0, 'drift');
      // Saved again against the opening, as saving the check would.
      expect(typeof check.drift_at_save).toBe('number');
      expectMoney(expect, check.drift_at_save, 0, 'drift at save');
      const stored = await api.get(`/api/accounts/${card}`);
      expectOk(expect, stored, `GET /api/accounts/${card}`);
      expectMoney(expect, stored.body.starting_balance, 1300, 'starting balance');
      expect(String(stored.body.starting_date).slice(0, 10)).toBe('2026-02-01');
      expectMoney(expect, await balanceOf(api, expect, card), 950, 'balance after');
      expect((await anchorsOf(api, expect, card)).works_back_from).toBeNull();
      const relisted = (await api.get('/api/accounts')).body as Json[];
      expect(relisted.find((a) => a.id === card)).toMatchObject({ works_back_from: null });

      // From 1 Feb on, the account adds up; the January row is history.
      expectMoney(expect, await change(1), 0, 'January after');
      expectMoney(expect, await change(2), -100, 'February after');
      expectMoney(expect, await change(3), -250, 'March after');

      // The check now has a period: a row an import dates in it waits there. One opening only.
      const imported = await importRows(api, expect, [
        ['2026-02-20', 'Bakery', '-2.50', 'Food', 'Card', 'expense'],
      ]);
      expectWaiting(expect, imported, '2026-03-10');
      expect(await refused({ as_of_date: '2026-01-01', balance: 1330 })).toEqual({
        opening: ANCHOR_MESSAGES.openingTaken,
      });
    }
  ),
];
