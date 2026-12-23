/**
 * The dev server's second address, the API's (src/devApiAddress.ts): it answers the API alone, a
 * page on the app's address gets the Worker's own cross-origin answer there, and the app's address
 * answers a page's /api request 404, as on a deployed site.
 *
 * Run through a real vite dev server set up as vite.config.ts sets it up, in front of a stand-in
 * for the Worker.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer as createHttpServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'vite'
import { afterEach, describe, expect, it } from 'vitest'
import { apiAddressPlugin, sentToThePage } from '../devApiAddress'
import { resendWhatWranglerDropped } from '../devProxyResend'
import type { IncomingHttpHeaders, IncomingMessage, OutgoingHttpHeaders, Server } from 'node:http'
import type { AddressInfo } from 'node:net'

const cleanups: (() => Promise<void> | void)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

const portOf = (server: Server) => (server.address() as AddressInfo).port

const listen = (server: Server) =>
  new Promise<number>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve(portOf(server))
    })
  })

const close = (server: Server) =>
  new Promise<void>((resolve) => {
    server.close(() => {
      resolve()
    })
    server.closeAllConnections()
  })

/** A port nothing listens on now. */
async function freePort(): Promise<number> {
  const server = createHttpServer()
  const port = await listen(server)
  await close(server)
  return port
}

/** A stand-in for the Worker: it names the app in its cross-origin headers, and says what it saw. */
async function worker(app: string): Promise<string> {
  const server = createHttpServer((req, res) => {
    res.writeHead(req.method === 'OPTIONS' ? 204 : 200, {
      'access-control-allow-origin': app,
      'access-control-allow-credentials': 'true',
      'access-control-expose-headers': 'Retry-After',
      'content-type': 'application/json',
    })
    res.end(req.method === 'OPTIONS' ? undefined : JSON.stringify({ url: req.url }))
  })
  const port = await listen(server)
  cleanups.push(() => close(server))
  return `http://127.0.0.1:${String(port)}`
}

/** The dev server with the app on one port and the API on another. */
async function devServer(): Promise<{ app: number; api: number }> {
  const [app, api] = [await freePort(), await freePort()]
  const target = await worker(`http://localhost:${String(app)}`)
  const apiUrl = `http://localhost:${String(api)}`
  const root = mkdtempSync(join(tmpdir(), 'dev-api-address-'))
  writeFileSync(join(root, 'index.html'), '<title>The app</title>')
  const server = await createServer({
    configFile: false,
    root,
    logLevel: 'silent',
    plugins: [apiAddressPlugin(api)],
    server: {
      host: '127.0.0.1',
      port: app,
      strictPort: true,
      cors: false,
      proxy: {
        '/api': {
          target,
          changeOrigin: true,
          ...resendWhatWranglerDropped(target),
          bypass: (req) => (sentToThePage(req, apiUrl) ? false : undefined),
        },
      },
    },
  })
  await server.listen()
  cleanups.push(async () => {
    await server.close()
    rmSync(root, { recursive: true, force: true })
  })
  return { app, api }
}

function send(
  port: number,
  path: string,
  headers: OutgoingHttpHeaders = {},
  method = 'GET'
): Promise<{ status: number; headers: IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const to = { host: '127.0.0.1', port, method, path }
    const host = `localhost:${String(port)}`
    const req = request({ ...to, headers: { host, ...headers } }, (res: IncomingMessage) => {
      let body = ''
      res.on('data', (chunk: Buffer) => (body += String(chunk)))
      res.on('end', () => {
        resolve({ status: res.statusCode ?? 0, headers: res.headers, body })
      })
    })
    req.on('error', reject)
    req.end()
  })
}

/** What a browser adds to a page's own request. */
const FROM_A_PAGE = { 'sec-fetch-mode': 'cors' }

describe("the API's own address in the dev server", () => {
  it("answers a page on the app's address as the Worker does, preflight included", async () => {
    const { app, api } = await devServer()
    const origin = `http://localhost:${String(app)}`

    const read = await send(api, '/api/profiles?counts=0', { ...FROM_A_PAGE, origin })
    expect(read).toMatchObject({ status: 200, body: '{"url":"/api/profiles?counts=0"}' })
    expect(read.headers['access-control-expose-headers']).toBe('Retry-After')

    const preflight = await send(
      api,
      '/api/profiles',
      { ...FROM_A_PAGE, origin, 'access-control-request-method': 'PUT' },
      'OPTIONS'
    )
    expect(preflight.status).toBe(204)
    expect(preflight.headers).toMatchObject({
      'access-control-allow-origin': origin,
      'access-control-allow-credentials': 'true',
    })
  })

  it("serves none of the app's own files", async () => {
    const { app, api } = await devServer()
    expect((await send(app, '/')).body).toContain('The app')
    expect(await send(api, '/')).toMatchObject({ status: 404, body: 'Only the API is here.' })
  })

  it("answers a page's /api request to the app's address 404, and a spec's own as before", async () => {
    const { app } = await devServer()
    expect((await send(app, '/api/import', FROM_A_PAGE)).status).toBe(404)
    expect((await send(app, '/api/import')).status).toBe(200)
  })
})
