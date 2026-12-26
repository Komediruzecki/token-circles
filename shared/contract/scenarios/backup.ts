import {
  addCategory,
  addTransaction,
  balanceOf,
  expectMoney,
  idsOf,
  listTransactions,
} from '../helpers';
import { EXPORT_MESSAGES } from '../../exportColumns';
import { answersRecord } from '../../guidance/answers';
import { added, expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json, Owned } from '../types';
import { account, accountBody } from './accounts';
import { sourceForm } from './importSources';
import { BANK_LOAN } from './loans';
import { fillProfile, NONE, profileList } from './profiles';
import { ANSWERS, answersKeyOf } from './settings';

/** The ids that own rows of their own, as a profile's lists read now. */
async function ownedNow(api: ContractApi, expect: Expect): Promise<Owned> {
  const ids = async (path: string) => {
    const reply = await api.get(path);
    expectOk(expect, reply, `GET ${path}`);
    return idsOf(reply.body as Json[]);
  };
  return {
    loans: await ids('/api/loans'),
    accounts: await ids('/api/accounts'),
    transactions: idsOf(await listTransactions(api, expect)),
  };
}

/** Two sets of ids as one. */
function both(a: Owned, b: Owned): Owned {
  const join = (x: readonly number[] = [], y: readonly number[] = []) => [...new Set([...x, ...y])];
  return {
    loans: join(a.loans, b.loans),
    accounts: join(a.accounts, b.accounts),
    transactions: join(a.transactions, b.transactions),
  };
}

/**
 * Fills this profile and puts an account in the other, takes the whole-account backup as Settings
 * does (no profile header), and restores it. Answers what this profile held, the ids that owned
 * rows of their own in each profile before the restore, and the profiles the restore gave back.
 */
async function backUpAndRestore(api: ContractApi, expect: Expect) {
  const mine = await fillProfile(api, expect);
  const theirs: Owned = { accounts: [await account(api.other, expect, 'Theirs', 5)] };
  const before = await api.stored(api.profile, mine);

  const taken = await api.unscoped.get('/api/export');
  expectOk(expect, taken, 'GET /api/export');
  const file = taken.body;
  expect(file.version).toBe('3.0.0');
  expect(file.profiles.map((p: Json) => p.name)).toEqual(['Me', 'Partner']);
  expect(file.transactions).toHaveLength(1);
  expect(file.accounts.map((a: Json) => a.name).sort()).toEqual(['Everyday', 'Theirs']);
  expect(file.importSources).toEqual([
    expect.objectContaining({ profile_id: api.profile, label: 'Bank ledger' }),
  ]);

  // Restoring replaces every profile with the file's, and says how much it put back.
  const restored = await api.unscoped.post('/api/import', file);
  expectOk(expect, restored, 'POST /api/import');

  const listed = await profileList(api.unscoped, expect);
  expect(listed.map((p) => p.name)).toEqual(['Me', 'Partner']);
  const me = listed.find((p) => p.name === 'Me')!.id as number;
  const partner = listed.find((p) => p.name === 'Partner')!.id as number;
  expect([me, partner]).not.toContain(api.profile);
  expect(restored.body).toEqual({
    profiles_restored: 2,
    rows_restored: expect.any(Number),
    first_profile_id: me,
    profile_ids: [me, partner],
    // Neither profile was shared with a household, so neither came back private.
    profiles_made_private: [],
    // It holds no receipt file that is not a photo or a PDF.
    receipts_without_file: [],
    // Its accounts are in the currency their profile counts in.
    accounts_relabelled: [],
  });
  expect(restored.body.rows_restored).toBeGreaterThanOrEqual(20);
  return { before, mine, theirs, me, partner };
}

/**
 * Takes the whole-account backup as it stands and restores it, as Settings does, and answers the
 * restored "Me" profile to read it back from.
 */
export async function restoredAsIs(api: ContractApi, expect: Expect): Promise<ContractApi> {
  const taken = await api.unscoped.get('/api/export');
  expectOk(expect, taken, 'GET /api/export');
  expectOk(expect, await api.unscoped.post('/api/import', taken.body), 'POST /api/import');
  const me = (await profileList(api.unscoped, expect)).find((p) => p.name === 'Me')!;
  return api.as(me.id as number);
}

export const backup = [
  scenario(
    'a backup made before balance anchors restores every balance as it was',
    async (api, expect) => {
      const drifted = await account(api, expect, 'Drifted', 0);
      await addTransaction(api, expect, {
        type: 'income',
        description: 'Salary',
        amount: 200,
        date: '2026-03-02',
        account_id: drifted,
      });
      await addTransaction(api, expect, { amount: 55, date: '2026-03-10', account_id: drifted });
      await account(api, expect, 'Idle', 0);
      await added(api, expect, '/api/accounts', { ...accountBody('Broker', 0), type: 'ib' });

      const taken = await api.unscoped.get('/api/export');
      expectOk(expect, taken, 'GET /api/export');
      const file = taken.body;
      // The file as v5.17.6 wrote it, before migration 0048: no anchors and no drift settings, and
      // each stored balance as the account showed it, which had drifted from its rows. Drifted's
      // rows add up to 145.00 and it showed 182.50; Idle has no rows and showed 250.00.
      delete file.accountAnchors;
      for (const row of file.accounts as Json[]) {
        delete row.drift_check;
        delete row.drift_tolerance;
        row.starting_balance = 0;
        row.starting_date = null;
        if (row.name === 'Drifted') row.balance = 182.5;
        if (row.name === 'Idle') row.balance = 250;
      }
      const restored = await api.unscoped.post('/api/import', file);
      expectOk(expect, restored, 'POST /api/import');
      expect(restored.body.profiles_made_private).toEqual([]);

      const me = (await profileList(api.unscoped, expect)).find((p) => p.name === 'Me')!;
      const back = api.as(me.id as number);
      const listed = (await back.get('/api/accounts')).body as Json[];
      const id = (name: string) => listed.find((a) => a.name === name)!.id as number;

      // Working the balances out again from anchors and rows changes neither.
      const recomputed = await back.post('/api/accounts/recompute-balances');
      expectOk(expect, recomputed, 'POST /api/accounts/recompute-balances');
      expectMoney(expect, await balanceOf(back, expect, id('Drifted')), 182.5, 'Drifted');
      expectMoney(expect, await balanceOf(back, expect, id('Idle')), 250, 'Idle');

      // Drifted counts from the opening anchor 0048 gives: the day before its first row, holding
      // the stored balance less its rows.
      const opening = await back.get(`/api/accounts/${id('Drifted')}/anchors`);
      expectOk(expect, opening, 'GET the anchors of Drifted');
      expect(opening.body.anchors).toEqual([
        expect.objectContaining({ as_of_date: '2026-03-01', source: 'migrated' }),
      ]);
      expectMoney(expect, opening.body.anchors[0].balance, 37.5, 'the opening');
      // Like every opening it records no rows, and a backup taken now carries it so.
      const again = await api.unscoped.get('/api/export');
      expectOk(expect, again, 'GET /api/export after the restore');
      expect(again.body.accountAnchors).toEqual([
        expect.objectContaining({
          as_of_date: '2026-03-01',
          source: 'migrated',
          rows_at_save: null,
          rows_from: null,
        }),
      ]);
      // Idle has neither a row nor a starting date, so no day for an anchor: its starting balance
      // takes up the drift instead.
      const idle = await back.get(`/api/accounts/${id('Idle')}`);
      expectMoney(expect, idle.body.starting_balance, 250, 'the starting balance of Idle');
      const idleAnchors = await back.get(`/api/accounts/${id('Idle')}/anchors`);
      expect(idleAnchors.body.anchors).toEqual([]);
      // A brokerage account checks no drift, as 0048 left it.
      expect((await back.get(`/api/accounts/${id('Broker')}`)).body.drift_check).toBe(0);
    }
  ),

  scenario(
    'a backup is taken and restored, and everything in it comes back',
    async (api, expect) => {
      const { before, mine, me, partner } = await backUpAndRestore(api, expect);
      const back = api.as(me);
      // Everything the file carried is back, under the restored profile, and once: the rows that
      // hang off a loan, an account or a transaction are counted under the replaced ids as well as
      // the restored ones, so one the restore left behind beside its copy counts twice. The
      // profile's saved import sources come back with it.
      const after = await api.stored(me, both(mine, await ownedNow(back, expect)));
      expect(after).toEqual(before);
      const sources = (await back.get('/api/import-sources')).body as Json[];
      expect(sources).toEqual([
        expect.objectContaining({
          profile_id: me,
          ...sourceForm(),
          last_synced_at: null,
        }),
      ]);
      const accounts = (await back.get('/api/accounts')).body as Json[];
      const everyday = accounts.find((a) => a.name === 'Everyday');
      // The balance recorded today (980.00) is the anchor Everyday counts from since L3: the rows
      // fillProfile adds are dated before it, so they are history and move nothing.
      expectMoney(expect, await balanceOf(back, expect, everyday.id), 980, 'Everyday');
      expect((await api.stored(partner)).accounts).toBe(1);
    }
  ),

  scenario(
    "a backup keeps each category's kind and whether it is needed every month",
    async (api, expect) => {
      await added(api, expect, '/api/categories', {
        name: 'Market',
        type: 'expense',
        color: '#aa5500',
        kind: 'groceries',
        essential: false,
      });
      await added(api, expect, '/api/categories', { name: 'Pets', type: 'expense' });

      const back = await restoredAsIs(api, expect);
      const categories = (await back.get('/api/categories')).body as Json[];
      const named = (name: string) => categories.find((c) => c.name === name);
      expect(named('Market')).toMatchObject({ kind: 'groceries', essential: 0 });
      // A category whose kind is still a guess from its name has none stored, and gets none.
      expect(named('Pets')).toMatchObject({ kind: null, essential: null });
    }
  ),

  scenario("a backup keeps a credit card's limit and rate", async (api, expect) => {
    await added(api, expect, '/api/accounts', {
      name: 'Visa',
      type: 'credit',
      currency: 'EUR',
      balance: -350,
      credit_limit: 2000,
      credit_rate: 15.9,
    });

    const back = await restoredAsIs(api, expect);
    const accounts = (await back.get('/api/accounts')).body as Json[];
    expect(accounts.find((a) => a.name === 'Visa')).toMatchObject({
      type: 'credit',
      credit_limit: 2000,
      credit_rate: 15.9,
    });
  }),

  scenario(
    "a backup keeps a loan's bank terms and the day of its extra payment",
    async (api, expect) => {
      const id = await added(api, expect, '/api/loans', {
        ...BANK_LOAN,
        interest_only_months: 6,
      });
      expectOk(
        expect,
        await api.post(`/api/loans/${id}/prepayments`, {
          amount: 5000,
          note: 'bonus',
          paid_on: '2040-03-27',
        }),
        'POST a dated extra payment'
      );
      const before = (await api.post(`/api/loans/${id}/calculate`, {})).body;

      const back = await restoredAsIs(api, expect);
      const loan = ((await back.get('/api/loans')).body as Json[]).find((l) => l.name === 'Flat');
      expect(loan).toMatchObject({
        repayment_type: 'annuity_residual',
        residual_amount: 30000,
        interest_method: 'proportional',
        bank_rounding: 1,
        payout_date: '2040-01-08',
        interest_only_months: 6,
      });
      const detail = (await back.get(`/api/loans/${loan.id}`)).body;
      expect(detail.prepayments).toEqual([
        expect.objectContaining({ month: 2, amount: 5000, note: 'bonus', paid_on: '2040-03-27' }),
      ]);
      // The restored loan calculates to the cent as the one backed up did.
      expect((await back.post(`/api/loans/${loan.id}/calculate`, {})).body).toEqual(before);
    }
  ),

  scenario(
    "a backup keeps a loan's net worth answer and its home, the link moved to the home's new id",
    async (api, expect) => {
      const home = await added(api, expect, '/api/accounts', {
        name: 'Example flat',
        type: 'property',
        balance: 200000,
        starting_date: '2020-01-01',
        in_net_worth: 1,
      });
      await added(api, expect, '/api/loans', {
        ...BANK_LOAN,
        name: 'Example home loan',
        property_account_id: home,
      });
      const unanswered = await added(api, expect, '/api/loans', {
        ...BANK_LOAN,
        name: 'Example old loan',
      });
      expectOk(
        expect,
        await api.put(`/api/loans/${unanswered}`, { in_net_worth: null }),
        'PUT the loan back to not answered'
      );

      const back = await restoredAsIs(api, expect);
      const flat = ((await back.get('/api/accounts')).body as Json[]).find(
        (a) => a.name === 'Example flat'
      );
      expect(flat).toMatchObject({ type: 'property', in_net_worth: 1, balance: 200000 });
      const loans = (await back.get('/api/loans')).body as Json[];
      expect(loans.find((l) => l.name === 'Example home loan')).toMatchObject({
        in_net_worth: 1,
        property_account_id: flat.id,
      });
      expect(loans.find((l) => l.name === 'Example old loan')).toMatchObject({
        in_net_worth: null,
        property_account_id: null,
      });
    }
  ),

  scenario("a backup keeps a loan's insurance policies and fees", async (api, expect) => {
    const id = await added(api, expect, '/api/loans', BANK_LOAN);
    await added(api, expect, `/api/loans/${id}/insurances`, {
      name: 'Property',
      yearly_amount: 240,
      renewal_date: '2040-01-08',
      until_loan_end: 0,
    });
    await added(api, expect, `/api/loans/${id}/fees`, {
      date: '2040-01-08',
      amount: 500,
      note: 'Paperwork',
    });

    const back = await restoredAsIs(api, expect);
    const loan = ((await back.get('/api/loans')).body as Json[]).find((l) => l.name === 'Flat');
    const detail = (await back.get(`/api/loans/${loan.id}`)).body;
    expect(detail.insurances).toEqual([
      expect.objectContaining({
        name: 'Property',
        yearly_amount: 240,
        renewal_date: '2040-01-08',
        until_loan_end: 0,
      }),
    ]);
    expect(detail.fees).toEqual([
      expect.objectContaining({ date: '2040-01-08', amount: 500, note: 'Paperwork' }),
    ]);
  }),

  scenario('a backup keeps the bank formats an import read', async (api, expect) => {
    expectOk(
      expect,
      await api.post('/api/import-logs', {
        import_id: 'contract-backup-formats',
        source: 'statements',
        imported: 2,
        bank_formats: ['dkb', 'ing'],
      }),
      'POST the import log'
    );

    const back = await restoredAsIs(api, expect);
    const logs = (await back.get('/api/import-logs')).body as Json[];
    expect(logs.find((log) => log.import_id === 'contract-backup-formats')).toMatchObject({
      bank_formats: 'dkb,ing',
    });
  }),

  scenario('a backup keeps the guidance answers as they were sent', async (api, expect) => {
    expectOk(
      expect,
      await api.put('/api/settings', { [answersKeyOf(api)]: ANSWERS }),
      'PUT the answers'
    );
    const back = await restoredAsIs(api, expect);
    const settings = await back.get('/api/settings');
    expectOk(expect, settings, 'GET /api/settings');
    expect(settings.body[answersKeyOf(back)]).toBe(ANSWERS);
    // Only under the restored profile: the replaced one's key is gone with it.
    if (api.runtime === 'local') expect(settings.body[answersKeyOf(api)]).toBeUndefined();
  }),

  scenario(
    'a backup keeps the support answer on the categories it named, whatever ids they come back with',
    async (api, expect) => {
      const family = await addCategory(api, expect, 'Help from family', 'income');
      const grant = await addCategory(api, expect, 'Study grant', 'income');
      const answers = JSON.stringify({ region: 'DE', supportCategoryIds: [grant, family] });
      expectOk(
        expect,
        await api.put('/api/settings', { [answersKeyOf(api)]: answers }),
        'PUT the answers'
      );

      const back = await restoredAsIs(api, expect);
      const categories = (await back.get('/api/categories')).body as Json[];
      const idOf = (name: string) => categories.find((c) => c.name === name)!.id as number;
      const settings = await back.get('/api/settings');
      expectOk(expect, settings, 'GET /api/settings');
      const record = answersRecord(settings.body[answersKeyOf(back)]);
      expect(record.region).toBe('DE');
      // The two categories, in the order they were answered, under the ids they came back with.
      expect(record.supportCategoryIds).toEqual([idOf('Study grant'), idOf('Help from family')]);
    }
  ),

  scenario('a restore leaves nothing behind of the profiles it replaced', async (api, expect) => {
    const { mine, theirs } = await backUpAndRestore(api, expect);
    // Rate periods, extra payments, balance history and transaction tags belong to their loan,
    // account or transaction, not to a profile: they are counted under the ids those had before
    // the restore.
    expect(await api.stored(api.profile, mine)).toEqual(NONE);
    expect(await api.stored(api.other.profile, theirs)).toEqual(NONE);
  }),

  scenario('one kind of row is exported as a spreadsheet or as JSON', async (api, expect) => {
    const everyday = await account(api, expect, 'Everyday', 1000);
    const food = await addCategory(api, expect, 'Food');
    await addTransaction(api, expect, {
      description: 'Groceries',
      amount: 45.5,
      date: '2026-03-10',
      category_id: food,
      account_id: everyday,
    });
    await account(api.other, expect, 'Theirs', 5);

    // Settings' per-kind export sends the profile it exports and the format the page chose, and
    // saves whatever comes back as the file.
    const csv = await api.get('/api/export/transactions?format=csv');
    expectOk(expect, csv, 'GET /api/export/:type as CSV');
    const json = await api.get('/api/export/accounts?format=json');
    expectOk(expect, json, 'GET /api/export/:type as JSON');
    expect(csv.body).toBe(
      'date,description,amount,type,currency,means_of_payment,beneficiary,payor,notes,category\n' +
        '2026-03-10,Groceries,45.5,expense,EUR,,,,,Food'
    );
    expect(json.body).toEqual([
      { name: 'Everyday', type: 'giro', currency: 'EUR', balance: 954.5, notes: '' },
    ]);

    // A kind with no rows is its header, and there is no export of a kind that is not listed.
    expect((await api.get('/api/export/loans?format=csv')).body).toBe(
      'name,principal,interest_rate,start_date,term_months,total_prepaid'
    );
    const unknown = await api.get('/api/export/settings?format=json');
    expect(unknown.status).toBe(400);
    expect(unknown.body).toEqual({ error: EXPORT_MESSAGES.kind });
  }),

  scenario('all data is cleared, and the profiles kept', async (api, expect) => {
    const mine = await fillProfile(api, expect);
    const theirs = await fillProfile(api.other, expect);
    // Settings' reset sends no profile header: it clears every profile.
    const cleared = await api.unscoped.delete('/api/clear-all');
    expectOk(expect, cleared, 'DELETE /api/clear-all');
    expect(cleared.body).toEqual({ ok: true, message: 'All data cleared' });
    expect((await profileList(api, expect)).map((p) => p.name)).toEqual(['Me', 'Partner']);
    // Import sources go too: a source on the daily schedule would fill the profile again.
    expect(await api.stored(api.profile, mine)).toEqual(NONE);
    expect(await api.stored(api.other.profile, theirs)).toEqual(NONE);
  }),
];
