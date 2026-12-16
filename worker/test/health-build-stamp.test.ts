/**
 * /api/health names the build that answers: the release version and the commit the deploy stamped
 * into the bundle (src/build-stamp.ts). The deploy compares them with what it just built, so a probe
 * that reaches the previous Worker, or a deploy that never went live, cannot pass for the new one.
 *
 * vitest.config.ts defines __WORKER_VERSION__ and __WORKER_GIT_SHA__ the way the deploy's
 * `wrangler deploy --define` does, so this is the stamped build's answer.
 */
import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { TEST_BUILD_STAMP } from './helpers/build-stamp';

describe('/api/health build stamp', () => {
  it('reports the version and commit stamped at build time', async () => {
    const res = await SELF.fetch('https://example.com/api/health');
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      ok: true,
      version: TEST_BUILD_STAMP.version,
      gitSha: TEST_BUILD_STAMP.gitSha,
    });
  });
});
