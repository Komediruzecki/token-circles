/* eslint-disable security/detect-non-literal-fs-filename -- walks static src/ tree in tests */
import { readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cssFiles, sourceFiles, SRC } from '../../../__tests__/themeCss'

const FORBIDDEN = /data-wiw-theme|\bPatinaMark\b|\brestoreScreenTheme\b|\bThemePolarity\b/
const SELF = 'features/publicCards/__tests__/noLegacyCardTheme.test.ts'

describe('public card legacy theme guard', () => {
  it('contains no data-wiw-theme, PatinaMark, restoreScreenTheme, or ThemePolarity anywhere under frontend/src', () => {
    const files = [...sourceFiles(/\.tsx?$/), ...cssFiles()]
    const hits: string[] = []
    for (const file of files) {
      const rel = relative(SRC, file)
      if (rel === SELF) continue
      const text = readFileSync(file, 'utf8')
      const match = FORBIDDEN.exec(text)
      if (match) {
        hits.push(`${rel}: ${match[0]}`)
      }
    }
    expect(hits).toEqual([])
  })
})
