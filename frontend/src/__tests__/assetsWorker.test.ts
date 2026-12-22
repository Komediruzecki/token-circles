/**
 * The Worker in front of the static assets (server/assets-worker.ts), on a miss.
 *
 * `public/_headers` gives every `/assets/*` response `Cache-Control: public, max-age=31536000,
 * immutable`, and Cloudflare applies it to the asset layer's 404 as well (dev answered
 * `/assets/WidgetBoundary-C-L85IF3.css` with a 404 carrying exactly that header on 18 Dec 2026).
 * A browser that misses a file once, in a deploy window or while a build is being replaced, would
 * then keep the miss for a year: clearing Cache Storage does not touch the HTTP cache. A miss must
 * never be stored.
 */
import { describe, expect, it } from 'vitest'
import worker from '../../server/assets-worker'

const IMMUTABLE = 'public, max-age=31536000, immutable'

/** An asset layer that has only `/` (the shell) and answers anything else as Cloudflare does. */
function assets(files: Record<string, { body: string; type: string }>) {
  return {
    fetch: (request: Request): Promise<Response> => {
      const { pathname } = new URL(request.url)
      const file = files[pathname]
      if (file) {
        return Promise.resolve(
          new Response(file.body, {
            status: 200,
            headers: { 'Content-Type': file.type, 'Cache-Control': IMMUTABLE },
          })
        )
      }
      return Promise.resolve(
        new Response('', {
          status: 404,
          headers: {
            'Cache-Control': IMMUTABLE,
            'X-Content-Type-Options': 'nosniff',
          },
        })
      )
    },
  }
}

const SHELL = { '/': { body: '<!doctype html><title>app</title>', type: 'text/html' } }

describe('assets worker', () => {
  it('answers a missing hashed asset with a 404 that no cache keeps', async () => {
    const response = await worker.fetch(
      new Request('https://dev.example.test/assets/WidgetBoundary-C-L85IF3.css', {
        headers: { 'Sec-Fetch-Mode': 'no-cors', Accept: 'text/css,*/*;q=0.1' },
      }),
      { ASSETS: assets(SHELL) }
    )

    expect(response.status).toBe(404)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    // The headers the asset layer set for the path still apply.
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
  })

  it('does the same for a module chunk and for a HEAD request', async () => {
    const chunk = await worker.fetch(
      new Request('https://dev.example.test/assets/Dashboard-OLDHASH1.js', {
        headers: { 'Sec-Fetch-Mode': 'cors', Accept: '*/*' },
      }),
      { ASSETS: assets(SHELL) }
    )
    const head = await worker.fetch(
      new Request('https://dev.example.test/assets/Dashboard-OLDHASH1.js', { method: 'HEAD' }),
      { ASSETS: assets(SHELL) }
    )

    expect(chunk.status).toBe(404)
    expect(chunk.headers.get('Cache-Control')).toBe('no-store')
    expect(head.status).toBe(404)
    expect(head.headers.get('Cache-Control')).toBe('no-store')
  })

  it('keeps a miss outside /assets uncacheable too', async () => {
    const response = await worker.fetch(new Request('https://dev.example.test/email/gone-v1.png'), {
      ASSETS: assets(SHELL),
    })

    expect(response.status).toBe(404)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
  })

  it('leaves a file it has alone, immutable header and all', async () => {
    const response = await worker.fetch(
      new Request('https://dev.example.test/assets/index-abc12345.js'),
      {
        ASSETS: assets({
          ...SHELL,
          '/assets/index-abc12345.js': { body: 'export {}', type: 'text/javascript' },
        }),
      }
    )

    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe(IMMUTABLE)
  })

  it('still answers a navigation with the shell, revalidated on every load', async () => {
    const response = await worker.fetch(
      new Request('https://dev.example.test/some/route', {
        headers: { 'Sec-Fetch-Mode': 'navigate', Accept: 'text/html' },
      }),
      { ASSETS: assets(SHELL) }
    )

    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-cache')
    expect(await response.text()).toContain('<title>app</title>')
  })

  it('passes a 307 trailing-slash redirect from the asset layer straight through with Location intact', async () => {
    const redirectAssets = {
      fetch: () =>
        Promise.resolve(
          new Response(null, {
            status: 307,
            headers: { Location: '/where-it-went?source=reddit' },
          })
        ),
    }
    const response = await worker.fetch(
      new Request('https://dev.example.test/where-it-went/?source=reddit', {
        headers: { 'Sec-Fetch-Mode': 'navigate', Accept: 'text/html' },
      }),
      { ASSETS: redirectAssets }
    )

    expect(response.status).toBe(307)
    expect(response.headers.get('Location')).toBe('/where-it-went?source=reddit')
  })
})
