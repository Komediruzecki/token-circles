/**
 * The page's three dots: what is done to the list once in a while. Auto-categorize, Select multiple on a
 * phone (a wide table has its checkboxes), and marking every entry that is left as reconciled. On a phone
 * they stand beside the filters' button, on a wide screen at the end of the filters.
 */
import { createSignal } from 'solid-js'
import { formatNumber } from '../../../../shared/i18n/format'
import { menuIcon } from '../../components/menuIcon'
import OverflowMenu from '../../components/OverflowMenu'
import { askToReconcileAll } from './reconcile'
import { TOOLS } from './transactionTools.messages'
import type { OverflowMenuItem } from '../../components/OverflowMenu'

const ICONS = {
  autoCategorize: menuIcon(<path d="M13 10V3L4 14h7v7l9-11h-7z" />),
  select: menuIcon(
    <path d="M4 6l1.5 1.5L8 5M4 13l1.5 1.5L8 12M4 20l1.5 1.5L8 19M12 6h8M12 13h8M12 20h8" />
  ),
  markAll: menuIcon(<path d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />),
}

export interface TransactionToolsProps {
  class?: string
  /** Entries without a category, of any date. */
  uncategorized: number
  onAutoCategorize: () => void
  /** Where rows are ticked in a mode of their own: whether it is on, and the way in and out. */
  selection?: { on: () => boolean; onToggle: () => void }
}

export default function TransactionTools(props: TransactionToolsProps) {
  /** The entries are being counted for the question: a second press would ask twice. */
  const [counting, setCounting] = createSignal(false)

  // Each item reads its words as it is drawn: a new list would build the open menu's buttons again and
  // drop the focus off them.
  const autoCategorize: OverflowMenuItem = {
    get label() {
      return props.uncategorized > 0
        ? TOOLS.autoCategorizeSome({ n: formatNumber(props.uncategorized) })
        : TOOLS.autoCategorize
    },
    testId: 'auto-categorize-btn',
    icon: ICONS.autoCategorize,
    onSelect: () => {
      props.onAutoCategorize()
    },
  }
  const select: OverflowMenuItem = {
    get label() {
      return props.selection?.on() ? TOOLS.stopSelecting : TOOLS.select
    },
    testId: 'tx-select-mode',
    icon: ICONS.select,
    onSelect: () => {
      props.selection?.onToggle()
    },
  }
  const markAll: OverflowMenuItem = {
    get label() {
      return TOOLS.markAll
    },
    get disabled() {
      return counting()
    },
    testId: 'tx-reconcile-all',
    icon: ICONS.markAll,
    onSelect: () => {
      setCounting(true)
      void askToReconcileAll().finally(() => {
        setCounting(false)
      })
    },
  }

  return (
    <OverflowMenu
      label={TOOLS.more}
      testId="tx-tools"
      menuTestId="tx-tools-list"
      class={props.class}
      items={props.selection ? [autoCategorize, select, markAll] : [autoCategorize, markAll]}
    />
  )
}
