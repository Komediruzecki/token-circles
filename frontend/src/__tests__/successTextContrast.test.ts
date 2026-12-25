/**
 * Small text in the success hue must be readable in every theme.
 *
 * A circle check that is met says "Met" (shared/guidance/circleView.ts) in 12px type. It was set
 * in `--success`, and the light theme's #14985a on the check's white card is 3.70:1, under the
 * 4.5:1 WCAG AA asks of text (3 Nov test run). `--success` stays for the check's mark, a graphic,
 * which needs 3:1; the word takes `--success-text`. This reads the theme files and measures
 * `--success-text` on the grounds a check sits on, and reads CircleDetails.module.css for the rule
 * that sets the word, so a retuned token or a rule back on `--success` fails here.
 *
 * A badge's toast has the same small green text: its "See badges" or "See my prints" button, 12px
 * on the toast's surface, was 3.7:1 in `--success` (review D1). Toast.module.css sets it in
 * `--success-text` too.
 */
import { describe, expect, it } from 'vitest'
import { contrast, ruleIn, THEMED } from './themeCss'

const CIRCLE_VIEW_CSS = 'components/guidance/CircleDetails.module.css'
const TOAST_CSS = 'components/Toast.module.css'

describe.each(THEMED)('--success-text in $id', ({ tokens }) => {
  it.each(['--card-bg', '--surface', '--bg'])('reaches 4.5:1 on %s', (ground) => {
    expect(contrast(tokens, '--success-text', ground)).toBeGreaterThanOrEqual(4.5)
  })
})

describe("a met circle check's word", () => {
  it('is set in --success-text, and the mark beside it in --success', () => {
    const rule = (selector: string) => ruleIn(CIRCLE_VIEW_CSS, selector)
    expect(rule(".check[data-state='met'] .check-state")).toMatch(/color:\s*var\(--success-text\)/)
    expect(rule(".check[data-state='met'] .mark")).toMatch(/color:\s*var\(--success\)/)
  })
})

describe('a success toast', () => {
  it('is in the ink of the page, icon, button, focus ring and edge, with no colour of its own', () => {
    // Each kind sets an ink for its text and its marks, and an accent for the edge and the tints.
    // An accent may be too light on the toast for a mark, which needs 3:1: the icon and the ring take
    // the ink, which reads 4.5:1 in every kind and theme.
    const rule = (selector: string) => ruleIn(TOAST_CSS, selector)
    expect(rule('.toast.success')).toMatch(/--toast-ink:\s*var\(--text\)/)
    expect(rule('.actionBtn')).toMatch(/(?:^|;)\s*color:\s*var\(--toast-ink\)/)
    expect(rule('.toast.success')).toMatch(/--toast-accent:\s*var\(--border-floating\)/)
    expect(rule('.icon')).toMatch(/color:\s*var\(--toast-ink\)/)
    expect(rule('.actionBtn:focus-visible,\n.closeBtn:focus-visible')).toMatch(
      /outline:[^;]*var\(--toast-ink\)/
    )
    expect(rule('.toast')).toMatch(/border:[^;]*var\(--toast-accent\)/)
  })
})
