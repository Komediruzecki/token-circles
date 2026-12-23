import { For, Show } from 'solid-js'
import deck from '../../../components/deck/Deck.module.css'
import InfoTip from '../../../components/InfoTip'
import { markCardReturn } from '../../../core/cardReturn'
import { IN_THE_JAR } from '../../../core/hashRoute'
import { setStorageMode } from '../../../core/storage/storageFactory'
import wiw from '../../whereItWent/WhereItWent.module.css'
import { saveJarDraft } from '../draft'
import styles from '../InTheJar.module.css'
import type { JarStore } from '../createJar'
import type { JarSourceKind } from '../model'

const SOURCE_ORDER: readonly JarSourceKind[] = ['keptByYear', 'cash', 'invested', 'allSaved']

export function JarDataBar(props: { store: JarStore; onFilled?: () => void }) {
  const real = () => props.store.realState()
  const avail = () => real().availability
  const profiles = () => props.store.profiles()

  const openSignIn = () => {
    if (
      !props.store.isExample() &&
      !props.store.fromReal() &&
      props.store.input().realSource === null
    ) {
      saveJarDraft(props.store.input())
    }
    markCardReturn(IN_THE_JAR)
    const av = avail()
    if (av?.kind === 'none' && av.workspace !== 'unknown') {
      setStorageMode('self-hosted')
    }
    window.location.href = '/'
  }

  const hasProfiles = () => {
    const av = avail()
    return av !== null && (av.kind === 'cloud' || av.kind === 'local')
  }

  return (
    <div class={wiw.dataBar} data-test-id="jar-data-bar">
      <Show
        when={avail() !== null}
        fallback={<div class={wiw.dataBarPlaceholder} aria-hidden="true" />}
      >
        <Show
          when={hasProfiles()}
          fallback={
            <Show
              when={avail()?.kind === 'unanswered'}
              fallback={
                <Show
                  when={avail()?.kind === 'totals-only'}
                  fallback={
                    <div class={wiw.dataBarEmpty}>
                      <button
                        type="button"
                        class={wiw.signInLink}
                        data-test-id="jar-signin-link"
                        onClick={openSignIn}
                      >
                        Sign in to fill this from your Token Circles data
                      </button>
                    </div>
                  }
                >
                  <p class={wiw.dataStatus}>
                    Your profiles are set to Totals only, so individual entries aren&apos;t
                    available here.
                  </p>
                </Show>
              }
            >
              <div class={wiw.dataBarMeta}>
                <p class={wiw.dataStatus}>
                  {avail()?.kind === 'unanswered' &&
                  (avail() as { kind: 'unanswered'; why: 'network' | 'server' }).why === 'network'
                    ? "Couldn't reach Token Circles. Check your connection."
                    : "Token Circles isn't answering right now."}
                </p>
                <button
                  type="button"
                  class={wiw.textLink}
                  onClick={() => {
                    void props.store.discoverEntries()
                  }}
                >
                  Try again
                </button>
              </div>
            </Show>
          }
        >
          <Show
            when={real().active && real().sources}
            fallback={
              <div class={wiw.dataBarReady}>
                <Show when={profiles().length > 1}>
                  <select
                    class={wiw.compactSelect}
                    aria-label="Profile"
                    disabled={real().loading}
                    value={String(real().profileId ?? '')}
                    onChange={(e) => {
                      const id = Number.parseInt(e.currentTarget.value, 10)
                      if (Number.isInteger(id)) {
                        void props.store.fillFromProfile(id).then(() => {
                          if (props.store.realState().active) props.onFilled?.()
                        })
                      }
                    }}
                  >
                    <For each={profiles()}>
                      {(p) => (
                        <option
                          value={String(p.id)}
                          selected={String(p.id) === String(real().profileId ?? '')}
                        >
                          {p.name}
                        </option>
                      )}
                    </For>
                  </select>
                </Show>
                <button
                  type="button"
                  class={deck.btnSecondary}
                  data-test-id="jar-fill-profile"
                  disabled={real().loading}
                  onClick={() => {
                    void props.store.fillFromProfile().then(() => {
                      if (props.store.realState().active) props.onFilled?.()
                    })
                  }}
                >
                  {real().loading ? 'Reading accounts...' : 'Fill from my data'}
                </button>
              </div>
            }
          >
            <div class={wiw.dataBarActive}>
              <Show when={profiles().length > 1}>
                <div class={wiw.dataBarControls}>
                  <select
                    class={wiw.compactSelect}
                    aria-label="Profile"
                    disabled={real().loading}
                    value={String(real().profileId ?? '')}
                    onChange={(e) => {
                      const id = Number.parseInt(e.currentTarget.value, 10)
                      if (Number.isInteger(id)) {
                        void props.store.fillFromProfile(
                          id,
                          props.store.input().realSource ?? undefined
                        )
                      }
                    }}
                  >
                    <For each={profiles()}>
                      {(p) => (
                        <option
                          value={String(p.id)}
                          selected={String(p.id) === String(real().profileId ?? '')}
                        >
                          {p.name}
                        </option>
                      )}
                    </For>
                  </select>
                </div>
              </Show>

              <div class={styles.sourceChips} role="group" aria-label="Jar source">
                <For each={SOURCE_ORDER}>
                  {(kind) => {
                    const opt = () =>
                      real().sources?.[kind as 'keptByYear' | 'cash' | 'invested' | 'allSaved']
                    const active = () => props.store.input().realSource === kind
                    return (
                      <Show when={opt()}>
                        {(o) => (
                          <button
                            type="button"
                            class={styles.sourceChip}
                            classList={{ [styles.sourceChipOn]: active() }}
                            aria-pressed={active()}
                            data-test-id={`jar-source-${kind}`}
                            disabled={o().disabledReason !== null}
                            title={o().disabledReason ?? undefined}
                            onClick={() => {
                              props.store.selectRealSource(kind)
                            }}
                          >
                            {o().label}
                          </button>
                        )}
                      </Show>
                    )
                  }}
                </For>

                <Show when={(real().sources?.goals.length ?? 0) > 0}>
                  <button
                    type="button"
                    class={styles.sourceChip}
                    classList={{ [styles.sourceChipOn]: props.store.input().realSource === 'goal' }}
                    aria-pressed={props.store.input().realSource === 'goal'}
                    data-test-id="jar-source-goal"
                    onClick={() => {
                      props.store.selectRealSource('goal')
                    }}
                  >
                    A goal
                  </button>
                </Show>
              </div>

              <Show
                when={
                  props.store.input().realSource === 'goal' &&
                  (real().sources?.goals.length ?? 0) > 1
                }
              >
                <select
                  class={wiw.compactSelect}
                  aria-label="Savings goal"
                  value={String(real().selectedGoalId ?? '')}
                  onChange={(e) => {
                    const id = Number.parseInt(e.currentTarget.value, 10)
                    if (Number.isInteger(id)) props.store.selectRealSource('goal', id)
                  }}
                >
                  <For each={real().sources?.goals ?? []}>
                    {(g) => (
                      <option
                        value={String(g.goal.id)}
                        selected={String(g.goal.id) === String(real().selectedGoalId ?? '')}
                      >
                        {g.goal.name}
                      </option>
                    )}
                  </For>
                </select>
              </Show>

              <div class={wiw.dataBarMeta}>
                <Show
                  when={
                    props.store.input().display === 'shares'
                      ? props.store.input().deficitNoteHidden
                      : props.store.input().deficitNote
                  }
                >
                  {(note) => (
                    <span class={styles.deficitRow}>
                      <span>Adjusted for deficit years</span>
                      <InfoTip text={note()} label="About deficit years" />
                    </span>
                  )}
                </Show>

                <button
                  type="button"
                  class={wiw.textLink}
                  onClick={() => {
                    props.store.clearRealData()
                  }}
                >
                  Use custom numbers
                </button>
              </div>
            </div>
          </Show>
        </Show>

        <Show when={real().error}>
          <p class={wiw.fieldError} role="alert">
            {real().error}
          </p>
        </Show>
      </Show>
    </div>
  )
}
