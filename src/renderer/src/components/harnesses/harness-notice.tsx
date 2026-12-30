import { useRef, useState } from 'react'
import { label } from '../../../../shared/labels'
import type { HarnessHealth, HarnessStatus } from '../../../../shared/harness'
import { WrapText } from '@/components/common'
import { NoticeShell } from '@/components/notifications/notification-stack'
import { focusHarnessPane } from '@/components/settings/harness-focus'
import { ErrorNote } from '@/components/settings/updates-settings-rows'
import { Button } from '@/components/ui/button'
import { useAppStore } from '@/stores/app-store'
import {
  useHarnessStore,
  type HarnessAction,
  type HarnessErrorSource
} from '@/stores/harness-store'

interface UpgradeFailure {
  failed: boolean
  detail: string | null
}

function noticeHealth(health: HarnessHealth): boolean {
  return health === 'missing' || health === 'update-required' || health === 'update-available'
}

function noticeKey(status: HarnessStatus): string {
  return `${status.health}|${status.installed}|${status.version ?? ''}|${status.minimumVersion}|${status.latestVersion ?? ''}`
}

function noticeBody(status: HarnessStatus): string {
  if (status.health === 'missing') return label('harnesses.notice.missing')
  if (status.health === 'update-required') {
    return label('harnesses.notice.updateRequired', {
      version: status.version ?? '',
      minimum: status.minimumVersion
    })
  }
  if (status.health === 'update-available') {
    return label('harnesses.notice.updateAvailable', {
      latest: status.latestVersion ?? '',
      version: status.version ?? ''
    })
  }
  return ''
}

function noticeUpgradeFailure(
  opencode: HarnessStatus,
  error: string | null,
  errorSource: HarnessErrorSource | null
): UpgradeFailure {
  if (opencode.upgradeError?.trim()) {
    return { failed: true, detail: opencode.upgradeError }
  }
  if (errorSource === 'upgrade' && error !== null) {
    return { failed: true, detail: error }
  }
  if (opencode.upgradeError !== undefined) {
    return { failed: true, detail: opencode.upgradeError }
  }
  return { failed: false, detail: null }
}

function NoticeActions({
  missing,
  action,
  updating,
  onOpenSettings,
  onDismiss
}: {
  missing: boolean
  action: HarnessAction | null
  updating: boolean
  onOpenSettings: () => void
  onDismiss: () => void
}): React.JSX.Element {
  const upgradePending = action === 'upgrade' || updating
  const updateDisabled = action !== null || updating
  const update = (): void => {
    const store = useHarnessStore.getState()
    if (store.action !== null || store.snapshot?.opencode.updating) return
    void store.upgrade()
  }
  return (
    <div className="flex flex-wrap justify-end gap-2">
      {!missing ? (
        <Button
          size="sm"
          disabled={updateDisabled}
          aria-busy={upgradePending || undefined}
          onClick={update}
        >
          {upgradePending ? label('harnesses.notice.updating') : label('harnesses.notice.update')}
        </Button>
      ) : null}
      <Button variant="outline" size="sm" onClick={onOpenSettings}>
        {label('harnesses.notice.openSettings')}
      </Button>
      <Button variant="ghost" size="sm" onClick={onDismiss}>
        {label('common.dismiss')}
      </Button>
    </div>
  )
}

function NoticeCard({
  opencode,
  action,
  failure,
  focusRef,
  onDismiss,
  onOpenSettings
}: {
  opencode: HarnessStatus
  action: HarnessAction | null
  failure: UpgradeFailure
  focusRef: React.RefObject<boolean>
  onDismiss: () => void
  onOpenSettings: () => void
}): React.JSX.Element {
  return (
    <NoticeShell labelText={label('harnesses.notice.title')} focusRef={focusRef}>
      <WrapText as="p" className="font-medium">
        {label('harnesses.notice.title')}
      </WrapText>
      <WrapText as="p">{noticeBody(opencode)}</WrapText>
      {failure.failed ? (
        <ErrorNote text={label('harnesses.notice.actionError')} detail={failure.detail} />
      ) : null}
      <NoticeActions
        missing={opencode.health === 'missing'}
        action={action}
        updating={opencode.updating}
        onOpenSettings={onOpenSettings}
        onDismiss={onDismiss}
      />
    </NoticeShell>
  )
}

/**
 * App-wide non-modal notice for OpenCode harness health and updates.
 * @primitive App-wide OpenCode harness notice.
 */
export function HarnessNotice(): React.JSX.Element {
  const snapshot = useHarnessStore((state) => state.snapshot)
  const action = useHarnessStore((state) => state.action)
  const error = useHarnessStore((state) => state.error)
  const errorSource = useHarnessStore((state) => state.errorSource)
  const settingsOpen = useAppStore((state) => state.settingsOpen)
  const settingsSection = useAppStore((state) => state.settingsSection)
  const [dismissedKey, setDismissedKey] = useState<string | null>(null)
  const focusRef = useRef(false)
  const opencode = snapshot?.opencode ?? null
  const eligible = opencode !== null && noticeHealth(opencode.health)
  const key = eligible && opencode !== null ? noticeKey(opencode) : ''
  const paneOwnsStatus = settingsOpen && settingsSection === 'opencode'
  const visible = eligible && opencode !== null && !paneOwnsStatus && dismissedKey !== key
  const liveText =
    opencode === null
      ? ''
      : opencode.health === 'ok'
        ? label('harnesses.opencode.upToDate')
        : noticeBody(opencode)

  const dismiss = (): void => {
    if (key) setDismissedKey(key)
  }
  const openSettings = (): void => {
    focusRef.current = false
    const app = useAppStore.getState()
    app.setSettingsSection('opencode')
    app.setSettingsOpen(true)
    focusHarnessPane()
  }

  return (
    <>
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveText}
      </span>
      {visible && opencode !== null ? (
        <NoticeCard
          opencode={opencode}
          action={action}
          failure={noticeUpgradeFailure(opencode, error, errorSource)}
          focusRef={focusRef}
          onDismiss={dismiss}
          onOpenSettings={openSettings}
        />
      ) : null}
    </>
  )
}
