import { CAR_COSTS_MESSAGES as M, emptyCarPlan } from '../../carCosts/plan';
import { SETTINGS_MESSAGES } from '../../settingsSchema';
import { addCalendarMonths } from '../../calendarMonths';
import { personDay } from '../helpers';
import { expectOk, scenario } from '../types';
import type { ContractApi, Expect, Json } from '../types';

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
];
