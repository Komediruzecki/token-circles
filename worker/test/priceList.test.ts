import { env, SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { PLANS, type PlanDef } from '../src/plans';
import { plansRoutes } from '../src/routes/plans';
import { FAKE_SENDER_VARS } from './helpers/fake-sender';
import {
  PRICE_LISTS,
  priceListFile,
  priceListLinks,
  priceListLines,
  seesDatedPrice,
  type PriceList,
} from '../src/priceList';

/*
 * The price list and the dated price. Both come from plans.ts, and the lists only grow: a price
 * change without a new list fails here, and so does one that takes the dated price along.
 */

const ADDRESS = 'Test Street 1 10000 Test City';

describe('the price list', () => {
  it('says what the plans cost now: after a price change, add the list below to PRICE_LISTS', () => {
    expect(PRICE_LISTS.at(-1)?.lines).toEqual(priceListLines());
  });

  it('is never rewritten: every published list, copied here when it is added', () => {
    expect(PRICE_LISTS).toEqual([
      {
        publishedAt: '2026-12-26T11:00:00.000Z',
        lines: [
          'Naziv usluge,Maloprodajna cijena,Valuta,Poseban oblik prodaje,Dodatna cijena,Datum dodatne cijene',
          'Basic (monthly),3.00,EUR,,3.00,10.09.2026.',
          'Basic (annual),30.00,EUR,,30.00,10.09.2026.',
          'Advanced (monthly),6.00,EUR,,6.00,10.09.2026.',
          'Advanced (annual),60.00,EUR,,60.00,10.09.2026.',
          'Ultimate (monthly),10.00,EUR,,10.00,10.09.2026.',
          'Ultimate (annual),100.00,EUR,,100.00,10.09.2026.',
        ],
      },
    ]);
  });

  it('is newer than the one before it', () => {
    const moments = PRICE_LISTS.map((list) => Date.parse(list.publishedAt));
    expect(moments).toEqual([...new Set(moments)].sort((a, b) => a - b));
  });

  it('keeps the dated price when a price changes, and dates a plan sold later by its first day', () => {
    const dearer: PlanDef = { ...PLANS.basic, monthlyPriceUsd: 4.5 };
    const later: PlanDef = {
      ...PLANS.basic,
      name: 'Family',
      monthlyPriceUsd: 8,
      annualPriceUsd: 80,
      reference: { date: '2027-02-01', monthly: 7, annual: 70 },
    };
    expect(priceListLines([PLANS.free, dearer, later]).slice(1)).toEqual([
      'Basic (monthly),4.50,EUR,,3.00,10.09.2026.',
      'Basic (annual),30.00,EUR,,30.00,10.09.2026.',
      'Family (monthly),8.00,EUR,,7.00,01.02.2027.',
      'Family (annual),80.00,EUR,,70.00,01.02.2027.',
    ]);
  });

  it('has a dated price on every plan that costs something, and on no other', () => {
    for (const plan of Object.values(PLANS)) {
      expect(plan.reference !== null, plan.id).toBe(plan.monthlyPriceUsd > 0);
    }
  });

  it('links an earlier list for 30 days after it was replaced, and keeps the file', async () => {
    const lists: PriceList[] = [
      { publishedAt: '2027-01-01T06:00:00.000Z', lines: ['first'] },
      { publishedAt: '2027-03-01T06:00:00.000Z', lines: ['second'] },
    ];
    const linked = (at: string) => priceListLinks(new Date(at), ADDRESS, lists);
    const [today, earlier] = linked('2027-03-31T21:59:59.999Z');
    expect(today.path).toBe('/api/price-list.csv');
    // Midnight in Zagreb, on summer time by then.
    expect(linked('2027-03-31T22:00:00.000Z')).toEqual([today]);

    const name = decodeURIComponent(earlier.path.replace('/api/price-lists/', ''));
    expect(name).toBe(`webshop_${ADDRESS}_P-01_1_01.01.2027_07:00.csv`);
    expect(await priceListFile(name, ADDRESS, lists)?.text()).toBe('first\r\n');
    expect(await priceListFile(undefined, ADDRESS, lists)?.text()).toBe('second\r\n');
  });
});

describe('over the API, signed out', () => {
  it('names the file by the seller, and finds it by that name and by the one before a move', async () => {
    const seller = { ...env, ...FAKE_SENDER_VARS };
    const { priceLists } = (await (await plansRoutes.request('/api/plans', {}, seller)).json()) as {
      priceLists: { path: string }[];
    };
    const newest = await plansRoutes.request(priceLists[0].path, {}, seller);
    expect(newest.headers.get('Cache-Control')).toBe('no-cache');
    const name = decodeURIComponent(
      newest.headers.get('Content-Disposition')?.split("filename*=UTF-8''")[1] ?? ''
    );
    expect(name).toBe(
      `webshop_${FAKE_SENDER_VARS.PUBLIC_COMPANY_STREET} ${FAKE_SENDER_VARS.PUBLIC_COMPANY_CITY}_P-01_1_26.12.2026_12:00.csv`
    );
    const byName = (asked: string) =>
      plansRoutes.request(`/api/price-lists/${encodeURIComponent(asked)}`, {}, seller);
    const before = name.replace(FAKE_SENDER_VARS.PUBLIC_COMPANY_STREET, 'Another Street 2');
    for (const asked of [name, before]) {
      const file = await byName(asked);
      expect(file.status, asked).toBe(200);
      expect(await file.text(), asked).toContain('Basic (monthly)');
    }
    expect((await byName(name.replace('_P-01_1_', '_P-01_2_'))).status).toBe(404);
  });

  it('serves the file, and the plans name it', async () => {
    const res = await SELF.fetch('https://example.com/api/price-list.csv');
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('text/csv; charset=utf-8');
    expect(await res.text()).toBe(
      priceListLines()
        .map((line) => `${line}\r\n`)
        .join('')
    );

    const plans = (await (await SELF.fetch('https://example.com/api/plans')).json()) as {
      plans: PlanDef[];
      priceLists: { path: string }[];
    };
    expect(plans.priceLists[0].path).toBe('/api/price-list.csv');
    expect(plans.plans.map((plan) => plan.reference)).toEqual(
      Object.values(PLANS).map((plan) => plan.reference)
    );
  });

  it('sends the dated prices to Croatia and where no country is known, and to nobody else', async () => {
    const dated = async (country?: string) => {
      const res = await SELF.fetch('https://example.com/api/plans', {
        cf: { country } as IncomingRequestCfProperties,
      });
      const { plans } = (await res.json()) as { plans: PlanDef[] };
      return plans.filter((plan) => plan.reference !== null).length;
    };
    for (const country of ['HR', undefined, 'XX', 'T1']) {
      expect(await dated(country), String(country)).toBe(3);
    }
    for (const country of ['DE', 'SI', 'US']) expect(await dated(country), country).toBe(0);
    expect(seesDatedPrice('DE', 'everybody')).toBe(true);
  });

  it('can be read by any site and any program', async () => {
    for (const method of ['GET', 'HEAD']) {
      const res = await SELF.fetch('https://example.com/api/price-list.csv', {
        method,
        headers: { Origin: 'https://prices.example' },
      });
      expect(res.status, method).toBe(200);
      expect(res.headers.get('Access-Control-Allow-Origin'), method).toBe('*');
      expect(res.headers.get('Content-Type'), method).toContain('text/csv');
      expect((await res.text()) === '', method).toBe(method === 'HEAD');
    }
  });

  it('answers 404 for a list there never was', async () => {
    const res = await SELF.fetch('https://example.com/api/price-lists/nothing.csv');
    expect(res.status).toBe(404);
  });
});
