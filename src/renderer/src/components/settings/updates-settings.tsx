import { useEffect, useRef } from 'react'
import { label } from '../../../../shared/labels'
import {
  clampUpdatePercent,
  type UpdateChannel,
  type UpdatePreferenceField,
  type UpdateSettingsPatch,
  type UpdateState
} from '../../../../shared/update'
import { MetaText, Row } from '@/components/common'
import { Button } from '@/components/ui/button'
import { useAppStore } from '@/stores/app-store'
import { useUpdateStore, type UpdateAction } from '@/stores/update-store'
import {
  AutoCheckRow,
  ChannelRow,
  ErrorNote,
  IntervalRow,
  StatusRow,
  ValueRow,
  type StatusView
} from './updates-settings-rows'
import { SettingsSection } from './settings-section'

function statusView(
  state: UpdateState | null,
  loading: boolean,
  loadError: string | null
): StatusView {
  const empty = {
    error: false,
    downloading: false,
    percent: null,
    version: null,
    message: null
  }
  if (state === null) {
    if (loading) {
      const text = label('settings.updates.loading')
      return { ...empty, text, announce: text }
    }
    if (loadError !== null) {
      const text = label('settings.updates.loadError')
      return { ...empty, text, announce: text, error: true, message: loadError }
    }
    const text = label('settings.updates.idle')
    return { ...empty, text, announce: text }
  }
  if (!state.supported) {
    const text = label('settings.updates.unsupported')
    return { ...empty, text, announce: text }
  }
  const base = { ...empty, version: state.version ?? null }
  if (state.status === 'downloading') {
    const percent = clampUpdatePercent(state.percent)
    const text =
      percent === null
        ? label('settings.updates.downloading')
        : label('settings.updates.downloadingPercent', { percent })
    return {
      ...base,
      text,
      announce: label('settings.updates.downloading'),
      downloading: true,
      percent
    }
  }
  if (state.status === 'error') {
    const text = label('settings.updates.error')
    return { ...base, text, announce: text, error: true, message: state.message ?? null }
  }
  const key =
    state.status === 'checking'
      ? 'settings.updates.checking'
      : state.status === 'ready'
        ? 'settings.updates.ready'
        : state.status === 'up-to-date'
          ? 'settings.updates.upToDate'
          : 'settings.updates.idle'
  const text = label(key)
  return { ...base, text, announce: text }
}

async function savePreference(
  field: UpdatePreferenceField,
  patch: UpdateSettingsPatch
): Promise<boolean> {
  try {
    return await useAppStore.getState().setUpdates(field, patch)
  } catch {
    return false
  }
}

function useRetryFocus(
  loading: boolean,
  showRetry: boolean
): {
  statusRef: React.RefObject<HTMLDivElement | null>
  retryRef: React.RefObject<HTMLButtonElement | null>
  activateRetry: () => void
} {
  const statusRef = useRef<HTMLDivElement>(null)
  const retryRef = useRef<HTMLButtonElement>(null)
  const intent = useRef(false)

  useEffect(() => {
    if (!intent.current) return
    if (loading) {
      statusRef.current?.focus({ preventScroll: true })
      return
    }
    if (document.activeElement !== statusRef.current) {
      intent.current = false
      return
    }
    const target = showRetry ? retryRef.current : statusRef.current
    target?.focus({ preventScroll: true })
    intent.current = false
  }, [loading, showRetry])

  const activateRetry = (): void => {
    intent.current = true
    void useUpdateStore.getState().retryLoad()
  }

  return { statusRef, retryRef, activateRetry }
}

function UpdateActions({
  ready,
  action,
  checkDisabled,
  restartDisabled,
  onAction
}: {
  ready: boolean
  action: UpdateAction | null
  checkDisabled: boolean
  restartDisabled: boolean
  onAction: (action: UpdateAction) => void
}): React.JSX.Element {
  return (
    <Row wrap>
      <Button
        variant="outline"
        size="sm"
        disabled={checkDisabled}
        aria-busy={action === 'check' || undefined}
        onClick={() => onAction('check')}
      >
        {action === 'check'
          ? label('settings.updates.checkPending')
          : label('settings.updates.checkNow')}
      </Button>
      {ready ? (
        <Button
          size="sm"
          disabled={restartDisabled}
          aria-busy={action === 'install' || undefined}
          onClick={() => onAction('install')}
        >
          {action === 'install'
            ? label('settings.updates.restartPending')
            : label('settings.updates.restartNow')}
        </Button>
      ) : null}
    </Row>
  )
}

function UpdateNotices({
  saving,
  error
}: {
  saving: boolean
  error: string | null
}): React.JSX.Element {
  return (
    <>
      {saving ? (
        <div aria-live="polite">
          <MetaText as="p" wrap>
            {label('settings.updates.saving')}
          </MetaText>
        </div>
      ) : null}
      {error !== null ? (
        <ErrorNote text={label('settings.updates.actionError')} detail={error} />
      ) : null}
    </>
  )
}

function PreferenceRows({
  channel,
  autoCheck,
  minutes,
  loaded,
  pending,
  error,
  channelLocked
}: {
  channel: UpdateChannel
  autoCheck: boolean
  minutes: number
  loaded: boolean
  pending: UpdatePreferenceField | null
  error: UpdatePreferenceField | null
  channelLocked: boolean
}): React.JSX.Element {
  return (
    <>
      <ChannelRow
        field="channel"
        value={channel}
        loaded={loaded}
        pending={pending}
        error={error}
        locked={channelLocked}
        onChange={(next) => {
          if (next !== channel) void savePreference('channel', { channel: next })
        }}
      />
      <AutoCheckRow
        field="autoCheck"
        checked={autoCheck}
        loaded={loaded}
        pending={pending}
        error={error}
        onChange={() => {
          void savePreference('autoCheck', { autoCheck: !autoCheck })
        }}
      />
      <IntervalRow
        field="interval"
        minutes={minutes}
        autoCheck={autoCheck}
        loaded={loaded}
        pending={pending}
        error={error}
        save={savePreference}
      />
    </>
  )
}

/** Automatic update preferences and status, opened from Settings. */
export function UpdatesSettings(): React.JSX.Element {
  const appVersion = useAppStore((state) => state.appVersion)
  const autoCheck = useAppStore((state) => state.autoUpdateCheck)
  const minutes = useAppStore((state) => state.updateCheckMinutes)
  const channel = useAppStore((state) => state.updateChannel)
  const loaded = useAppStore((state) => state.screenLoaded)
  const preferencePending = useAppStore((state) => state.updatePreferencePending)
  const preferenceError = useAppStore((state) => state.updatePreferenceError)
  const updateState = useUpdateStore((state) => state.state)
  const updateError = useUpdateStore((state) => state.error)
  const updateLoading = useUpdateStore((state) => state.loading)
  const updateAction = useUpdateStore((state) => state.action)
  const status = statusView(updateState, updateLoading, updateError)
  const unsupported = updateState !== null && !updateState.supported
  const actionsDisabled =
    updateState === null ||
    unsupported ||
    updateLoading ||
    updateAction !== null ||
    preferencePending !== null
  const checkDisabled =
    actionsDisabled || updateState?.status === 'downloading' || updateState?.status === 'ready'
  const installed = appVersion || updateState?.currentVersion || ''
  const busy = preferencePending !== null || updateAction !== null || !loaded || updateLoading
  const showRetry = updateState === null && updateError !== null && !updateLoading
  const retryDisabled = preferencePending !== null || updateAction !== null || updateLoading
  const channelLocked =
    updateState?.status === 'checking' ||
    updateState?.status === 'downloading' ||
    updateState?.status === 'ready'
  const { statusRef, retryRef, activateRetry } = useRetryFocus(updateLoading, showRetry)

  return (
    <div className="@container/updates" aria-busy={busy}>
      <SettingsSection title={label('settings.updates.section')}>
        <ValueRow title={label('settings.updates.installedVersion')}>
          <span className="break-words text-muted-foreground">
            {installed || label('settings.updates.versionUnavailable')}
          </span>
        </ValueRow>
        <PreferenceRows
          channel={channel}
          autoCheck={autoCheck}
          minutes={minutes}
          loaded={loaded}
          pending={preferencePending}
          error={preferenceError}
          channelLocked={channelLocked}
        />
        <StatusRow
          view={status}
          onRetry={showRetry ? activateRetry : undefined}
          retryDisabled={retryDisabled}
          statusRef={statusRef}
          retryRef={retryRef}
        />
        <UpdateActions
          ready={updateState?.status === 'ready'}
          action={updateAction}
          checkDisabled={checkDisabled}
          restartDisabled={actionsDisabled}
          onAction={(action) => {
            if (actionsDisabled) return
            const store = useUpdateStore.getState()
            void (action === 'check' ? store.check() : store.install())
          }}
        />
        <UpdateNotices
          saving={preferencePending !== null}
          error={updateState !== null ? updateError : null}
        />
      </SettingsSection>
    </div>
  )
}
