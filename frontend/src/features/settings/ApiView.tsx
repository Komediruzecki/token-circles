/**
 * Settings, Data, API access: a subview, opened from its row in Data.
 */
import ApiAccess from '../ApiAccess'
import styles from '../SettingsPage.module.css'
import { SETTINGS } from './settings.messages'
import { CardHead, IconApi, SubviewHead } from './settingsUi'
import type { SettingsState } from './settingsState'

export function ApiView(props: { state: SettingsState }) {
  return (
    <>
      <SubviewHead
        section={SETTINGS.data}
        title={SETTINGS.apiAccess}
        onBack={props.state.closeView}
      />
      <div class={styles.card}>
        <CardHead
          icon={<IconApi />}
          title={SETTINGS.apiTokens}
          info={{
            text: SETTINGS.apiTokensInfo,
            testId: 'settings-api-tokens-info',
          }}
        />
        <ApiAccess />
      </div>
    </>
  )
}
