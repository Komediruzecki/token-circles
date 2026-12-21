/**
 * Settings, the api tab: moved out of features/Settings.tsx as it was (no change in behaviour).
 */
import ApiAccess from '../ApiAccess'
import styles from '../SettingsPage.module.css'
import { CardHead, IconApi } from './settingsUi'

export function ApiSection() {
  return (
    <>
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
