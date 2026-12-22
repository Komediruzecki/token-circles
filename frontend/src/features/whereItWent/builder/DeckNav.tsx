import { createMemo } from 'solid-js'
import deck from '../../../components/deck/Deck.module.css'
import { DeckGlyph } from '../../../components/deck/DeckParts'
import { formatMoneyWhole } from '../copy'
import styles from '../WhereItWent.module.css'
import type { CardStore } from '../createCard'

export function DeckNav(props: {
  store: CardStore
  inline?: boolean
  onBack: () => void
  onNext: () => void
  onDone?: () => void
}) {
  const layout = () => props.store.primaryLayout()
  const inp = () => props.store.input()
  const groupCount = () => inp().groups.length
  const openIdx = () => props.store.openGroupIndex()
  const isLast = () => openIdx() >= groupCount() - 1

  const ratio = createMemo(() => {
    const l = layout()
    if (l.isEmpty || l.scale !== 'income' || l.income[l.lead] <= 0) return 0
    return l.spent[l.lead] / l.income[l.lead]
  })

  const statusLine = createMemo(() => {
    const l = layout()
    if (props.store.isExample()) return 'Example card: type any amount to start yours'
    if (l.isEmpty) return 'Enter income and any spending group'
    if (l.scale !== 'income') {
      return `${formatMoneyWhole(l.spent[l.lead], inp().currency)} spent`
    }
    const left = l.kept[l.lead]
    if (left < 0) {
      return `${formatMoneyWhole(Math.abs(left), inp().currency)} short`
    }
    return `${formatMoneyWhole(left, inp().currency)} left`
  })

  return (
    <div class={props.inline ? styles.inlineFooter : deck.deckNav}>
      <div class={deck.progress} aria-hidden="true">
        <div
          class={deck.progressFill}
          classList={{ [deck.progressOver]: ratio() > 1 }}
          style={{ transform: `scaleX(${Math.min(1, Math.max(0, ratio()))})` }}
        />
      </div>

      <div class={styles.deckStatusRow}>
        <span class={styles.deckStatusText}>{statusLine()}</span>
      </div>

      <div class={deck.deckNavRow}>
        <button
          type="button"
          class={deck.btnSecondary}
          data-test-id="wiw-back"
          disabled={openIdx() <= 0}
          onClick={props.onBack}
        >
          <DeckGlyph name="arrowLeft" size={16} />
          Back
        </button>

        <button
          type="button"
          class={`${deck.btnPrimary} ${styles.nextWide}`}
          data-test-id="wiw-next"
          onClick={() => {
            if (isLast() && props.onDone) props.onDone()
            else props.onNext()
          }}
        >
          <span>{isLast() && props.onDone ? 'Done' : 'Next group'}</span>
          <span class={deck.key} aria-hidden="true">
            Enter
          </span>
        </button>
      </div>
    </div>
  )
}
