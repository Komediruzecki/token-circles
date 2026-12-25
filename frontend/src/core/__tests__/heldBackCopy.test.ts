/**
 * The words the benchmarks gate holds back are in no script a production build ships, not only out of
 * sight: vite.config.ts defines __BENCHMARKS_SHOWN__ by the gate, and what reads them behind it goes
 * with them. A `select` or a `defineCopy` the bundler takes for a call with an effect would keep its
 * words in. The release checks look for some of them in the whole build (s17-benchmarks-gate.spec.ts);
 * this bundles the two files that read them, on every run, and looks for each.
 */
import '../../../../shared/guidance/heldBackQuestions.messages'
import '../../../../shared/guidance/questions.messages'
import '../../components/guidance/aboutSpace.messages'
import '../../components/guidance/regionWords.messages'
import { join } from 'node:path'
import { build } from 'vite'
import { expect, it } from 'vitest'
import { definedCopies } from '../../../../shared/i18n/copy'
import type { Message } from '../../../../shared/i18n/copy'

const SRC = join(import.meta.dirname, '../..')

/** What a build makes of the two files, with the gate open or closed. */
async function scripts(shown: boolean): Promise<string> {
  const built = await build({
    configFile: false,
    envDir: false,
    logLevel: 'silent',
    define: { __BENCHMARKS_SHOWN__: JSON.stringify(shown) },
    build: {
      write: false,
      rolldownOptions: {
        input: [
          join(SRC, 'components/guidance/regionWords.ts'),
          join(SRC, '../../shared/guidance/questions.ts'),
        ],
        preserveEntrySignatures: 'strict',
      },
    },
  })
  const [bundle] = [built].flat()
  if (!('output' in bundle)) throw new Error('no build')
  return bundle.output.map((file) => ('code' in file ? file.code : '')).join('\n')
}

const words = (message: Message): readonly string[] => {
  if (typeof message === 'string') return [message]
  if (typeof message === 'function') return []
  return Object.values(message.kind === 'select' ? message.cases : message.forms)
}
const textsOf = (...ids: string[]) =>
  ids.flatMap((id) => Object.values(definedCopies().get(id)!).flatMap(words))

const SHOWN = textsOf('i18n:circle-questions', 'i18n:about-space')
const HELD_BACK = textsOf('i18n:held-back-questions', 'i18n:region-words').filter(
  (text) => !SHOWN.some((shown) => shown.includes(text))
)

it('ships none of the held-back words where the gate is closed', async () => {
  const closed = await scripts(false)
  expect(HELD_BACK.filter((text) => closed.includes(text))).toEqual([])
  // What every build asks is there, so these are the right scripts.
  expect(closed).toContain('Not yet')
})

it('ships each of them where the gate is open', async () => {
  const open = await scripts(true)
  expect(HELD_BACK.length).toBeGreaterThan(40)
  expect(HELD_BACK.filter((text) => !open.includes(text))).toEqual([])
})
