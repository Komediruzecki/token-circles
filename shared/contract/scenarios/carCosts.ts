import { CAR_COSTS_MESSAGES as M, emptyCarPlan } from '../../carCosts/plan';
import { SETTINGS_MESSAGES } from '../../settingsSchema';
import { addCalendarMonths } from '../../calendarMonths';
import { addCategory, addTransaction, dayOf, monthStart, personDay } from '../helpers';
import { added, expectOk, scenario } from '../types';
import { foundCosts } from '../../carCosts/entries';
import type { CarEntries, CarPick } from '../../carCosts/entries';
import type { ContractApi, Expect, Json } from '../types';
import { billForm } from './bills';
import { loanForm } from './loans';

const PATH = '/api/calculator/car-costs';

/** The body the Car Costs page saves: one car, everything typed. */
export function carForm(fields: Record<string, unknown> = {}) {
  return {
    cars: [
      {
        name: 'Hatchback',
        worth: 9500.5,
        worthOn: '2026-06-01',
        registeredYear: 2018,
        kmPerYear: 12000,
        power: 'petrol',
        owed: { amount: 2333.63, rate: 4.9, months: 7, on: personDay() },
        use: 6.5,
        energyPrice: 1.559,
        engineCc: 1498,
        powerKw: 77,
        co2: 118,
        later: { worth: 5000, years: 5 },
        depositRate: 1.5,
        costs: {
          insurance: { amount: 120, per: 'month' },
          parking: { amount: 0, per: 'year' },
        },
        picks: [
          { from: 'category', id: 12, part: 'energy' },
          { from: 'payee', id: 'example parking', part: null },
          { from: 'loan', id: 4, part: 'loan' },
        ],
        whatIf: {
          ...emptyCarPlan().whatIf,
          passes: 2,
          passCity: 'split',
          passPrice: 36.5,
          taxiKm: 80,
          taxiPrice: 1.1,
          taxiStart: 0,
          rentDays: 0,
          rentPrice: 39.99,
          lessKm: 7500,
          pay: 2100.5,
          cheaper: { ...emptyCarPlan().whatIf.cheaper, price: 3900, registeredYear: 2011 },
          electric: { ...emptyCarPlan().whatIf.electric, use: 16.5, energyPrice: 0.1899 },
          another: {
            ...emptyCarPlan().whatIf.another,
            down: 0,
            loanYears: 6,
            loanRate: 4.75,
            kmPerYear: 20000,
            insurance: 480,
          },
        },
        ...fields,
      },
    ],
  };
}

async function carsOf(api: ContractApi, expect: Expect): Promise<Json[]> {
  const reply = await api.get(PATH);
  expectOk(expect, reply, `GET ${PATH}`);
  return reply.body.cars;
}

export const carCosts = [
  scenario('a car is saved, read back, changed and taken out', async (api, expect) => {
    // A profile that never saved one has none, not an empty car.
    expect(await carsOf(api, expect)).toEqual([]);

    const saved = await api.put(PATH, carForm());
    expectOk(expect, saved, `PUT ${PATH}`);
    expect(saved.body).toEqual(carForm());
    expect(await carsOf(api, expect)).toEqual(carForm().cars);

    // What is left out was not typed: it is saved as null, so the page keeps using typical figures.
    expectOk(expect, await api.put(PATH, { cars: [{ worth: '4000' }] }), 'PUT a car of one field');
    expect(await carsOf(api, expect)).toEqual([
      { ...emptyCarPlan(), worth: 4000, worthOn: personDay() },
    ]);

    expectOk(expect, await api.put(PATH, { cars: [] }), 'PUT no cars');
    expect(await carsOf(api, expect)).toEqual([]);
  }),

  scenario(
    'a typed debt is read as it stands today, and gone once it is repaid',
    async (api, expect) => {
      // Typed three months ago: €700 in seven payments, at no interest.
      const owedOn = (months: number) => ({
        amount: 700,
        rate: 0,
        months: 7,
        on: addCalendarMonths(personDay(), -months),
      });
      expectOk(expect, await api.put(PATH, carForm({ owed: owedOn(3) })), 'PUT a debt of then');
      const [car] = await carsOf(api, expect);
      expect(car.owed).toMatchObject({ amount: 400, rate: 0, months: 4 });
      expect(car).toMatchObject({ worth: 9500.5, worthOn: '2026-06-01' });

      expectOk(expect, await api.put(PATH, carForm({ owed: owedOn(8) })), 'PUT a repaid debt');
      expect((await carsOf(api, expect))[0].owed).toBeNull();
    }
  ),

  scenario('each profile keeps its own cars', async (api, expect) => {
    expectOk(expect, await api.put(PATH, carForm({ name: 'Mine' })), 'PUT mine');
    expect(await carsOf(api.other, expect)).toEqual([]);
    expectOk(expect, await api.other.put(PATH, carForm({ name: 'Theirs' })), 'PUT theirs');
    expect((await carsOf(api, expect)).map((car) => car.name)).toEqual(['Mine']);
    expect((await carsOf(api.other, expect)).map((car) => car.name)).toEqual(['Theirs']);
  }),

  scenario(
    'a car that does not fit is refused at its fields, and nothing changes',
    async (api, expect) => {
      expectOk(expect, await api.put(PATH, carForm()), 'PUT the car');
      const refused = await api.put(PATH, {
        cars: [
          carForm().cars[0],
          {
            worth: -1,
            registeredYear: 2999,
            kmPerYear: 0,
            power: 'steam',
            owed: { amount: 1000 },
            costs: { service: { amount: 'a lot', per: 'week' } },
            picks: [{ from: 'loan', id: 4, part: 'energy' }],
            whatIf: {
              passes: 1.5,
              passCity: 'atlantis',
              rentDays: 32,
              pay: 0,
              cheaper: { price: 0 },
              another: { loanYears: 11, down: -1 },
            },
          },
        ],
      });
      expect(refused.status).toBe(400);
      expect(refused.body.fields).toEqual({
        'cars.1.worth': M.worth,
        'cars.1.registeredYear': M.registeredYear,
        'cars.1.kmPerYear': M.kmPerYear,
        'cars.1.power': M.power,
        'cars.1.owed.rate': M.owedRate,
        'cars.1.owed.months': M.owedMonths,
        'cars.1.costs.service.amount': M.cost,
        'cars.1.costs.service.per': M.per,
        'cars.1.picks': M.picks,
        'cars.1.whatIf.passes': M.times,
        'cars.1.whatIf.passCity': M.passCity,
        'cars.1.whatIf.rentDays': M.times,
        'cars.1.whatIf.pay': M.pay,
        'cars.1.whatIf.cheaper.price': M.price,
        'cars.1.whatIf.another.loanYears': M.loanYears,
        'cars.1.whatIf.another.down': M.down,
      });
      expect(refused.body.error).toBe(Object.values(refused.body.fields).join(' '));

      const list = await api.put(PATH, { cars: 'one' });
      expect(list.status).toBe(400);
      expect(list.body.fields).toEqual({ cars: M.cars });
      expect(await carsOf(api, expect)).toEqual(carForm().cars);

      // The settings route does not store cars past these checks.
      const around = await api.put('/api/settings', { car_costs: '{}' });
      expect(around.status).toBe(400);
      expect(around.body.fields).toEqual({ car_costs: SETTINGS_MESSAGES.carCosts });
    }
  ),

  scenario(
    'a year of entries, bills and loans is summed over the profiles in view',
    async (api, expect) => {
      const read = async (who: ContractApi): Promise<CarEntries> => {
        const reply = await who.get(`${PATH}/entries`);
        expectOk(expect, reply, `GET ${PATH}/entries`);
        return reply.body as CarEntries;
      };
      // Nothing yet: no months to average, and no bill or loan.
      expect(await read(api)).toEqual({
        months: [],
        groups: [],
        categories: [],
        bills: [],
        loans: [],
        pay: null,
      });

      const fuel = await addCategory(api, expect, 'Fuel');
      const parking = await addCategory(api.other, expect, 'Parking');
      const months = [-3, -2, -1].map((offset) => monthStart(offset).slice(0, 7));
      for (const offset of [-3, -2, -1]) {
        for (const [day, amount] of [
          [4, 60.4],
          [14, 20],
          [24, 0.05],
        ]) {
          await addTransaction(api, expect, {
            date: dayOf(offset, day),
            amount,
            category_id: fuel,
            beneficiary: 'Tidemark Petrol',
          });
        }
      }
      // This month is not over, so it is not in the sums; income and another profile's are apart.
      await addTransaction(api, expect, { date: dayOf(0, 1), amount: 500, category_id: fuel });
      await addTransaction(api, expect, { date: dayOf(-1, 5), amount: 700, type: 'income' });
      await addTransaction(api.other, expect, {
        date: dayOf(-2, 9),
        amount: 12.5,
        category_id: parking,
        beneficiary: 'Example Car Park',
      });

      const loan = await added(
        api,
        expect,
        '/api/loans',
        loanForm({
          name: 'Car Loan',
          start_date: monthStart(-6),
          interest_rate: 0,
          term_months: 30,
        })
      );
      const insurance = await added(
        api,
        expect,
        '/api/bills',
        billForm({ name: 'Car Insurance', amount: 310, frequency: 'yearly', category_id: fuel })
      );
      const installment = await added(
        api,
        expect,
        '/api/bills',
        billForm({ name: 'Car Loan', amount: 500, loan_id: loan, dueDate: dayOf(-1, 2) })
      );
      // What repaid the loan is no running cost: it is in none of the sums.
      const repaid = await addTransaction(api, expect, { date: dayOf(-1, 2), amount: 500 });
      expectOk(
        expect,
        await api.post(`/api/bills/${installment}/mark-paid`, { transactionId: repaid }),
        'POST mark-paid'
      );

      const both = await read(api.household);
      expect(both.months).toEqual(months);
      expect(both.groups).toEqual([
        {
          category: fuel,
          payee: 'tidemark petrol',
          name: 'Tidemark Petrol',
          bill: null,
          seen: 'energy',
          loan: null,
          entries: 9,
          cents: [8045, 8045, 8045],
          spent: 24135,
        },
        {
          category: parking,
          payee: 'example car park',
          name: 'Example Car Park',
          bill: null,
          seen: 'parking',
          loan: null,
          entries: 1,
          cents: [0, 1250, 0],
          spent: 1250,
        },
      ]);
      expect(both.categories).toEqual([
        { id: fuel, name: 'Fuel', profile: api.profile },
        { id: parking, name: 'Parking', profile: api.other.profile },
      ]);
      expect(both.bills).toEqual([
        {
          id: insurance,
          name: 'Car Insurance',
          profile: api.profile,
          category: fuel,
          frequency: 'yearly',
          cents: 31000,
        },
      ]);
      // 15,000 at no interest over 30 months.
      const [owed] = both.loans;
      expect(both.loans).toHaveLength(1);
      expect(owed).toMatchObject({
        id: loan,
        name: 'Car Loan',
        profile: api.profile,
        payment: 50000,
        spent: 50000,
      });
      expect(owed.debt).toHaveLength(owed.owed / 50000);
      expect(owed.debt.at(-1)).toEqual({ interest: 0, principal: 50000, left: 0 });

      // 700 came in over the three months, and 753.85 went out: the installment and the
      // other profile's parking are spending too.
      expect(both.pay).toEqual({ income: 23333, kept: -1795 });

      // One profile in view reads its own alone.
      expect((await read(api)).groups.map((group) => group.name)).toEqual(['Tidemark Petrol']);
      const theirs = await read(api.other);
      expect([theirs.months, theirs.groups, theirs.bills, theirs.loans]).toEqual([[], [], [], []]);
    }
  ),

  scenario(
    'a loan’s installment and the car’s own price are told from what running it costs',
    async (api, expect) => {
      const car = await addCategory(api, expect, 'Car');
      const spend = (offset: number, day: number, amount: number, beneficiary: string) =>
        addTransaction(api, expect, {
          date: dayOf(offset, day),
          amount,
          category_id: car,
          beneficiary,
        });
      // 15,000 at no interest over 30 months: 500 each, and no bill names the loan.
      await added(
        api,
        expect,
        '/api/loans',
        loanForm({
          name: 'Car Loan',
          start_date: monthStart(-6),
          interest_rate: 0,
          term_months: 30,
        })
      );
      for (const offset of [-3, -2, -1]) {
        await spend(offset, 4, 500, 'Example Bank');
        await spend(offset, 9, 190, 'Leasing Example');
        await spend(offset, 14, 30, 'Example Shop');
      }
      await spend(-2, 20, 9500, 'Example Motors');

      const reply = await api.get(`${PATH}/entries`);
      expectOk(expect, reply, `GET ${PATH}/entries`);
      const { groups } = reply.body as CarEntries;
      expect(groups.map(({ name, seen, cents }) => [name, seen, cents])).toEqual([
        ['Example Motors', 'price', [0, 950000, 0]],
        ['Example Bank', 'installment', [50000, 50000, 50000]],
        ['Leasing Example', 'installment', [19000, 19000, 19000]],
        ['Example Shop', null, [3000, 3000, 3000]],
      ]);

      // What the person says about the two is kept like any other answer.
      const picks = [
        { from: 'seen', id: 'price', part: null },
        { from: 'seen', id: 'installment', part: null },
      ];
      expectOk(expect, await api.put(PATH, carForm({ picks })), 'PUT the answers');
      expect((await carsOf(api, expect))[0].picks).toEqual(picks);
    }
  ),

  scenario(
    'what a month holds for the car is what its entries came to, whatever a bill or a loan says',
    async (api, expect) => {
      const fuel = await addCategory(api, expect, 'Fuel');
      const car = await addCategory(api, expect, 'Car');
      const spend = (offset: number, day: number, amount: number, more: Json) =>
        addTransaction(api, expect, { date: dayOf(offset, day), amount, ...more });
      for (const offset of [-3, -2, -1]) {
        await spend(offset, 1, 2400, { type: 'income' });
        for (const day of [4, 14, 24]) await spend(offset, day, 20, { category_id: fuel });
      }
      // 15,000 at no interest over 30 months: 500 each.
      const loan = await added(
        api,
        expect,
        '/api/loans',
        loanForm({
          name: 'Car Loan',
          start_date: monthStart(-6),
          interest_rate: 0,
          term_months: 30,
        })
      );
      const insurance = await added(
        api,
        expect,
        '/api/bills',
        billForm({ name: 'Car Insurance', amount: 120, dueDate: dayOf(-2, 2) })
      );
      const installment = await added(
        api,
        expect,
        '/api/bills',
        billForm({ name: 'Car Loan', amount: 500, loan_id: loan, dueDate: dayOf(-1, 2) })
      );
      const picks: CarPick[] = [
        { from: 'category', id: fuel, part: 'energy' },
        { from: 'bill', id: insurance, part: 'insurance' },
        { from: 'loan', id: loan, part: 'loan' },
      ];
      const month = async () => {
        const reply = await api.get(`${PATH}/entries`);
        expectOk(expect, reply, `GET ${PATH}/entries`);
        const found = reply.body as CarEntries;
        const costs = foundCosts(found, picks);
        expect(costs.loan?.payment).toBe(50000);
        expect(costs.running.insurance).toEqual({ cents: 144000, source: 'bill' });
        return { held: costs.held, kept: found.pay?.kept };
      };
      const pay = async (bill: number, entry: number) => {
        expectOk(
          expect,
          await api.post(`/api/bills/${bill}/mark-paid`, { transactionId: entry }),
          'POST mark-paid'
        );
      };

      // No entry paid the loan or the insurance: the fuel alone.
      expect(await month()).toEqual({ held: 6000, kept: 234000 });

      // Installments under a category about cars, to within 1% of the loan's payment. The other
      // is somebody's, but not this loan's.
      for (const offset of [-3, -2, -1]) {
        await spend(offset, 8, 504, { category_id: car, beneficiary: 'Example Bank' });
        await spend(offset, 9, 190, { category_id: car, beneficiary: 'Leasing Example' });
      }
      expect(await month()).toEqual({ held: 56400, kept: 164600 });

      // One that paid a bill naming the loan, and one that paid the insurance: 30 less than the
      // bill says.
      await pay(installment, await spend(-1, 2, 510, {}));
      expect(await month()).toEqual({ held: 73400, kept: 147600 });
      await pay(insurance, await spend(-2, 2, 90, {}));
      expect(await month()).toEqual({ held: 76400, kept: 144600 });
    }
  ),

  scenario('how large a payment may be the car goes by the base currency', async (api, expect) => {
    expectOk(expect, await api.put('/api/settings', { currency: 'JPY' }), 'PUT the currency');
    const car = await addCategory(api, expect, 'Car');
    for (const [day, amount] of [
      [4, 9500],
      [9, 9600],
      [14, 1500000],
    ]) {
      for (const offset of [-3, -2, -1]) {
        await addTransaction(api, expect, {
          date: dayOf(offset, day),
          amount,
          category_id: car,
          beneficiary: 'Example Motors',
        });
      }
    }
    const reply = await api.get(`${PATH}/entries`);
    expectOk(expect, reply, `GET ${PATH}/entries`);
    const { groups } = reply.body as CarEntries;
    expect(groups.map(({ seen, entries }) => [seen, entries])).toEqual([
      ['price', 3],
      [null, 6],
    ]);
  }),
];
