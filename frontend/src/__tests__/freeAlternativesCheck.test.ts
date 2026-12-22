/**
 * The monthly look at the free alternatives' links and projects
 * (scripts/check-free-alternatives.mjs, .github/workflows/free-alternatives.yml): what counts as
 * gone and what does not, one issue at most, and no more rights than that needs. Nothing here
 * reaches the network: every answer is made up.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import {
  AUTHOR,
  checkIndex,
  code,
  dueOf,
  issueBody,
  issuePlan,
  keepIssue,
  licenceChanged,
  MARKER,
  verdictOf,
} from '../../../scripts/check-free-alternatives.mjs'
import index from '../../../shared/freeAlternatives.json'
import type { CheckedIndex, Found, PageAnswer } from '../../../scripts/check-free-alternatives.mjs'

const ROOT = join(import.meta.dirname, '..', '..', '..')
const TODAY = '2027-03-02'

type Tool = CheckedIndex['tools'][string]

const tool = (name: string, more: Partial<Tool> = {}): Tool => ({
  name,
  link: `https://${name.toLowerCase()}.example/`,
  checkedOn: '2027-01-05',
  ...more,
})
const indexOf = (...tools: Tool[]): CheckedIndex => ({
  tools: Object.fromEntries(tools.map((t) => [t.name.toLowerCase(), t])),
  entries: [{ id: 'sample', checkedOn: '2027-01-05' }],
})

/** The outside, answering from a table; an address not in it is fine. */
function outside(pages: Record<string, PageAnswer[]> = {}, projects: Record<string, unknown> = {}) {
  const asked: string[] = []
  return {
    asked,
    io: {
      ask: (url: string) => {
        asked.push(url)
        const answers = pages[url]
        const answer = answers && (answers.length > 1 ? answers.shift() : answers[0])
        return Promise.resolve(answer ?? { status: 200, finalUrl: url })
      },
      wait: () => Promise.resolve(),
      gh: (path: string) => projects[path] ?? null,
      fetchJson: (url: string) => Promise.resolve(projects[url] ?? null),
    },
  }
}

describe('what an answer means', () => {
  const url = 'https://sample.example/download'
  it.each([
    ['the page', { status: 200, finalUrl: url }, 'fine'],
    [
      'the page with www',
      { status: 200, finalUrl: 'https://www.sample.example/en/download' },
      'fine',
    ],
    ['no such page', { status: 404, finalUrl: url }, 'gone'],
    ['gone for good', { status: 410, finalUrl: url }, 'gone'],
    ['no such site', { error: 'ENOTFOUND' }, 'gone'],
    ['another site', { status: 200, finalUrl: 'https://buyer.example/download' }, 'moved'],
    ['the front page instead', { status: 200, finalUrl: 'https://sample.example/' }, 'moved'],
    ['not for GitHub', { status: 403, finalUrl: url }, 'refused'],
    ['too many requests', { status: 429, finalUrl: url }, 'refused'],
    ['a server in trouble', { status: 503, finalUrl: url }, 'refused'],
    ['no answer in time', { error: 'TimeoutError' }, 'refused'],
    ['a connection cut', { error: 'ECONNRESET' }, 'refused'],
  ])('%s', (_what, answer: PageAnswer, verdict) => {
    expect(verdictOf(url, answer)).toBe(verdict)
  })
})

describe('the check', () => {
  it('says nothing about a site that turns it away', async () => {
    const { io } = outside({ 'https://shy.example/': [{ status: 403 }] })
    const found = await checkIndex(indexOf(tool('Shy')), TODAY, io)
    expect(issuePlan([], found)).toEqual({ do: 'nothing' })
    expect(found.refused).toEqual([{ url: 'https://shy.example/', why: 403 }])
  })

  it('asks a second time before it calls a page gone', async () => {
    const back = outside({ 'https://blink.example/': [{ status: 404 }, { status: 200 }] })
    expect((await checkIndex(indexOf(tool('Blink')), TODAY, back.io)).gone).toEqual([])
    const gone = outside({ 'https://blink.example/': [{ status: 404 }] })
    const found = await checkIndex(indexOf(tool('Blink')), TODAY, gone.io)
    expect(found.gone).toEqual([{ url: 'https://blink.example/', names: ['Blink'] }])
    expect(gone.asked).toHaveLength(2)
  })

  it('finds a project that is archived, renamed, relicensed or gone, on GitHub', async () => {
    const at = (name: string, more = {}) =>
      tool(name, { source: `https://github.com/sample/${name}`, licence: 'AGPL-3.0', ...more })
    const says = (name: string, more = {}) => ({
      archived: false,
      html_url: `https://github.com/sample/${name}`,
      license: { spdx_id: 'AGPL-3.0' },
      ...more,
    })
    const { io } = outside(
      {},
      {
        'repos/sample/Fine': says('Fine'),
        'repos/sample/Asleep': says('Asleep', { archived: true }),
        'repos/sample/Old': says('New'),
        'repos/sample/Closed': says('Closed', { license: { spdx_id: 'BUSL-1.1' } }),
        'repos/sample/Gone': 'gone',
      }
    )
    const index = indexOf(at('Fine'), at('Asleep'), at('Old'), at('Closed'), at('Gone'), at('Mute'))
    const found = await checkIndex(index, TODAY, io)
    expect(found.archived.map((f) => f.name)).toEqual(['Asleep'])
    expect(found.renamed.map((f) => [f.name, f.to])).toEqual([
      ['Old', 'https://github.com/sample/New'],
    ])
    expect(found.licences.map((f) => [f.name, f.now])).toEqual([['Closed', 'BUSL-1.1']])
    expect(found.gone.map((f) => f.names)).toEqual([['Gone']])
    // GitHub did not answer for it: said in the log, not in the issue.
    expect(found.refused).toEqual([{ url: 'https://github.com/sample/Mute', why: 'project' }])
  })

  it('asks the other forges their own way, and a site of its own for its page', async () => {
    const { io } = outside(
      { 'https://own.example/code': [{ status: 404 }] },
      {
        'https://gitlab.com/api/v4/projects/sample%2Flab': {
          archived: true,
          web_url: 'https://gitlab.com/sample/lab',
        },
        'https://codeberg.org/api/v1/repos/sample/berg': {
          archived: true,
          html_url: 'https://codeberg.org/sample/berg',
        },
      }
    )
    const index = indexOf(
      tool('Lab', { source: 'https://gitlab.com/sample/lab' }),
      tool('Berg', { source: 'https://codeberg.org/sample/berg' }),
      tool('Own', { source: 'https://own.example/code' })
    )
    const found = await checkIndex(index, TODAY, io)
    expect(found.archived.map((f) => f.name)).toEqual(['Lab', 'Berg'])
    expect(found.gone).toEqual([{ url: 'https://own.example/code', names: ['Own'] }])
  })
})

describe('a licence', () => {
  it.each([
    ['AGPL-3.0', 'AGPL-3.0', false],
    ['AGPL-3.0', 'GPL-3.0', true],
    ['GPL-3.0', 'AGPL-3.0', true],
    ['AGPL-3.0 or GPL-3.0', 'GPL-3.0', false],
    ['GPL-3.0 (apps)', 'GPL-3.0', false],
    ['GPL-2.0 or later', 'GPL-2.0-or-later', false],
    ['MIT', 'BUSL-1.1', true],
    ['MIT', 'NOASSERTION', false],
    ['Public domain', 'Unlicense', false],
    ['Public domain in the US', 'CC0-1.0', false],
    ['BSD-3-Clause', 'BSD-3-Clause', false],
    [undefined, 'MIT', false],
  ])('the index says %s, the project %s', (line, spdx, changed) => {
    expect(licenceChanged(line, spdx)).toBe(changed)
  })
})

it('compares every licence in the index but those with no identifier of their own', () => {
  // A licence written another way ("AGPL3") would never be compared, and nobody would notice.
  const skipped = Object.values(index.tools as CheckedIndex['tools'])
    .filter((t) => t.source && !licenceChanged(t.licence, 'Another-9.9'))
    .map((t) => `${t.name}: ${t.licence}`)
  expect(skipped).toEqual([
    'Standard Ebooks: Public domain in the US',
    'Anytype: Any Source Available License 1.0',
    'Sentry on your own server: Functional Source License',
  ])
})

it('names what the app is about to stop showing, two checks ahead', () => {
  const index = indexOf(tool('Early', { checkedOn: '2026-03-31' }), tool('Late'))
  index.entries[0]!.checkedOn = '2026-05-04'
  expect(dueOf(index, TODAY)).toEqual([{ until: '2027-03-31', what: ['Early'] }])
  expect(dueOf(index, '2027-03-03').map((due) => due.until)).toEqual(['2027-03-31', '2027-05-04'])
})

describe('the issue', () => {
  const nothing: Found = {
    ...{ gone: [], moved: [], archived: [], renamed: [], licences: [], refused: [], due: [] },
    counted: { addresses: 3, projects: 2 },
  }
  const something: Found = { ...nothing, gone: [{ url: 'https://shut.example/', names: ['Shut'] }] }
  const mine = { number: 41, user: { login: AUTHOR }, body: `${MARKER}\nolder` }

  /** Runs keepIssue against these open issues, and gives back what it wrote. */
  function keep(open: object[], found: Found) {
    const wrote: { how: string; body: string }[] = []
    keepIssue('sample/app', found, TODAY, (args: string[], input?: string) => {
      if (args[0] !== '--method') return open
      wrote.push({
        how: `${args[1]} ${args[2]}`,
        body: (JSON.parse(input!) as { body: string }).body,
      })
      return { number: 42 }
    })
    return wrote
  }

  it('is opened when there is something to say and none is open', () => {
    expect(keep([], something).map((w) => w.how)).toEqual(['POST repos/sample/app/issues'])
  })

  it('is rewritten when one is open, and never joined by a second', () => {
    const wrote = keep([mine], something)
    expect(wrote.map((w) => w.how)).toEqual(['PATCH repos/sample/app/issues/41'])
    expect(wrote[0]!.body).toContain('https://shut.example/')
    expect(wrote[0]!.body).toContain(MARKER)
  })

  it('says so when nothing is left, and is not opened for nothing', () => {
    expect(keep([mine], nothing)[0]!.body).toContain('Nothing to look at any more')
    expect(keep([], nothing)).toEqual([])
  })

  it("leaves other people's issues alone, and the bot's pull requests", () => {
    const others = [
      { ...mine, user: { login: 'someone' } },
      { ...mine, pull_request: {} },
      { ...mine, body: 'Another workflow of the bot' },
    ]
    expect(keep(others, something).map((w) => w.how)).toEqual(['POST repos/sample/app/issues'])
  })

  it('takes text from outside as code: no mention, no Markdown, no new line', () => {
    const nasty = 'https://x.example/`@someone\n## title'
    expect(code(nasty)).toBe('`https://x.example/@someone##title`')
    const body = issueBody(
      { ...nothing, moved: [{ url: 'https://a.example/', names: ['A'], to: nasty }] },
      TODAY
    )
    expect(body.split('\n').filter((line) => line.includes('someone'))).toEqual([
      '- A: `https://a.example/` now opens `https://x.example/@someone##title`',
    ])
  })
})

describe('the workflow', () => {
  const text = readFileSync(join(ROOT, '.github', 'workflows', 'free-alternatives.yml'), 'utf8')
  const workflow = parse(text) as {
    on: { schedule: { cron: string }[] }
    permissions: Record<string, string>
    concurrency: { group: string }
  }

  it('runs once a month, one run at a time', () => {
    expect(workflow.on.schedule).toHaveLength(1)
    expect(workflow.on.schedule[0]!.cron).toMatch(/^\d+ \d+ \d+ \* \*$/)
    expect(workflow.concurrency.group).toBe('free-alternatives-check')
  })

  it('can read the code and write issues, and uses no secret', () => {
    expect(workflow.permissions).toEqual({ contents: 'read', issues: 'write' })
    expect(text).not.toContain('secrets.')
  })
})
