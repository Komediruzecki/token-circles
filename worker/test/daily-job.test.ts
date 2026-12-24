/**
 * The daily job, 08:00 UTC: the sweeps and the sheet syncs, side by side. Each is waited for on its
 * own, so one that fails never leaves the Worker free to be stopped with the others halfway.
 */
import { createScheduledController, env } from 'cloudflare:test';
import { expect, it } from 'vitest';
import worker, { type Env } from '../src/index';
import { DAILY_CRON } from '../src/mailHour';
import { dbThatRefuses, dbWithStep } from './helpers/racing-db';

it('waits for every sweep, also when the first to finish fails', async () => {
  let finished = false;
  const refusing = dbThatRefuses(env.DB, /DELETE FROM rate_limits/, 1);
  const slow = dbWithStep(refusing.db, /DELETE FROM household_invites/, async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
    finished = true;
  });
  const waited: Promise<unknown>[] = [];
  const ctx = {
    waitUntil: (job: Promise<unknown>) => void waited.push(job),
    passThroughOnException: () => undefined,
  } as unknown as ExecutionContext;

  await worker.scheduled(
    createScheduledController({ cron: DAILY_CRON, scheduledTime: Date.now() }),
    { ...env, DB: slow.db } as unknown as Env,
    ctx
  );
  const jobs = await Promise.allSettled(waited);

  expect(jobs.filter((job) => job.status === 'rejected')).toHaveLength(1);
  expect(finished).toBe(true);
});
