import { Index } from 'solid-js'
import CategoryIcon, { iconSvgByKey } from '../../../components/CategoryIcon'
import deck from '../../../components/deck/Deck.module.css'
import { formatMoneyWhole } from '../copy'
import { groupMoney, leadOf } from '../model'
import type { CardStore } from '../createCard'

export function GroupGrid(props: { store: CardStore; onOpenGroup: (index: number) => void }) {
  const inp = () => props.store.input()
  const months = () => inp().realPeriod?.months ?? 12
  const lead = () => leadOf(inp().period)

  return (
    <div class={deck.grid} role="group" aria-label="Spending groups">
      <Index each={inp().groups}>
        {(group, index) => {
          const amountCents = () => groupMoney(group(), months())[lead()]
          const isReady = () => !props.store.isExample() && amountCents() > 0
          const isOpen = () => props.store.openGroupIndex() === index
          const isUserCat = () => group().key.startsWith('cat:')

          return (
            <button
              type="button"
              data-test-id={`wiw-tile-${group().key}`}
              aria-current={isOpen() ? 'true' : undefined}
              class={deck.gridItem}
              classList={{
                [deck.tileReady]: isReady(),
                [deck.tileOpen]: isOpen(),
              }}
              onClick={() => {
                props.onOpenGroup(index)
              }}
            >
              <span class={deck.tileIcon} aria-hidden="true">
                {isUserCat() ? (
                  <CategoryIcon name={group().label} icon={group().icon} size={20} />
                ) : (
                  iconSvgByKey(group().icon, 20)
                )}
              </span>
              <span class={deck.tileName}>{group().label}</span>
              <span class={deck.tileAmount}>
                {amountCents() > 0 ? formatMoneyWhole(amountCents(), inp().currency) : ''}
              </span>
            </button>
          )
        }}
      </Index>
    </div>
  )
}
