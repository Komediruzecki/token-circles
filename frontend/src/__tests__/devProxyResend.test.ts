/**
 * The dev server's /api proxy sends a request once more when wrangler dev answered that it dropped
 * it before the Worker saw it (src/devProxyResend.ts), and passes every other answer on as it came.
 *
 * Run through a real vite dev server, with the proxy options vite.config.ts gives /api, in front of
 * a stand-in for wrangler that answers from a script.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer as createHttpServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'vite'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DROPPED_BY_WRANGLER,
  isDroppedByWrangler,
  resendWhatWranglerDropped,
} from '../devProxyResend'
import type { IncomingHttpHeaders, Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { ViteDevServer } from 'vite'

interface Seen {
  method: string
  url: string
  body: string
}

interface Reply {
  status: number
  headers?: Record<string, string | string[]>
  body: string
}

/** wrangler dev's answer for a request it could not deliver, stack and all. */
const DROPPED: Reply = {
  status: 500,
  headers: { 'content-type': 'text/plain;charset=UTF-8' },
  body: `${DROPPED_BY_WRANGLER}\n    at async Object.fetch (file:///worker/proxy.js:1:1)`,
}

const cleanups: (() => Promise<void> | void)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve((server.address() as AddressInfo).port)
    })
  })
}

/** A stand-in for wrangler dev: answers each request with the next reply, and keeps what it saw. */
async function upstream(replies: Reply[]): Promise<{ target: string; seen: Seen[] }> {
  const seen: Seen[] = []
  const server = createHttpServer((req, res) => {
    let body = ''
    req.on('data', (chunk: Buffer) => (body += String(chunk)))
    req.on('end', () => {
      seen.push({ method: req.method ?? '', url: req.url ?? '', body })
      const reply = replies[Math.min(seen.length - 1, replies.length - 1)]
      res.writeHead(reply.status, reply.headers ?? { 'content-type': 'application/json' })
      res.end(reply.body)
    })
  })
  const port = await listen(server)
  cleanups.push(
    () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          resolve()
        })
        server.closeAllConnections()
      })
  )
  return { target: `http://127.0.0.1:${String(port)}`, seen }
}

/** A vite dev server whose /api goes to `target` the way vite.config.ts sends it. */
async function devServer(target: string): Promise<number> {
  const root = mkdtempSync(join(tmpdir(), 'dev-proxy-resend-'))
  const server: ViteDevServer = await createServer({
    configFile: false,
    root,
    logLevel: 'silent',
    server: {
      host: '127.0.0.1',
      port: 0,
      proxy: { '/api': { target, changeOrigin: true, ...resendWhatWranglerDropped(target) } },
    },
  })
  await server.listen()
  cleanups.push(async () => {
    await server.close()
    rmSync(root, { recursive: true, force: true })
  })
  return (server.httpServer?.address() as AddressInfo).port
}

function send(
  port: number,
  method: string,
  path: string,
  body?: string
): Promise<{ status: number; headers: IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port,
        method,
        path,
        headers: body === undefined ? {} : { 'content-type': 'application/json' },
      },
      (res) => {
        let text = ''
        res.on('data', (chunk: Buffer) => (text += String(chunk)))
        res.on('end', () => {
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body: text })
        })
      }
    )
    req.on('error', reject)
    req.end(body)
  })
}

describe('the dev proxy for /api', () => {
  it('sends a write wrangler dropped once more, with the same body, and answers with that', async () => {
    const { target, seen } = await upstream([DROPPED, { status: 201, body: '{"id":7}' }])
    const port = await devServer(target)
    const answer = await send(port, 'POST', '/api/transactions?x=1', '{"amount":12.5}')
    expect(answer).toMatchObject({ status: 201, body: '{"id":7}' })
    expect(seen).toEqual([
      { method: 'POST', url: '/api/transactions?x=1', body: '{"amount":12.5}' },
      { method: 'POST', url: '/api/transactions?x=1', body: '{"amount":12.5}' },
    ])
  })

  it('resends only once: a second drop is the answer', async () => {
    const { target, seen } = await upstream([DROPPED, DROPPED, { status: 201, body: '{}' }])
    const port = await devServer(target)
    const answer = await send(port, 'PUT', '/api/settings', '{"currency":"GBP"}')
    expect(answer.status).toBe(500)
    expect(answer.body.startsWith(DROPPED_BY_WRANGLER)).toBe(true)
    expect(seen).toHaveLength(2)
  })

  it('never resends an answer the Worker gave, a 500 of its own included', async () => {
    const workerError: Reply = {
      status: 500,
      body: '{"error":"Something went wrong on our side."}',
    }
    const { target, seen } = await upstream([workerError, { status: 201, body: '{}' }])
    const port = await devServer(target)
    const answer = await send(port, 'POST', '/api/bills', '{"name":"x"}')
    expect(answer).toMatchObject({
      status: 500,
      body: '{"error":"Something went wrong on our side."}',
    })
    expect(seen).toHaveLength(1)
  })

  it('passes other answers on as they came, with their headers', async () => {
    const { target, seen } = await upstream([
      {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'set-cookie': ['a=1; Path=/', 'b=2; Path=/'],
        },
        body: '[{"id":1}]',
      },
    ])
    const port = await devServer(target)
    const answer = await send(port, 'GET', '/api/accounts')
    expect(answer).toMatchObject({ status: 200, body: '[{"id":1}]' })
    expect(answer.headers['content-type']).toBe('application/json')
    expect(answer.headers['set-cookie']).toEqual(['a=1; Path=/', 'b=2; Path=/'])
    expect(seen).toHaveLength(1)
  })
})

describe('what counts as dropped', () => {
  it('is a 500 whose body starts as wrangler words it, and nothing else', () => {
    expect(isDroppedByWrangler(500, Buffer.from(DROPPED.body))).toBe(true)
    expect(isDroppedByWrangler(502, Buffer.from(DROPPED.body))).toBe(false)
    expect(isDroppedByWrangler(500, Buffer.from(`{"error":"${DROPPED_BY_WRANGLER}"}`))).toBe(false)
    expect(isDroppedByWrangler(500, Buffer.from(''))).toBe(false)
  })
})
