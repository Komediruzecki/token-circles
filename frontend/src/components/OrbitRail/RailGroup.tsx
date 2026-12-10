/**
 * One group on the Orbit rail: a disclosure button whose disc carries a satellite for each page it
 * holds, and the pages it discloses. On the rail and the captioned rail they open as a flyout
 * beside it, the pages laid along an arc centred on the group's token (orbitGeometry.ts); on the
 * open rail they unfold in place under it, along a line. OrbitRail owns the state and the timing
 * (GroupControl); this draws it.
 */
import { For, Show } from 'solid-js'
import { CONTROL_ICONS, GROUP_ICONS, RailIcon } from './icons'
import styles from './OrbitRail.module.css'
import { placePill } from './RailToken'
import type { RailPage } from './icons'
import type { OrbitLayout } from './orbitGeometry'
import type { RailGroup } from './railModel'

export type RailLayout = 'open' | 'rail' | 'captioned'

/** What a group asks of the rail that holds it. */
export interface GroupControl {
  readonly layout: () => RailLayout
  readonly activePage: () => string
  readonly label: (page: string) => string
  /** Its flyout is open, or, on the open rail, it is unfolded. */
  readonly expanded: (group: RailGroup) => boolean
  readonly orbit: (group: RailGroup) => OrbitLayout
  readonly register: (group: RailGroup, part: 'item' | 'token' | 'list', el: HTMLElement) => void
  readonly tokenClick: (group: RailGroup, e: MouseEvent) => void
  readonly tokenKey: (group: RailGroup, e: KeyboardEvent) => void
  readonly listKey: (group: RailGroup, e: KeyboardEvent) => void
  readonly enter: (group: RailGroup, e: PointerEvent) => void
  readonly leave: (group: RailGroup, e: PointerEvent) => void
  readonly focusOut: (group: RailGroup, e: FocusEvent) => void
  readonly navigate: (page: RailPage, e: MouseEvent) => void
}

/** Satellites fan out on the token's right, 30 degrees apart, 25 when there are more than four. */
const satelliteAngle = (i: number, count: number) => (i - (count - 1) / 2) * (count > 4 ? 25 : 30)

export function RailGroupItem(props: {
  readonly group: RailGroup
  readonly control: GroupControl
}) {
  const c = props.control
  const group = props.group
  const listId = `rail-group-${group.id}`
  const holdsCurrent = () => (group.pages as readonly string[]).includes(c.activePage())
  const link = (page: RailPage, extra: { node?: boolean; nx?: () => number }) => (
    <li>
      <a
        class={styles.sub}
        href={`#${page}`}
        data-test-id={`nav-link-${page}`}
        aria-current={c.activePage() === page ? 'page' : undefined}
        style={extra.nx ? { '--nx': `${extra.nx()}px` } : undefined}
        onClick={(e) => {
          c.navigate(page, e)
        }}
      >
        <span class={styles.node} data-node={extra.node ? page : undefined} aria-hidden="true" />
        {c.label(page)}
      </a>
    </li>
  )
  return (
    <li
      class={styles.group}
      ref={(el) => {
        c.register(group, 'item', el)
      }}
      onPointerEnter={(e) => {
        c.enter(group, e)
      }}
      onPointerLeave={(e) => {
        c.leave(group, e)
      }}
      onFocusOut={(e) => {
        c.focusOut(group, e)
      }}
    >
      <button
        ref={(el) => {
          c.register(group, 'token', el)
        }}
        type="button"
        class={styles.token}
        aria-expanded={c.expanded(group)}
        aria-controls={listId}
        data-current={holdsCurrent() ? '' : undefined}
        onFocus={(e) => {
          placePill(e.currentTarget)
        }}
        onClick={(e) => {
          c.tokenClick(group, e)
        }}
        onKeyDown={(e) => {
          c.tokenKey(group, e)
        }}
      >
        <span class={styles.disc} data-group-disc={group.id}>
          <RailIcon glyph={GROUP_ICONS[group.id]} />
          {/* Lit while the page on screen is one of the group's. */}
          <span class={styles.lit} aria-hidden="true">
            <RailIcon glyph={GROUP_ICONS[group.id]} />
          </span>
          <For each={group.pages}>
            {(page, i) => (
              <span
                class={styles.sat}
                data-sat={page}
                style={{ '--a': `${satelliteAngle(i(), group.pages.length)}deg` }}
              />
            )}
          </For>
        </span>
        <span class={styles.pill}>{group.label}</span>
        <span class={styles.chev} aria-hidden="true">
          <RailIcon glyph={CONTROL_ICONS.chevRight} size={16} />
        </span>
      </button>
      <Show
        when={c.layout() === 'open'}
        fallback={
          <div
            id={listId}
            ref={(el) => {
              c.register(group, 'list', el)
            }}
            class={styles.orbit}
            data-open={c.expanded(group) ? '' : undefined}
            // Out of the tab order the moment it closes, while it still fades out.
            inert={!c.expanded(group)}
            style={{
              '--fly-x': `${c.orbit(group).left}px`,
              '--fly-y': `${c.orbit(group).top}px`,
              '--fly-h': `${c.orbit(group).height}px`,
              '--ox': `${c.orbit(group).originX}px`,
              '--oy': `${c.orbit(group).originY}px`,
              '--reveal': `${c.orbit(group).revealRadius}px`,
              '--cap-x': `${c.orbit(group).captionX}px`,
              '--row-h': c.layout() === 'captioned' ? '44px' : '40px',
            }}
            onKeyDown={(e) => {
              c.listKey(group, e)
            }}
          >
            <svg
              class={styles.arc}
              aria-hidden="true"
              data-cx={c.orbit(group).cx}
              data-cy={c.orbit(group).cy}
              data-r={c.orbit(group).r}
            >
              <path d={c.orbit(group).path} />
            </svg>
            <span class={styles.caption} aria-hidden="true">
              {group.label}
            </span>
            <ul class={styles.subs}>
              <For each={group.pages}>
                {(page, i) => link(page, { nx: () => c.orbit(group).nodes[i()].x })}
              </For>
            </ul>
          </div>
        }
      >
        <ul
          id={listId}
          ref={(el) => {
            c.register(group, 'list', el)
          }}
          class={styles.inline}
          hidden={!c.expanded(group)}
          onKeyDown={(e) => {
            c.listKey(group, e)
          }}
        >
          <For each={group.pages}>{(page) => link(page, { node: true })}</For>
        </ul>
      </Show>
    </li>
  )
}
