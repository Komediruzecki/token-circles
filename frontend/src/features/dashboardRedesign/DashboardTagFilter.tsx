/**
 * The Dashboard's filter by a tag, an icon beside the sliders: what the page counts, next to which of
 * its cards show. Lit while a tag is chosen, and the line under the header names it with Clear beside it.
 * A press opens the device's own list, which lies over the icon unseen. A profile without tags has none.
 */
import { For, Show } from 'solid-js'
import styles from './DashboardHeader.module.css'
import { VIEWS } from './views.messages'
import type * as Models from '../../types/models'

export interface DashboardTagFilterProps {
  tags: Models.Tag[]
  selectedTagId: number | null
  onSelectTag: (tagId: number | null) => void
}

export default function DashboardTagFilter(props: DashboardTagFilterProps) {
  return (
    <Show when={props.tags.length > 0 || props.selectedTagId !== null}>
      <span
        class={styles.iconBtn}
        classList={{ [styles.iconBtnActive]: props.selectedTagId !== null }}
      >
        <svg
          viewBox="0 0 24 24"
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h5.4a2 2 0 0 1 1.4.6l7.6 7.6a2 2 0 0 1 0 2.8l-4.9 4.9a2 2 0 0 1-2.8 0l-7.6-7.6a2 2 0 0 1-.6-1.4z" />
          <circle cx="8.3" cy="8.3" r="1.3" />
        </svg>
        <select
          class={styles.tagSelect}
          data-test-id="dashboard-tag-filter"
          aria-label={VIEWS.filterByTag}
          title={VIEWS.filterByTag}
          value={props.selectedTagId === null ? '' : String(props.selectedTagId)}
          onChange={(e) => {
            const raw = e.currentTarget.value
            props.onSelectTag(raw ? Number(raw) : null)
          }}
        >
          <option value="">{VIEWS.allTags}</option>
          <For each={props.tags}>
            {(tag) => (
              <option value={String(tag.id)} selected={props.selectedTagId === tag.id}>
                {tag.name}
              </option>
            )}
          </For>
        </select>
      </span>
    </Show>
  )
}
