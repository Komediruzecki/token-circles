/**
 * The vite dev server's /api proxy sends a request once more when `wrangler dev` dropped it before
 * the Worker saw it. Dev and test only: `server.proxy` belongs to the dev server, and no build or
 * deploy goes through it.
 *
 * wrangler dev's ProxyWorker keeps a pool of connections to the Worker, and one that sat idle for
 * about five seconds can be closing on the Worker's side just as a request is written into it.
 * wrangler retries a GET or HEAD that meets that itself (4.129.1, cloudflare/workers-sdk#15252) and
 * answers any other request with a 500 whose body starts "Error: Network connection lost.". The
 * release suite's own writes are resent on that answer (tests/release/release-fixtures.ts,
 * sendPast); the browser's went out once, and on a busy machine the race dropped dozens a run, each
 * a save that failed for nothing.
 *
 * Only that answer is resent, and only once. The Worker's own errors are JSON
 * (worker/src/error-response.ts), so an answer the Worker produced never matches. Resending is
 * safe: of 119 POSTs dropped that way on purpose, the Worker had stored none.
 */
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from 'node:http'
import type { ProxyOptions } from 'vite'

/** How wrangler dev's answer to a request it could not deliver begins. */
export const DROPPED_BY_WRANGLER = 'Error: Network connection lost.'

/** The answer wrangler dev gives for a request that never reached the Worker. */
export function isDroppedByWrangler(status: number | undefined, body: Buffer): boolean {
  if (status !== 500) return false
  return body.subarray(0, DROPPED_BY_WRANGLER.length).toString('utf8') === DROPPED_BY_WRANGLER
}

/** Headers about one hop rather than the answer. The answer goes out whole, with its length. */
const HOP_BY_HOP = new Set(['connection', 'keep-alive', 'transfer-encoding', 'content-length'])

function readAll(stream: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    stream.on('data', (chunk: Buffer) => chunks.push(chunk))
    stream.on('end', () => {
      resolve(Buffer.concat(chunks))
    })
    stream.on('error', reject)
  })
}

function answer(
  res: ServerResponse,
  status: number,
  headers: IncomingHttpHeaders,
  body: Buffer
): void {
  const out: Record<string, string | string[]> = {}
  for (const [name, value] of Object.entries(headers)) {
    if (value !== undefined && !HOP_BY_HOP.has(name)) out[name] = value
  }
  out['content-length'] = String(body.length)
  res.writeHead(status, out)
  res.end(body)
}

function failed(res: ServerResponse): void {
  if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' })
  res.end('The dev proxy could not reach the Worker.')
}

/** The same request again, to `target`, with the body it had: whatever comes back is final. */
function resend(target: string, req: IncomingMessage, body: Buffer, res: ServerResponse): void {
  const url = new URL(req.url ?? '/', target)
  const headers: IncomingHttpHeaders = { ...req.headers, host: url.host }
  delete headers['transfer-encoding']
  headers['content-length'] = String(body.length)
  const send = url.protocol === 'https:' ? httpsRequest : httpRequest
  const again = send(url, { method: req.method, headers }, (second) => {
    readAll(second).then(
      (secondBody) => {
        answer(res, second.statusCode ?? 502, second.headers, secondBody)
      },
      () => {
        failed(res)
      }
    )
  })
  again.on('error', () => {
    failed(res)
  })
  again.end(body)
}

/**
 * Proxy options for /api that resend a request wrangler dev dropped. The proxy hands every answer
 * over (`selfHandleResponse`), so this passes on each one itself, as it came.
 */
export function resendWhatWranglerDropped(
  target: string
): Pick<ProxyOptions, 'selfHandleResponse' | 'configure'> {
  const bodies = new WeakMap<IncomingMessage, Buffer[]>()
  return {
    selfHandleResponse: true,
    configure: (proxy) => {
      // Emitted before the request's body is piped on, so every chunk of it is kept here too.
      proxy.on('proxyReq', (_proxyReq, req) => {
        const chunks: Buffer[] = []
        bodies.set(req, chunks)
        req.on('data', (chunk: Buffer) => chunks.push(chunk))
      })
      proxy.on('proxyRes', (proxyRes, req, res) => {
        readAll(proxyRes).then(
          (body) => {
            if (isDroppedByWrangler(proxyRes.statusCode, body)) {
              resend(target, req, Buffer.concat(bodies.get(req) ?? []), res)
              return
            }
            answer(res, proxyRes.statusCode ?? 502, proxyRes.headers, body)
          },
          () => {
            failed(res)
          }
        )
      })
    },
  }
}
