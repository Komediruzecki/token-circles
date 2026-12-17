/**
 * A brand's mark in the brand's colour, for any place that shows one outside an icon tile (the
 * Dashboard's subscriptions line and list, search results, activity, the scan and the catalogue).
 *
 * The marks are drawn in currentColor, so a mark placed without a colour took the text colour:
 * on the Dashboard only Google's and Microsoft's marks, whose colours are written into their
 * paths, showed in colour. This sets the colour per theme from the brand's darkColor and
 * lightColor (brandInk.ts), the way RecurringIconTile does on the Bills page.
 */
import styles from './BrandGlyph.module.css'
import type { JSX } from 'solid-js'
import type { SubscriptionBrandMatch } from './subscriptionBrands'

export interface BrandGlyphProps {
  brand: Pick<SubscriptionBrandMatch, 'darkColor' | 'lightColor' | 'icon'>
  /** Extra classes for the wrapper, such as a size. */
  class?: string
}

export default function BrandGlyph(props: BrandGlyphProps): JSX.Element {
  return (
    <span
      class={props.class ? `${styles.glyph} ${props.class}` : styles.glyph}
      style={{ '--brand-dark': props.brand.darkColor, '--brand-light': props.brand.lightColor }}
      data-brand-glyph=""
    >
      {props.brand.icon()}
    </span>
  )
}
