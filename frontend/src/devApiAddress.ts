/**
 * The API on an address of its own in the dev server, as on the live sites, where the app is on one
 * address and the API on another. Dev and test only: no build or deploy goes through it.
 *
 * The browser suite runs this way (playwright.config.ts). With both on one address, a request the
 * app sent to its own page reached the Worker all the same: "Restore backup" passed every test
 * while it answered 404 on every deployed build. Two addresses also put the Worker's own
 * cross-origin answers under test: the preflight, the credentials, the headers a page may read.
 *
 * The second address is this server's too, not wrangler dev's, for its /api proxy: that sends a
 * request once more when wrangler dropped it before the Worker saw it (devProxyResend.ts).
 */
import { createServer } from 'node:http'
import type { IncomingMessage } from 'node:http'
import type { Plugin } from 'vite'

/** What the Worker answers. The app's own files are not served from the API's address. */
const OF_THE_API = /^\/(?:api|mcp)(?:[/?]|$)/

export function apiAddressPlugin(port: number): Plugin {
  return {
    name: 'api-on-its-own-address',
    apply: 'serve',
    configureServer(server) {
      const api = createServer((req, res) => {
        if (OF_THE_API.test(req.url ?? '')) {
          server.middlewares(req, res)
          return
        }
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
        res.end('Only the API is here.')
      })
      api.on('error', (error) => {
        server.config.logger.error(`The API's own address: ${error.message}`)
        process.exit(1)
      })
      api.listen(port, '127.0.0.1')
      server.httpServer?.once('close', () => {
        api.close()
      })
    },
  }
}

/**
 * Whether the page's own address answers this /api request 404, as a deployed site's does: a
 * request a page sent there (a browser marks those with Sec-Fetch-Mode) while the API has an
 * address of its own (`apiUrl`). A spec's own requests carry no such mark, and pass.
 */
export function sentToThePage(req: IncomingMessage, apiUrl: string | undefined): boolean {
  if (!apiUrl || !req.headers['sec-fetch-mode']) return false
  return req.headers.host !== new URL(apiUrl).host
}
