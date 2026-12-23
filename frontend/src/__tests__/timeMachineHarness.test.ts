/**
 * The time machine's harness (tests/time-machine/harness.ts), against stand-ins for the Worker and
 * the mailbox. Its frame is data back: a move puts the account's own instants into the past, and
 * the daily job runs at the real now. A job fired at a moved time as well would count the days
 * twice, so the one thing `fire` sends besides the cron is the clock's own now.
 *
 * node:http rather than fetch, as in mailbox.test.ts: this suite runs under jsdom.
 */
import { createServer } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { localD1 } from '../../tests/local-d1'
import { linksOf, timeMachine } from '../../tests/time-machine/harness'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'

const servers: Server[] = []

afterEach(async () => {
  for (const s of servers.splice(0)) {
    await new Promise<void>((done) => {
      s.close(() => {
        done()
      })
      s.closeAllConnections()
    })
  }
})

/** A server on a free port that answers `answer` and records each request's URL. */
async function standIn(
  answer: (url: URL, sent: string) => { status: number; body: string }
): Promise<{ base: string; seen: URL[] }> {
  const seen: URL[] = []
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    seen.push(url)
    let sent = ''
    req.on('data', (chunk: Buffer) => {
      sent += chunk.toString()
    })
    req.on('end', () => {
      const { status, body } = answer(url, sent)
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(body)
    })
  })
  servers.push(server)
  await new Promise<void>((done) => {
    server.listen(0, '127.0.0.1', () => {
      done()
    })
  })
  return { base: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`, seen }
}

describe('the time machine harness', () => {
  it("fires the daily job on its cron at the clock's own now, never at a moved time", async () => {
    const worker = await standIn(() => ({ status: 200, body: 'Ran scheduled event' }))
    const clock = 1_800_000_000_000
    const machine = timeMachine({
      apiBase: worker.base,
      mailBase: worker.base,
      now: () => clock,
    })
    await machine.fire()
    expect(worker.seen).toHaveLength(1)
    const [url] = worker.seen
    expect(url.pathname).toBe('/cdn-cgi/handler/scheduled')
    expect(url.searchParams.get('cron')).toBe('30 * * * *')
    expect(url.searchParams.get('time')).toBe(String(clock))
    expect([...url.searchParams.keys()].sort()).toEqual(['cron', 'time'])
  })

  it('says so when the daily job fails', async () => {
    const worker = await standIn(() => ({ status: 500, body: 'scheduled handler threw' }))
    const machine = timeMachine({ apiBase: worker.base, mailBase: worker.base })
    await expect(machine.fire()).rejects.toThrow(/answered 500/)
  })

  it('waits for a mail that came after the one it was given, and reads its links', async () => {
    const list = [
      { id: '2026-11-03T08-00-00-000Z-00000001', to: 'a@example.test', subject: 'Day two' },
      { id: '2026-11-03T08-00-01-000Z-00000002', to: 'a@example.test', subject: 'Day two' },
    ]
    const mailbox = await standIn((url) => {
      if (url.pathname === '/mails') return { status: 200, body: JSON.stringify(list) }
      const id = url.pathname.slice('/mails/'.length)
      const html = `<a href="http://localhost:3840/#import">Import</a> <a href="http://x.test/?a=1&amp;b=${id}">Stop</a> <a href="http://localhost:3840/#import">Again</a>`
      return { status: 200, body: JSON.stringify({ ...list.find((m) => m.id === id), html }) }
    })
    const machine = timeMachine({ apiBase: mailbox.base, mailBase: mailbox.base })
    const mail = await machine.waitForMail('a@example.test', 'Day two', { after: list[0].id })
    expect(mail.id).toBe(list[1].id)
    expect(linksOf(mail)).toEqual([
      'http://localhost:3840/#import',
      `http://x.test/?a=1&b=${list[1].id}`,
    ])
    expect(mailbox.seen.find((u) => u.pathname === '/mails')?.searchParams.get('to')).toBe(
      'a@example.test'
    )
    await expect(
      machine.waitForMail('a@example.test', 'Day two', { after: list[1].id, timeoutMs: 300 })
    ).rejects.toThrow(/no mail "Day two"/)
    expect(() => machine.mail('../../etc/passwd')).toThrow(/not a mail id/)
  })

  /** The local explorer's answer to one SELECT. */
  const rowsAnswer = (row: Record<string, unknown>) => ({
    status: 200,
    body: JSON.stringify({
      success: true,
      result: [{ results: { columns: Object.keys(row), rows: [Object.values(row)] } }],
    }),
  })
  const DAY = 86_400_000
  const CLOCK = Date.UTC(2026, 10, 3, 12)
  const instant = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ')

  it("moves an account in one request, through the Worker's own door to its database", async () => {
    const asked: string[] = []
    const row = { id: 7, email: 'a@example.test', time_zone: null, day_zero: instant(CLOCK) }
    const worker = await standIn((_, sent) => {
      asked.push((JSON.parse(sent) as { sql: string }).sql)
      return rowsAnswer(row)
    })
    const machine = timeMachine({ apiBase: worker.base, mailBase: worker.base, now: () => CLOCK })
    const { moved } = await machine.moveTo('a@example.test', 2)

    expect(moved).toBe((2 * DAY) / 1000)
    const updates = asked.filter((q) => q.includes('UPDATE '))
    expect(updates, 'one call, so all of it lands or none').toHaveLength(1)
    expect(updates[0].split(';\n').length).toBeGreaterThan(1)
    expect(new Set(worker.seen.map((u) => u.pathname))).toEqual(
      new Set(['/cdn-cgi/local/explorer/api/d1/database/local/raw'])
    )
  })

  it('names the Worker that is not running', async () => {
    const worker = await standIn(() => ({ status: 200, body: '' }))
    const server = servers.pop()!
    await new Promise<void>((done) => {
      server.close(() => {
        done()
      })
    })
    const machine = timeMachine({ apiBase: worker.base, mailBase: worker.base })
    await expect(machine.state('a@example.test')).rejects.toThrow(
      `no local Worker answers at ${worker.base}`
    )
  })

  it('says what the database answered when it refuses a statement', async () => {
    const worker = await standIn(() => ({
      status: 400,
      body: JSON.stringify({ success: false, errors: [{ message: 'no such table: nowhere' }] }),
    }))
    const machine = timeMachine({ apiBase: worker.base, mailBase: worker.base })
    await expect(machine.state('a@example.test')).rejects.toThrow(/no such table: nowhere/)
  })
})

describe("a spec's own statements (tests/local-d1.ts)", () => {
  const DROPPED = {
    status: 500,
    body: 'Error: Network connection lost.\n    at async Object.fetch (entry.worker.js:5204:22)',
  }
  const ONE_ROW = {
    status: 200,
    body: JSON.stringify({
      success: true,
      result: [{ results: { columns: ['id', 'name'], rows: [[3, 'Checking']] } }],
    }),
  }

  it('sends a call again when the connection to the Worker was lost', async () => {
    const answers = [DROPPED, DROPPED, ONE_ROW]
    const worker = await standIn(() => answers.shift()!)
    const { sqlRows } = localD1(worker.base)
    expect(await sqlRows('SELECT id, name FROM accounts')).toEqual([{ id: 3, name: 'Checking' }])
    expect(worker.seen).toHaveLength(3)
  })

  it('gives up after three lost connections', async () => {
    const worker = await standIn(() => DROPPED)
    await expect(localD1(worker.base).sql('UPDATE users SET name = NULL')).rejects.toThrow(
      /Network connection lost/
    )
    expect(worker.seen).toHaveLength(3)
  })

  it('never sends an insert twice: the lost one may have run', async () => {
    const worker = await standIn(() => DROPPED)
    await expect(
      localD1(worker.base).sql("INSERT INTO accounts (name) VALUES ('Checking')")
    ).rejects.toThrow(/Network connection lost/)
    expect(worker.seen).toHaveLength(1)
  })

  it('does not send a refused statement again', async () => {
    const worker = await standIn(() => ({
      status: 500,
      body: JSON.stringify({ success: false, errors: [{ message: 'no such column: colour' }] }),
    }))
    await expect(localD1(worker.base).sql('SELECT colour FROM users')).rejects.toThrow(
      /no such column: colour/
    )
    expect(worker.seen).toHaveLength(1)
  })
})
