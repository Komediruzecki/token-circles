/**
 * The three dots beside a sheet's cross: what is done to it once in a while (Delete, Duplicate, Pause), so
 * that its foot holds one button. The menu opens inside the sheet. Nothing is drawn while there is nothing
 * to do.
 */
import { Show } from 'solid-js'
import OverflowMenu from './OverflowMenu'
import styles from './SheetMenu.module.css'
import type { OverflowMenuItem } from './OverflowMenu'

export interface SheetMenuProps {
  /** Its name for a screen reader: "More actions for Netflix". */
  label: string
  items: OverflowMenuItem[]
  /** The three dots' data-test-id. The open menu's is the same with `-list`. */
  testId: string
}

export default function SheetMenu(props: SheetMenuProps) {
  let place: HTMLSpanElement | undefined
  return (
    <Show when={props.items.length > 0}>
      <span ref={place} class={styles.place}>
        <OverflowMenu
          label={props.label}
          testId={props.testId}
          menuTestId={`${props.testId}-list`}
          class={styles.dots}
          items={props.items}
          mount={() => place?.closest<HTMLElement>('[role="dialog"]') ?? undefined}
        />
      </span>
    </Show>
  )
}
