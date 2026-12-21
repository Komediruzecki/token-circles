/**
 * Settings, Data, API access: a subview, opened from its row in Data.
 */
import ApiAccess from '../ApiAccess'
import styles from '../SettingsPage.module.css'
import { CardHead, IconApi, SubviewHead } from './settingsUi'
import type { SettingsState } from './settingsState'

export function ApiView(props: { state: SettingsState }) {
  return (
    <>
      <SubviewHead section="Data" title="API access" onBack={props.state.closeView} />
      <div class={styles.card}>
        <CardHead
          icon={<IconApi />}
          title="Personal access tokens"
          info={{
            text: 'Connect Claude or another MCP client to this account. A token carries only the scopes you grant, and you can revoke it at any time.',
            testId: 'settings-api-tokens-info',
          }}
        />
        <ApiAccess />
      </div>
    </>
  )
}
