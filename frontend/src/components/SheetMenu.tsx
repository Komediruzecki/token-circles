/**
 * The three dots beside a sheet's cross: what is done to it once in a while (Delete, Duplicate, Pause), so
 * that its foot holds one button. The menu opens inside the sheet. Nothing is drawn while there is nothing
 * to do. Dots that go while the keyboard is on them (Duplicate makes a sheet of a new entry) leave it on
 * the sheet, not on the page behind.
 */
import { onCleanup, Show } from 'solid-js'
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

function Dots(props: SheetMenuProps) {
  let place: HTMLSpanElement | undefined
  const sheet = () => place?.closest<HTMLElement>('[role="dialog"]') ?? undefined
  onCleanup(() => {
    if (!place?.contains(document.activeElement)) return
    const dialog = sheet()
    if (!dialog) return
    if (!dialog.hasAttribute('tabindex')) dialog.tabIndex = -1
    dialog.focus({ preventScroll: true })
  })
  return (
    <span ref={place} class={styles.place}>
      <OverflowMenu
        label={props.label}
        testId={props.testId}
        menuTestId={`${props.testId}-list`}
        class={styles.dots}
        items={props.items}
        mount={sheet}
      />
    </span>
  )
}

export default function SheetMenu(props: SheetMenuProps) {
  return (
    <Show when={props.items.length > 0}>
      <Dots {...props} />
    </Show>
  )
}
