/**
 * The local D1 a `wrangler dev` Worker serves from, asked through wrangler's own local explorer:
 * the statements run inside the Worker's process. A second process on the same file (`wrangler d1
 * execute --local`, or SQLite itself) takes two seconds a statement, and its lock fails whatever
 * the Worker is writing at that moment: "database is locked", a 500 in some other spec.
 *
 * Shared by tests/db.ts and the time machine (time-machine/harness.ts). It needs nothing from
 * Playwright, and node:http rather than fetch, so it runs under plain Node and jsdom as well.
 */
import { request } from 'node:http'

/** The database at the top of worker/wrangler.jsonc, `database_id: "local"`, in the explorer. */
const RAW_PATH = '/cdn-cgi/local/explorer/api/d1/database/local/raw'

/** What wrangler answers when its proxy lost its connection to the Worker. */
const DROPPED = 'Network connection lost'
const ATTEMPTS = 3

interface RawAnswer {
  success: boolean
  result?: { results: { columns: string[]; rows: unknown[][] } }[] | null
}

/** Run one or more statements, separated by semicolons. */
export type RunSql = (command: string) => Promise<void>
/** Run a SELECT and return its rows; of several statements, the last one's. */
export type ReadRows = <T>(command: string) => Promise<T[]>

function post(url: string, body: string): Promise<{ status: number; text: string }> {
  return new Promise((done, fail) => {
    const req = request(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        timeout: 60_000,
        agent: false,
      },
      (res) => {
        let text = ''
        res.setEncoding('utf8')
        res.on('data', (chunk: string) => {
          text += chunk
        })
        res.on('end', () => {
          done({ status: res.statusCode ?? 0, text })
        })
      }
    )
    req.on('timeout', () => {
      req.destroy(new Error('no answer in 60 s'))
    })
    req.on('error', fail)
    req.end(body)
  })
}

/**
 * The database of the Worker at `apiBase`. The statements of one call land together or not at all.
 *
 * wrangler's proxy keeps connections to the Worker open, and the Worker closes one after five idle
 * seconds. A request written to it at that moment is answered 500, and wrangler sends only a GET
 * again. So a call that lost its connection is sent again here, unless it inserts: it may have run.
 */
export function localD1(apiBase: string): { sql: RunSql; sqlRows: ReadRows } {
  async function run(command: string): Promise<RawAnswer> {
    const inserts = /\binsert\b/i.test(command)
    for (let attempt = 1; ; attempt++) {
      const { status, text } = await post(
        `${apiBase}${RAW_PATH}`,
        JSON.stringify({ sql: command })
      ).catch((e: unknown) => {
        throw new Error(`no local Worker answers at ${apiBase}: ${(e as Error).message}`)
      })
      let answer: RawAnswer | null = null
      try {
        answer = JSON.parse(text) as RawAnswer
      } catch {
        // Said below, with what came back instead.
      }
      if (status === 200 && answer?.success) return answer
      if (status === 500 && text.includes(DROPPED) && !inserts && attempt < ATTEMPTS) continue
      throw new Error(`the local D1 answered ${String(status)}: ${text.slice(0, 400)}`)
    }
  }

  return {
    sql: async (command) => {
      await run(command)
    },
    sqlRows: async <T>(command: string) => {
      const results = (await run(command)).result?.[0]?.results
      const { columns, rows } = results ?? { columns: [], rows: [] }
      return rows.map((row) => Object.fromEntries(columns.map((name, at) => [name, row[at]])) as T)
    },
  }
}
