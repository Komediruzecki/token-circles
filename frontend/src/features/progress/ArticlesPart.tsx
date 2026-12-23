/**
 * Every article on the about site, last on the page. Elsewhere the app links one where it answers
 * something (guidance/ArticleLink.tsx), and that link goes once the step it stood under is done.
 */
import { For, Show } from 'solid-js'
import { ARTICLES, articleUrl } from '../../../../shared/articles'
import { DividerLine } from '../../components/OrbitalDivider'
import { aboutOrigin } from '../../core/aboutSite'
import styles from './Articles.module.css'
import Icon from './icons'
import page from './Progress.module.css'
import type { JSX } from 'solid-js'
import type { ArticleId } from '../../../../shared/articles'

const IDS = Object.keys(ARTICLES) as ArticleId[]

export default function ArticlesPart(): JSX.Element {
  return (
    <section class={page.section} aria-label="Articles" data-test-id="progress-articles">
      <div class={page.head}>
        <h2>Articles</h2>
        <DividerLine tokens={2} class={page.headLine} />
      </div>
      <ul class={styles.list}>
        <For each={IDS}>
          {(id) => (
            <li>
              <a
                class={page.row}
                href={articleUrl(id, aboutOrigin())}
                target="_blank"
                rel="noopener noreferrer"
                data-article={id}
              >
                <b>{ARTICLES[id].title}</b>
                <Show when={ARTICLES[id].lesson}>
                  <span>{' Lesson'}</span>
                </Show>
                <span class={styles.hidden}>{' (opens in a new tab)'}</span>
                <Icon name="out" size={20} />
              </a>
            </li>
          )}
        </For>
      </ul>
    </section>
  )
}
