/**
 * Every article on the about site, last on the page. Elsewhere the app links one where it answers
 * something (guidance/ArticleLink.tsx), and that link goes once the step it stood under is done.
 */
import { For, Show } from 'solid-js'
import { ARTICLES, articleUrl } from '../../../../shared/articles'
import { ARTICLE_TITLES } from '../../../../shared/articles.messages'
import { DividerLine } from '../../components/OrbitalDivider'
import { aboutOrigin } from '../../core/aboutSite'
import styles from './Articles.module.css'
import Icon from './icons'
import { PROGRESS } from './progress.messages'
import page from './Progress.module.css'
import type { JSX } from 'solid-js'
import type { ArticleId } from '../../../../shared/articles'

const IDS = Object.keys(ARTICLES) as ArticleId[]

export default function ArticlesPart(): JSX.Element {
  return (
    <section class={page.section} aria-label={PROGRESS.articles} data-test-id="progress-articles">
      <div class={page.head}>
        <h2>{PROGRESS.articles}</h2>
        <DividerLine class={page.headLine} />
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
                <b>{ARTICLE_TITLES.title(id)}</b>
                <Show when={ARTICLES[id].lesson}>
                  <span>{` ${PROGRESS.lesson}`}</span>
                </Show>
                <span class={styles.hidden}>{` ${PROGRESS.newTab}`}</span>
                <Icon name="out" size={20} />
              </a>
            </li>
          )}
        </For>
      </ul>
    </section>
  )
}
