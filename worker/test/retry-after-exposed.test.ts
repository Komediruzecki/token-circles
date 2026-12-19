/**
 * Retry-After and X-Backup-Skipped-Receipts reach the app across origins.
 *
 * The app runs on its own origin and the API on a sibling one (api.<domain>), so the browser shows
 * the app only the response headers CORS lets it see, and Retry-After is not one of the few it shows
 * unasked. Without it, a 429 from the Worker's own limits (ratelimit.ts) told the app to wait
 * without saying how long, and the boot screen could only guess (frontend/src/components/
 * OrbitSpinner.tsx counts the wait down and tries again by itself when it ends). And the full
 * backup's X-Backup-Skipped-Receipts, which says how many receipt files it had to leave out, never
 * reached Settings' "Backup saved, without N receipt files" warning (routes/exports.ts).
 */
import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

const exposed = (res: Response) =>
  (res.headers.get('Access-Control-Expose-Headers') ?? '')
    .toLowerCase()
    .split(',')
    .map((name) => name.trim());

describe('the headers the app reads, across origins', () => {
  it('is exposed to the app on an answer from the app origin', async () => {
    const res = await SELF.fetch('https://example.com/api/health', {
      headers: { Origin: 'http://localhost:3800' },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:3800');
    expect(exposed(res)).toContain('retry-after');
    expect(exposed(res)).toContain('x-backup-skipped-receipts');
  });
});
