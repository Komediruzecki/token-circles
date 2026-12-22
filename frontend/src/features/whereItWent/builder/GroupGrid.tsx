import { createMemo, Index, Show } from 'solid-js'
import CategoryIcon, { iconSvgByKey } from '../../../components/CategoryIcon'
import deck from '../../../components/deck/Deck.module.css'
import { formatMoneyWhole } from '../copy'
import { resolveFaceSpec } from '../faces'
import { KeyCoin } from '../KeyCoin'
import { groupMoney, leadOf } from '../model'
import { assignGroupTones, METAL_SHORT, toneForKey } from '../tones'
import type { CardStore } from '../createCard'
import type { Metal } from '../tones'

export function GroupGrid(props: { store: CardStore; onOpenGroup: (index: number) => void }) {
  const inp = () => props.store.input()
  const months = () => inp().realPeriod?.months ?? 12
  const lead = () => leadOf(inp().period)
  const toneMap = createMemo(() => assignGroupTones(inp().groups, months()))
  const rowByKey = createMemo(
    () => new Map(props.store.primaryLayout().rows.map((r) => [r.key, r]))
  )

  return (
    <div class={deck.grid} role="group" aria-label="Spending groups">
      <Index each={inp().groups}>
        {(group, index) => {
          const amountCents = () => groupMoney(group(), months())[lead()]
          const isReady = () => !props.store.isExample() && amountCents() > 0
          const isOpen = () => props.store.openGroupIndex() === index
          const isUserCat = () => group().key.startsWith('cat:')
          const coinMetal = (): Metal => {
            const row = rowByKey().get(group().key)
            if (row && row.inTray === 0 && row.tokens > 0) return METAL_SHORT
            return toneForKey(group().key, toneMap())
          }
          const face = () => resolveFaceSpec(group().key, group().label, group().icon)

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
                <Show
                  when={amountCents() > 0}
                  fallback={
                    isUserCat() ? (
                      <CategoryIcon name={group().label} icon={group().icon} size={20} />
                    ) : (
                      iconSvgByKey(group().icon, 20)
                    )
                  }
                >
                  <KeyCoin metal={coinMetal()} theme={inp().theme} face={face()} size={20} />
                </Show>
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
