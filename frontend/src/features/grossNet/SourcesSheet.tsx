/** Every number the page counts with, and a link to where it is written. */
import { For, Show } from 'solid-js'
import { formatDate } from '../../core/api'
import { GROSS_NET } from './grossNet.messages'
import styles from './GrossNet.module.css'
import PaySheet from './PaySheet'
import { PAY_TIPS } from './payTips.messages'
import { advancedSources, paySources, SOURCES_READ } from './payWords'
import type { PayAnswer } from './payForm'

export default function SourcesSheet(props: {
  answer: PayAnswer
  advanced: boolean
  onClose: () => void
}) {
  return (
    <PaySheet
      title={GROSS_NET.sources}
      testId="gross-net-sources"
      onClose={() => {
        props.onClose()
      }}
    >
      <ul class={styles.sources}>
        <For
          each={[
            ...paySources(props.answer),
            ...(props.advanced ? advancedSources(props.answer) : []),
          ]}
        >
          {(source) => (
            <li>
              <span class={styles.sourceHead}>
                <span>{source.name}</span>
                <span>{source.value}</span>
              </span>
              <span class={styles.sourceFrom}>
                {source.from}
                <Show when={source.href}>
                  <a href={source.href} target="_blank" rel="noopener noreferrer">
                    {source.link}
                  </a>
                </Show>
              </span>
            </li>
          )}
        </For>
        <li class={styles.sourceFrom}>{PAY_TIPS.readOn({ date: formatDate(SOURCES_READ) })}</li>
      </ul>
    </PaySheet>
  )
}
