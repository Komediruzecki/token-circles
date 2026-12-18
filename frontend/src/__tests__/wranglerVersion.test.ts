/**
 * The wrangler the repo pins: new enough that `wrangler dev` survives a failed request, and the
 * same version in both deploys.
 *
 * WHY THIS GUARD EXISTS. Up to 4.129.0, `wrangler dev` exited when one proxied request failed: a
 * client hanging up mid-upload was enough. Under the release suite it died 15 times in 9.5
 * minutes, every cloud case caught in a restart failed on a 502, and the e2e harness grew a
 * supervisor to bring it back. 4.129.1 keeps serving (cloudflare/workers-sdk#15252). A downgrade
 * below it brings the crash back, and this test fails first.
 *
 * The frontend deploy runs wrangler through `npx wrangler@<version>`, and its comment promises the
 * same CLI as worker/package.json. A bump that moves one and not the other fails here too.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(import.meta.dirname, '..', '..', '..')
const FIRST_SURVIVING = '4.129.1'

function workerWrangler(): string {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'worker', 'package.json'), 'utf8')) as {
    devDependencies?: Record<string, string>
  }
  return pkg.devDependencies?.wrangler ?? ''
}

/** -1, 0 or 1, comparing two plain x.y.z versions. */
function compareVersions(a: string, b: string): number {
  const [pa, pb] = [a, b].map((v) => v.split('.').map(Number))
  for (let i = 0; i < 3; i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (diff !== 0) return Math.sign(diff)
  }
  return 0
}

describe('the pinned wrangler', () => {
  it('is an exact version, so CI and the deploys run the one that was tested', () => {
    expect(workerWrangler()).toMatch(/^\d+\.\d+\.\d+$/)
  })

  it(`is at least ${FIRST_SURVIVING}, whose dev server outlives a failed request`, () => {
    expect(compareVersions(workerWrangler(), FIRST_SURVIVING)).toBeGreaterThanOrEqual(0)
  })

  it('is the version the frontend deploy runs', () => {
    const workflow = readFileSync(join(ROOT, '.github', 'workflows', 'deploy-frontend.yml'), 'utf8')
    const pins = [...workflow.matchAll(/wrangler@(\d+\.\d+\.\d+)/g)].map((m) => m[1])
    expect(pins.length).toBeGreaterThan(0)
    expect(new Set(pins)).toEqual(new Set([workerWrangler()]))
  })
})
