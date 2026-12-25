/**
 * The light along a section line, in the theme's colours (styles/lines.css): one gradient, drawn once in
 * the app's frame for every line on the page.
 */
export default function LinePaint() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
      <defs>
        <linearGradient id="tc-divider-line" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" class="tc-line-from" />
          <stop offset="0.55" class="tc-line-via" />
          <stop offset="1" class="tc-line-to" />
        </linearGradient>
      </defs>
    </svg>
  )
}
