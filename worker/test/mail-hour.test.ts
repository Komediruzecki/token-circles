/**
 * The mail hour (src/mailHour.ts): every person-facing mail goes in the 09:00 hour of the person's
 * clock, from an hourly trigger at a minute past every UTC hour. Every local day has to have
 * exactly one run in that hour: none would skip the day's mail, two would ask the dedup key to
 * hold the second back. This walks every hour of 2027 for zones that test it: offsets on :30 and
 * :45, the two ends of the date line, clocks that change at midnight, by half an hour, or twice a
 * year in Ramadan. (Every zone this runtime knows was walked once, for all four minutes, when the
 * triggers were set: none had a day with no run or two.)
 *
 * And the triggers: the daily job stays at 08:00 UTC alone, and nothing hourly does its work.
 */
import { describe, expect, it } from 'vitest';
import { calendarDateIn } from '../../shared/calendarDate';
import { addDays } from '../../shared/calendarMonths';
import {
  BILLS_CRON,
  BUDGET_CRON,
  DAILY_CRON,
  MAIL_HOUR,
  REPORT_CRON,
  inMailHour,
  zoneOfStored,
} from '../src/mailHour';
import { WEEK_ONE_CRON } from '../src/weekOne';
import { MAIL_TRIGGERS } from './helpers/mail-clock';
import { wrangler } from './helpers/wrangler-config';

const HOUR = 3_600_000;

const ZONES = [
  'UTC',
  'Europe/Zagreb',
  'America/Anchorage',
  'Asia/Kolkata',
  'Asia/Kathmandu',
  'Pacific/Kiritimati',
  'Pacific/Pago_Pago',
  'Pacific/Chatham',
  'Australia/Lord_Howe',
  'Australia/Eucla',
  'Pacific/Marquesas',
  'America/St_Johns',
  'Asia/Tehran',
  'America/Havana',
  'America/Santiago',
  'Africa/Casablanca',
  'Africa/Cairo',
  'Asia/Beirut',
  'America/Nuuk',
];

describe('the mail hour', () => {
  it('is 09:00 to 09:59', () => {
    expect(MAIL_HOUR).toBe(9);
    expect(inMailHour('Asia/Kathmandu', new Date('2027-03-09T03:15:00Z'))).toBe(true); // 09:00
    expect(inMailHour('Asia/Kathmandu', new Date('2027-03-09T04:14:59Z'))).toBe(true); // 09:59
    expect(inMailHour('Asia/Kathmandu', new Date('2027-03-09T04:15:00Z'))).toBe(false); // 10:00
    expect(inMailHour('Asia/Kathmandu', new Date('2027-03-09T03:14:59Z'))).toBe(false); // 08:59
  });

  it('reads no zone and an unknown one as UTC', () => {
    expect(zoneOfStored(null)).toBe('UTC');
    expect(zoneOfStored('+02:00')).toBe('UTC');
    expect(zoneOfStored('Not/A_Zone')).toBe('UTC');
    expect(zoneOfStored('Asia/Kolkata')).toBe('Asia/Kolkata');
  });

  it('has exactly one run on every local day of 2027, on every trigger, in every zone here', () => {
    const problems: string[] = [];
    const start = Date.parse('2026-12-31T00:00:00Z');
    const end = Date.parse('2028-01-02T00:00:00Z');
    for (const zone of ZONES) {
      for (const { minute } of Object.values(MAIL_TRIGGERS)) {
        const runs = new Map<string, number>();
        for (let at = start + minute * 60_000; at < end; at += HOUR) {
          const instant = new Date(at);
          if (!inMailHour(zone, instant)) continue;
          const date = calendarDateIn(zone, instant);
          runs.set(date, (runs.get(date) ?? 0) + 1);
        }
        for (let date = '2027-01-01'; date < '2028-01-01'; date = addDays(date, 1)) {
          if (runs.get(date) !== 1)
            problems.push(`${zone} :${minute} ${date} ${runs.get(date) ?? 0}`);
        }
      }
    }
    expect(problems).toEqual([]);
    // About 670,000 reads of a zone's clock: 4 s here, so a CI runner short of CPU gets room.
  }, 60_000);
});

describe('the triggers', () => {
  it('are one hourly trigger per mail, at its own minute, and the daily job', () => {
    expect(MAIL_TRIGGERS.bills.cron).toBe(BILLS_CRON);
    expect(MAIL_TRIGGERS.budget.cron).toBe(BUDGET_CRON);
    expect(MAIL_TRIGGERS.weekOne.cron).toBe(WEEK_ONE_CRON);
    expect(MAIL_TRIGGERS.report.cron).toBe(REPORT_CRON);
    for (const { cron, minute } of Object.values(MAIL_TRIGGERS)) {
      expect(cron).toBe(`${minute} * * * *`);
    }
    expect(DAILY_CRON).toBe('0 8 * * *');
  });

  it('are declared for dev and for prod, and nothing else is', () => {
    const config = wrangler();
    for (const name of ['dev', 'prod']) {
      expect([...(config.env[name]?.triggers?.crons ?? [])].sort(), name).toEqual(
        [DAILY_CRON, BILLS_CRON, BUDGET_CRON, WEEK_ONE_CRON, REPORT_CRON].sort()
      );
    }
  });
});
