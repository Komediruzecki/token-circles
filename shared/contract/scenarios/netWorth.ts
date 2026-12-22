import { addTransaction, dayOf, monthStart } from '../helpers';
import { added, expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';
import { accountBody } from './accounts';

/**
 * Net worth with loans and property (migration 0075, shared/netWorth.ts): money accounts +
 * property - what each counted loan owes. Every loan here was paid out long ago and has its first
 * payment far ahead, so on any day the scenarios run it owes its whole principal. Names and
 * amounts are invented.
 */

/** A loan paid out in 2020 whose first payment is due in 2090: it owes `principal` today. */
function owingLoan(name: string, principal: number, fields: Record<string, unknown> = {}) {
  return {
    name,
    principal,
    interest_rate: 0,
    term_months: 12,
    start_date: '2090-01-01',
    payout_date: '2020-01-01',
    rate_periods: [],
    ...fields,
  };
}

async function read(api: ContractApi, expect: Expect, path: string): Promise<Json> {
  const reply = await api.get(path);
  expectOk(expect, reply, `GET ${path}`);
  return reply.body;
}

async function put(api: ContractApi, expect: Expect, path: string, body: unknown): Promise<void> {
  expectOk(expect, await api.put(path, body), `PUT ${path}`);
}

export const netWorth = [
  scenario(
    'net worth subtracts what the counted loans owe, and adds what the property is worth',
    async (api, expect) => {
      await added(api, expect, '/api/accounts', accountBody('Example current', 45756.4));
      const car = await added(api, expect, '/api/loans', owingLoan('Example car loan', 2333.73));

      // A new loan counts. Taken back to "not answered", as every loan before 0075 is, it does not,
      // and the Dashboard names it with what it owes.
      expect((await read(api, expect, `/api/loans/${car}`)).in_net_worth).toBe(1);
      await put(api, expect, `/api/loans/${car}`, { in_net_worth: null });
      let dash = await read(api, expect, '/api/dashboard');
      expect(dash.balance).toBe(45756.4);
      expect(dash.netWorth).toEqual({
        money: 45756.4,
        property: 0,
        loans: 0,
        leftOut: 2333.73,
        unanswered: [{ id: car, name: 'Example car loan', owed: 2333.73, profile_id: api.profile }],
      });

      // Answered yes: 45,756.40 less 2,333.73.
      await put(api, expect, `/api/loans/${car}`, { in_net_worth: 1 });
      dash = await read(api, expect, '/api/dashboard');
      expect(dash.balance).toBe(43422.67);
      expect(dash.netWorth).toMatchObject({ money: 45756.4, loans: 2333.73, leftOut: 0 });
      expect(dash.netWorth.unanswered).toEqual([]);

      // A loan before its payout and one past its end owe nothing, counted or not.
      await added(
        api,
        expect,
        '/api/loans',
        owingLoan('Example later loan', 9000, { start_date: '2099-01-01', payout_date: null })
      );
      await added(
        api,
        expect,
        '/api/loans',
        owingLoan('Example old loan', 1000, { start_date: '2000-01-01', payout_date: null })
      );
      expect((await read(api, expect, '/api/dashboard')).balance).toBe(43422.67);

      // The owner's example: 150,000 still owed on a home worth 200,000.
      const home = await added(api, expect, '/api/accounts', {
        name: 'Example flat',
        type: 'property',
        balance: 200000,
        starting_date: '2020-01-01',
      });
      const mortgage = await added(
        api,
        expect,
        '/api/loans',
        owingLoan('Example home loan', 150000, { property_account_id: home })
      );
      let worth = await read(api, expect, '/api/dashboard/net-worth');
      expect(worth).toMatchObject({
        totalNetWorth: 93422.67,
        money: 45756.4,
        property: 200000,
        loans: 152333.73,
        leftOut: 0,
        asksForHome: false,
      });
      expect(worth.propertyLines).toEqual([
        { id: home, name: 'Example flat', value: 200000, counts: true, owed: 150000, yours: 50000 },
      ]);
      expect((worth.loanLines as Json[]).find((line) => line.id === mortgage)).toEqual({
        id: mortgage,
        name: 'Example home loan',
        owed: 150000,
        status: 'counted',
        property_account_id: home,
        answer: 1,
        profile_id: api.profile,
      });
      expect((await read(api, expect, '/api/dashboard')).balance).toBe(93422.67);

      // The home's switch off takes its loan out with it, and back in.
      await put(api, expect, `/api/accounts/${home}`, { in_net_worth: 0 });
      worth = await read(api, expect, '/api/dashboard/net-worth');
      expect(worth).toMatchObject({ totalNetWorth: 43422.67, property: 0, leftOut: 150000 });
      await put(api, expect, `/api/accounts/${home}`, { in_net_worth: 1 });
      expect((await read(api, expect, '/api/dashboard/net-worth')).totalNetWorth).toBe(93422.67);

      // Out by the home's own switch, the loan still holds 1. Its form sends 1 again: the answer
      // in the body is followed although the loan already holds it, and both count.
      await put(api, expect, `/api/accounts/${home}`, { in_net_worth: 0 });
      worth = await read(api, expect, '/api/dashboard/net-worth');
      expect((worth.loanLines as Json[]).find((line) => line.id === mortgage)).toMatchObject({
        status: 'left_out',
        answer: 1,
      });
      await put(api, expect, `/api/loans/${mortgage}`, { in_net_worth: 1 });
      expect((await read(api, expect, '/api/dashboard/net-worth')).totalNetWorth).toBe(93422.67);

      // The loan's switch asks nothing twice: off, its home goes out with it; on, both are back.
      await put(api, expect, `/api/loans/${mortgage}`, { in_net_worth: 0 });
      const accounts = (await read(api, expect, '/api/accounts')) as Json[];
      expect(accounts.find((a) => a.id === home).in_net_worth).toBe(0);
      expect((await read(api, expect, '/api/dashboard/net-worth')).totalNetWorth).toBe(43422.67);
      await put(api, expect, `/api/loans/${mortgage}`, { in_net_worth: 1 });
      expect((await read(api, expect, '/api/dashboard/net-worth')).totalNetWorth).toBe(93422.67);

      // A loan names one of the profile's property accounts, or none.
      const giro = (accounts.find((a) => a.type === 'giro') as Json).id;
      const refused = await api.put(`/api/loans/${car}`, { property_account_id: giro });
      expect(refused.status).toBe(400);
      expect(refused.body.fields).toEqual({
        property_account_id: 'Choose one of your property accounts, or none.',
      });

      // Retirement starts from savings and investments: the home is not in it.
      const retirement = await read(api, expect, '/api/retirement/settings');
      expect(retirement.facts.netWorth).toBe(45756.4);

      // Sold in the middle of last month: worth 0 from that day. The loan still counts.
      expectOk(
        expect,
        await api.post(`/api/accounts/${home}/anchors`, { as_of_date: dayOf(-1, 15), balance: 0 }),
        'POST the sale'
      );
      worth = await read(api, expect, '/api/dashboard/net-worth');
      expect(worth).toMatchObject({ totalNetWorth: -106577.33, property: 0 });

      // The account gone, the loan names no property.
      expectOk(expect, await api.delete(`/api/accounts/${home}`), 'DELETE the home');
      expect((await read(api, expect, `/api/loans/${mortgage}`)).property_account_id).toBeNull();
    }
  ),

  scenario(
    'the change this month moves by what money did, the loans owing the same on both ends',
    async (api, expect) => {
      const current = await added(
        api,
        expect,
        '/api/accounts',
        accountBody('Example current', 1000)
      );
      await added(api, expect, '/api/loans', owingLoan('Example loan', 400));
      const home = await added(api, expect, '/api/accounts', {
        name: 'Example cottage',
        type: 'property',
        balance: 5000,
        starting_date: '2020-01-01',
      });
      await addTransaction(api, expect, {
        description: 'Example groceries',
        amount: 50,
        date: monthStart(0),
        account_id: current,
      });
      const dash = await read(api, expect, '/api/dashboard');
      expect(dash.balance).toBe(5550);
      expect(dash.momBalanceDelta).toBe(-50);
      // Each month's point: money walked back, property and loans at their own value.
      const worth = await read(api, expect, '/api/dashboard/net-worth');
      expect(worth.timeline).toEqual([
        { month: monthStart(0).slice(0, 7), balance: 5550, netChange: -50 },
      ]);
      expect(worth.accounts.map((a: Json) => a.id)).toEqual(
        expect.arrayContaining([current, home])
      );
      // The parts alone (parts=1) give every figure and row the full answer gives, no timeline.
      const parts = await read(api, expect, '/api/dashboard/net-worth?parts=1');
      expect(parts).toEqual({ ...worth, timeline: [], peopleLoans: undefined });
    }
  ),

  scenario("a home's new value is never a check that is off", async (api, expect) => {
    // Its type decides, whatever drift_check an import or an API client gave it.
    const flat = await added(api, expect, '/api/accounts', {
      name: 'Example flat',
      type: 'property',
      balance: 230000,
      starting_date: '2025-06-30',
      drift_check: 1,
    });
    for (const [day, worth] of [
      ['2025-09-30', 245000],
      ['2025-12-31', 200000],
    ] as const) {
      expectOk(
        expect,
        await api.post(`/api/accounts/${flat}/anchors`, { as_of_date: day, balance: worth }),
        `POST a value on ${day}`
      );
    }
    const report = await read(api, expect, `/api/accounts/${flat}/anchors`);
    expect(report.drift_check).toBe(0);
    expect((report.anchors as Json[]).filter((anchor) => anchor.flagged)).toEqual([]);
    const checks = await read(api, expect, '/api/balance-checks');
    expect((checks.checks as Json[]).filter((check) => check.account_id === flat)).toEqual([]);
    const row = ((await read(api, expect, '/api/accounts')) as Json[]).find((a) => a.id === flat);
    expect(row.flagged_anchors).toBe(0);
    expect(row.balance).toBe(200000);
  }),

  scenario('both runtimes list the loans in one order: the largest first', async (api, expect) => {
    const small = await added(api, expect, '/api/loans', owingLoan('Example small loan', 500));
    const big = await added(api, expect, '/api/loans', owingLoan('Example big loan', 9000));
    const later = await added(api, expect, '/api/loans', owingLoan('Example mid loan', 3000));
    for (const id of [small, big])
      await put(api, expect, `/api/loans/${id}`, { in_net_worth: null });
    const dash = await read(api, expect, '/api/dashboard');
    expect(dash.netWorth.unanswered.map((loan: Json) => loan.id)).toEqual([big, small]);
    const worth = await read(api, expect, '/api/dashboard/net-worth');
    expect(worth.loanLines.map((line: Json) => line.id)).toEqual([big, later, small]);
  }),

  scenario(
    'with neither loans nor property, every figure is the sum of the balances',
    async (api, expect) => {
      await added(api, expect, '/api/accounts', accountBody('Example current', 1200));
      await added(api, expect, '/api/accounts', accountBody('Example card', -200.5));
      const dash = await read(api, expect, '/api/dashboard');
      expect(dash.balance).toBe(999.5);
      expect(dash.netWorth).toEqual({
        money: 999.5,
        property: 0,
        loans: 0,
        leftOut: 0,
        unanswered: [],
      });
      const worth = await read(api, expect, '/api/dashboard/net-worth');
      expect(worth).toMatchObject({
        totalNetWorth: 999.5,
        money: 999.5,
        property: 0,
        loans: 0,
        propertyLines: [],
        loanLines: [],
        asksForHome: false,
      });
    }
  ),
];
