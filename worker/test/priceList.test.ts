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
 * The price list and the base price. Both come from plans.ts, and the lists only grow: a price
 * change without a new list fails here, and so does one that takes the base price along.
 */

const ADDRESS = 'Test Street 1 10000 Test City';
const REGISTRY = '00000000';
const SELLER = { address: ADDRESS, registryNumber: REGISTRY };

describe('the price list', () => {
  it('says what the plans cost now: after a price change, add the list below to PRICE_LISTS', () => {
    expect(PRICE_LISTS.at(-1)?.lines).toEqual(priceListLines());
  });

  it('is never rewritten: every published list, copied here when it is added', () => {
    expect(PRICE_LISTS).toEqual([
      {
        publishedAt: '2026-12-26T20:30:00.000Z',
        format: 1,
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
      {
        publishedAt: '2026-12-27T15:00:00.000Z',
        lines: [
          'NAZIV USLUGE;MALOPRODAJNA CIJENA (EUR);POSEBNI OBLIK PRODAJE;BAZNA CIJENA (EUR)',
          'Basic (monthly);3,00;NE;3,00',
          'Basic (annual);30,00;NE;30,00',
          'Advanced (monthly);6,00;NE;6,00',
          'Advanced (annual);60,00;NE;60,00',
          'Ultimate (monthly);10,00;NE;10,00',
          'Ultimate (annual);100,00;NE;100,00',
        ],
      },
    ]);
  });

  it('is newer than the one before it', () => {
    const moments = PRICE_LISTS.map((list) => Date.parse(list.publishedAt));
    expect(moments).toEqual([...new Set(moments)].sort((a, b) => a - b));
  });

  it('keeps the base price when a price changes, marks a sale as DA, and quotes special characters', () => {
    const dearer: PlanDef = { ...PLANS.basic, monthlyPriceUsd: 4.5 };
    const later: PlanDef = {
      ...PLANS.basic,
      name: 'Family',
      monthlyPriceUsd: 8,
      annualPriceUsd: 80,
      reference: { date: '2027-02-01', monthly: 7, annual: 70 },
    };
    const onSale: PlanDef & { specialSale: boolean } = {
      ...PLANS.basic,
      name: 'Plus; "Promo"',
      monthlyPriceUsd: 2.5,
      annualPriceUsd: 25,
      specialSale: true,
    };
    expect(priceListLines([PLANS.free, dearer, later, onSale])).toEqual([
      'NAZIV USLUGE;MALOPRODAJNA CIJENA (EUR);POSEBNI OBLIK PRODAJE;BAZNA CIJENA (EUR)',
      'Basic (monthly);4,50;NE;3,00',
      'Basic (annual);30,00;NE;30,00',
      'Family (monthly);8,00;NE;7,00',
      'Family (annual);80,00;NE;70,00',
      '"Plus; ""Promo"" (monthly)";2,50;DA;3,00',
      '"Plus; ""Promo"" (annual)";25,00;DA;30,00',
    ]);
  });

  it('has a base price on every plan that costs something, and on no other', () => {
    for (const plan of Object.values(PLANS)) {
      expect(plan.reference !== null, plan.id).toBe(plan.monthlyPriceUsd > 0);
    }
  });

  it('links an earlier list for 30 days after it was replaced, and keeps the file', async () => {
    const lists: PriceList[] = [
      { publishedAt: '2027-01-01T06:00:00.000Z', lines: ['first'] },
      { publishedAt: '2027-03-01T06:00:00.000Z', lines: ['second'] },
    ];
    const linked = (at: string) => priceListLinks(new Date(at), SELLER, lists);
    const [today, earlier] = linked('2027-03-31T21:59:59.999Z');
    expect(today.path).toBe('/api/price-list.csv');
    // Midnight in Zagreb, on summer time by then.
    expect(linked('2027-03-31T22:00:00.000Z')).toEqual([today]);

    const name = decodeURIComponent(earlier.path.replace('/api/price-lists/', ''));
    expect(name).toBe(`${REGISTRY}_webshop_${ADDRESS}_WEB1_USLUGE_1_20270101_0700.csv`);
    expect(await priceListFile(name, SELLER, lists)?.text()).toBe('first\r\n');
    expect(await priceListFile(undefined, SELLER, lists)?.text()).toBe('second\r\n');

    const [, earlierNoReg] = priceListLinks(
      new Date('2027-03-15T06:00:00.000Z'),
      { address: ADDRESS },
      lists
    );
    expect(decodeURIComponent(earlierNoReg.path.replace('/api/price-lists/', ''))).toBe(
      `webshop_${ADDRESS}_WEB1_USLUGE_1_20270101_0700.csv`
    );
  });

  it('keeps the 26 December 2026 entry under its own lines and its own name', async () => {
    const [newest, earlier] = priceListLinks(new Date('2026-12-27T16:00:00.000Z'), SELLER);
    expect(newest).toEqual({
      path: '/api/price-list.csv',
      publishedAt: '2026-12-27T15:00:00.000Z',
    });
    const earlierName = decodeURIComponent(earlier.path.replace('/api/price-lists/', ''));
    expect(earlierName).toBe(`webshop_${ADDRESS}_P-01_1_26.12.2026_21:30.csv`);

    const earlierFile = priceListFile(earlierName, SELLER);
    expect(earlierFile).not.toBeNull();
    expect(await earlierFile?.text()).toContain(
      'Naziv usluge,Maloprodajna cijena,Valuta,Poseban oblik prodaje,Dodatna cijena,Datum dodatne cijene\r\n'
    );
    const earlierDisposition = decodeURIComponent(
      earlierFile?.headers.get('Content-Disposition')?.split("filename*=UTF-8''")[1] ?? ''
    );
    expect(earlierDisposition).toBe(`webshop_${ADDRESS}_P-01_1_26.12.2026_21:30.csv`);
  });
});

describe('over the API, signed out', () => {
  it('names the file by the seller and registry number, and finds current and earlier lists after a move', async () => {
    const seller = { ...env, ...FAKE_SENDER_VARS, SELLER_REGISTRY_NUMBER: REGISTRY };
    const { priceLists } = (await (await plansRoutes.request('/api/plans', {}, seller)).json()) as {
      priceLists: { path: string; publishedAt: string }[];
    };
    expect(priceLists[0].path).toBe('/api/price-list.csv');
    expect(priceLists).toHaveLength(2);

    const newest = await plansRoutes.request(priceLists[0].path, {}, seller);
    expect(newest.headers.get('Cache-Control')).toBe('no-cache');
    const name = decodeURIComponent(
      newest.headers.get('Content-Disposition')?.split("filename*=UTF-8''")[1] ?? ''
    );
    expect(name).toBe(
      `${REGISTRY}_webshop_${FAKE_SENDER_VARS.PUBLIC_COMPANY_STREET} ${FAKE_SENDER_VARS.PUBLIC_COMPANY_CITY}_WEB1_USLUGE_2_20261227_1600.csv`
    );

    const byName = (asked: string) =>
      plansRoutes.request(`/api/price-lists/${encodeURIComponent(asked)}`, {}, seller);
    const beforeMove = name.replace(FAKE_SENDER_VARS.PUBLIC_COMPANY_STREET, 'Another Street 2');
    const withoutRegistry = name.replace(`${REGISTRY}_`, '');
    for (const asked of [name, beforeMove, withoutRegistry]) {
      const file = await byName(asked);
      expect(file.status, asked).toBe(200);
      expect(await file.text(), asked).toContain('Basic (monthly);3,00;NE;3,00');
    }

    const archivedName = decodeURIComponent(priceLists[1].path.replace('/api/price-lists/', ''));
    expect(archivedName).toBe(
      `webshop_${FAKE_SENDER_VARS.PUBLIC_COMPANY_STREET} ${FAKE_SENDER_VARS.PUBLIC_COMPANY_CITY}_P-01_1_26.12.2026_21:30.csv`
    );
    const archivedBeforeMove = archivedName.replace(
      FAKE_SENDER_VARS.PUBLIC_COMPANY_STREET,
      'Another Street 2'
    );
    for (const asked of [archivedName, archivedBeforeMove]) {
      const file = await byName(asked);
      expect(file.status, asked).toBe(200);
      expect(await file.text(), asked).toContain('Basic (monthly),3.00,EUR,,3.00,10.09.2026.');
    }

    expect((await byName(name.replace('_WEB1_USLUGE_2_', '_WEB1_USLUGE_3_'))).status).toBe(404);
    expect((await byName(archivedName.replace('_P-01_1_', '_P-01_2_'))).status).toBe(404);
  });

  it('starts the file name at webshop when SELLER_REGISTRY_NUMBER is unset or blank', async () => {
    for (const extra of [{}, { SELLER_REGISTRY_NUMBER: '' }, { SELLER_REGISTRY_NUMBER: ' \t ' }]) {
      const seller = { ...env, ...FAKE_SENDER_VARS, ...extra };
      const res = await plansRoutes.request('/api/price-list.csv', {}, seller);
      expect(res.status).toBe(200);
      const name = decodeURIComponent(
        res.headers.get('Content-Disposition')?.split("filename*=UTF-8''")[1] ?? ''
      );
      expect(name, JSON.stringify(extra)).toBe(
        `webshop_${FAKE_SENDER_VARS.PUBLIC_COMPANY_STREET} ${FAKE_SENDER_VARS.PUBLIC_COMPANY_CITY}_WEB1_USLUGE_2_20261227_1600.csv`
      );
    }
  });

  it('serves the file, and the plans name it', async () => {
    const res = await SELF.fetch('https://example.com/api/price-list.csv');
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('text/csv; charset=utf-8');
    const name = decodeURIComponent(
      res.headers.get('Content-Disposition')?.split("filename*=UTF-8''")[1] ?? ''
    );
    expect(name).toBe('webshop_tokencircles.com_WEB1_USLUGE_2_20261227_1600.csv');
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
