/**
 * The Worker's scheduled handler, fired as Cloudflare fires it: for one cron, as the event
 * scheduled for one instant, with the fake clock moved to that instant first. `fireHours` walks
 * the hourly mail triggers (wrangler.jsonc triggers.crons) hour by hour, in the order they fire.
 */
import {
  createExecutionContext,
  createScheduledController,
  env,
  waitOnExecutionContext,
} from 'cloudflare:test';
import { vi } from 'vitest';
import worker, { type Env } from '../../src/index';
import { calendarDateIn } from '../../../shared/calendarDate';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/**
 * The hourly mail triggers and the minute past each UTC hour they fire on. Written out here, not
 * imported, so a test that fires them also runs against a Worker that has none of them.
 */
export const MAIL_TRIGGERS = {
  bills: { cron: '10 * * * *', minute: 10 },
  budget: { cron: '20 * * * *', minute: 20 },
  weekOne: { cron: '30 * * * *', minute: 30 },
  report: { cron: '40 * * * *', minute: 40 },
} as const;

export type MailTrigger = keyof typeof MAIL_TRIGGERS;

/** Fire `cron` as the event scheduled for `at` (epoch ms), with the clock at `now`. */
export async function fireScheduled(cron: string, at: number, now: number = at): Promise<void> {
  vi.setSystemTime(now);
  const ctx = createExecutionContext();
  await worker.scheduled(
    createScheduledController({ cron, scheduledTime: at }),
    env as unknown as Env,
    ctx
  );
  await waitOnExecutionContext(ctx);
}

/**
 * Fire `triggers` at their minute of every UTC hour from `from` (an hour's start, inclusive) to
 * `to` (exclusive), in time order. `late` runs each invocation that many ms after its event's
 * scheduled time.
 */
export async function fireHours(
  from: string,
  to: string,
  triggers: readonly MailTrigger[] = ['bills', 'budget', 'weekOne', 'report'],
  late = 0
): Promise<void> {
  const ordered = [...triggers].sort((a, b) => MAIL_TRIGGERS[a].minute - MAIL_TRIGGERS[b].minute);
  for (let hour = Date.parse(from); hour < Date.parse(to); hour += HOUR) {
    for (const name of ordered) {
      const at = hour + MAIL_TRIGGERS[name].minute * MINUTE;
      await fireScheduled(MAIL_TRIGGERS[name].cron, at, at + late);
    }
  }
}

/**
 * Today's bills run on UTC's clock, the clock of a person whose app never sent a zone: 09:10 UTC
 * on UTC's date, as an instant.
 */
export const billsRunToday = (): Date => new Date(`${calendarDateIn('UTC')}T09:10:00Z`);
