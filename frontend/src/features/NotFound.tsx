/**
 * NotFound — 404 catch-all for unknown hash routes.
 *
 * GIVEN a user navigates to an unknown route
 * WHEN the page renders
 * THEN a 404 message is shown with navigation back to the dashboard
 */
import { setPage } from '../core/appStore'
import { NOT_FOUND } from './notFound.messages'
import styles from './NotFound.module.css'

export default function NotFound() {
  const goHome = () => {
    setPage('dashboard')
    window.location.hash = 'dashboard'
  }

  const goBack = () => {
    window.history.back()
  }

  return (
    <div class={styles.page}>
      <h1 class={styles.code} aria-label="404">
        <span class={styles.drawn} aria-hidden="true">
          4
          <svg class={styles.zero} viewBox="0 0 80 80">
            <circle class={styles.ring} cx="40" cy="40" r="36" />
            <circle class={styles.satellite} r="6.5" />
          </svg>
          4
        </span>
      </h1>
      <h2 class={styles.title}>{NOT_FOUND.title}</h2>
      <p class={styles.desc}>{NOT_FOUND.about}</p>
      <div class={styles.actions}>
        <button class={styles.primaryBtn} onClick={goHome}>
          {NOT_FOUND.toDashboard}
        </button>
        <button class={styles.ghostBtn} onClick={goBack}>
          {NOT_FOUND.back}
        </button>
      </div>
    </div>
  )
}
