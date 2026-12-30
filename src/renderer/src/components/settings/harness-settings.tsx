import { label } from '../../../../shared/labels'
import {
  OPENCODE_INSTALL_COMMAND,
  OPENCODE_INSTALL_URL,
  OPENCODE_MIN_VERSION,
  type HarnessSnapshot,
  type HarnessStatus
} from '../../../../shared/harness'
import { MetaText, Row, Stack, WrapText } from '@/components/common'
import { Button } from '@/components/ui/button'
import { useAppStore } from '@/stores/app-store'
import {
  useHarnessStore,
  type HarnessAction,
  type HarnessErrorSource
} from '@/stores/harness-store'
import { HARNESS_SETTINGS_HEADING_ID } from './harness-focus'
import { useRetryFocus } from './retry-focus'
import { ErrorNote } from './updates-settings-rows'
import { SettingsSection } from './settings-section'

function InfoRow({
  title,
  children
}: {
  title: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="grid gap-1 @[480px]/harness:grid-cols-[10rem_1fr] @[480px]/harness:items-baseline @[480px]/harness:gap-3">
      <span className="text-muted-foreground">{title}</span>
      <WrapText as="span">{children}</WrapText>
    </div>
  )
}

function healthText(opencode: HarnessStatus): string {
  if (opencode.health === 'checking') return label('harnesses.opencode.checking')
  if (opencode.health === 'error') return label('harnesses.opencode.probeError')
  if (opencode.health === 'ok') return label('harnesses.opencode.upToDate')
  if (opencode.health === 'update-required') {
    return label('harnesses.opencode.updateRequired', {
      version: opencode.version ?? '',
      minimum: opencode.minimumVersion
    })
  }
  if (opencode.health === 'update-available') {
    return label('harnesses.opencode.updateAvailable', {
      version: opencode.version ?? '',
      latest: opencode.latestVersion ?? ''
    })
  }
  return label('harnesses.opencode.missing')
}

function HealthStatus({ opencode }: { opencode: HarnessStatus }): React.JSX.Element | null {
  if (opencode.health === 'error') return null
  return (
    <Stack gap={1}>
      <WrapText as="p" className="font-medium">
        {healthText(opencode)}
      </WrapText>
      {opencode.health === 'missing' ? (
        <MetaText as="p" wrap>
          {label('harnesses.opencode.missingDetail')}
        </MetaText>
      ) : null}
    </Stack>
  )
}

function VersionRows({ opencode }: { opencode: HarnessStatus }): React.JSX.Element {
  const checking = opencode.health === 'checking'
  const installed = checking
    ? label('harnesses.opencode.versionPending')
    : opencode.installed && opencode.version
      ? opencode.version
      : opencode.health === 'error'
        ? label('harnesses.opencode.versionUnknown')
        : label('harnesses.opencode.notInstalled')
  const latest = checking
    ? label('harnesses.opencode.versionPending')
    : (opencode.latestVersion ?? label('harnesses.opencode.latestUnavailable'))
  return (
    <Stack gap={2}>
      <InfoRow title={label('harnesses.opencode.installedVersion')}>{installed}</InfoRow>
      <InfoRow title={label('harnesses.opencode.minimumVersion')}>
        {opencode.minimumVersion}
      </InfoRow>
      <InfoRow title={label('harnesses.opencode.latestVersion')}>{latest}</InfoRow>
    </Stack>
  )
}

function InstallHelp(): React.JSX.Element {
  const title = label('harnesses.opencode.installCommand')
  return (
    <Stack gap={1}>
      <span className="font-medium">{title}</span>
      <pre
        tabIndex={0}
        aria-label={title}
        className="rounded-md border border-border/60 bg-muted/30 p-2 font-mono text-xs break-all whitespace-pre-wrap"
      >
        {OPENCODE_INSTALL_COMMAND}
      </pre>
    </Stack>
  )
}

function harnessLocked(): boolean {
  const state = useHarnessStore.getState()
  return state.action !== null || state.snapshot?.opencode.updating === true
}

function runRefresh(): void {
  if (harnessLocked()) return
  void useHarnessStore.getState().refresh()
}

function runUpgrade(): void {
  if (harnessLocked()) return
  void useHarnessStore.getState().upgrade()
}

function HealthActions({
  opencode,
  action
}: {
  opencode: HarnessStatus
  action: HarnessAction | null
}): React.JSX.Element {
  const refreshPending = action === 'refresh'
  const upgradePending = action === 'upgrade' || opencode.updating
  const locked = action !== null || opencode.updating
  const missing = opencode.health === 'missing'
  const outdated = opencode.health === 'update-required' || opencode.health === 'update-available'
  return (
    <Stack gap={2}>
      {missing ? <InstallHelp /> : null}
      <Row wrap>
        {missing ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              void window.api.openExternal(OPENCODE_INSTALL_URL)
            }}
          >
            {label('harnesses.opencode.openInstall')}
          </Button>
        ) : null}
        {outdated ? (
          <Button
            size="sm"
            disabled={locked}
            aria-busy={upgradePending || undefined}
            onClick={runUpgrade}
          >
            {upgradePending
              ? label('harnesses.opencode.updating')
              : label('harnesses.opencode.update')}
          </Button>
        ) : null}
        <Button
          variant="outline"
          size="sm"
          disabled={locked}
          aria-busy={refreshPending || undefined}
          onClick={runRefresh}
        >
          {refreshPending
            ? label('harnesses.opencode.checkingAction')
            : label('harnesses.opencode.checkAgain')}
        </Button>
      </Row>
    </Stack>
  )
}

function SnapshotErrors({
  opencode,
  error,
  errorSource
}: {
  opencode: HarnessStatus
  error: string | null
  errorSource: HarnessErrorSource | null
}): React.JSX.Element {
  return (
    <Stack gap={2}>
      {error !== null ? (
        <ErrorNote
          text={
            errorSource === 'upgrade'
              ? label('harnesses.opencode.upgradeError')
              : label('harnesses.opencode.actionError')
          }
          detail={error}
        />
      ) : null}
      {opencode.probeError !== undefined ? (
        <ErrorNote text={label('harnesses.opencode.probeError')} detail={opencode.probeError} />
      ) : null}
      {opencode.latestError !== undefined ? (
        <ErrorNote text={label('harnesses.opencode.latestError')} detail={opencode.latestError} />
      ) : null}
      {opencode.upgradeError !== undefined ? (
        <ErrorNote text={label('harnesses.opencode.upgradeError')} detail={opencode.upgradeError} />
      ) : null}
    </Stack>
  )
}

function LoadFailure({
  error,
  retryRef,
  onRetry
}: {
  error: string | null
  retryRef: React.RefObject<HTMLButtonElement | null>
  onRetry: () => void
}): React.JSX.Element {
  return (
    <Stack gap={2}>
      <ErrorNote text={label('harnesses.opencode.actionError')} detail={error} />
      <Row wrap>
        <Button ref={retryRef} variant="outline" size="sm" onClick={onRetry}>
          {label('settings.updates.retry')}
        </Button>
      </Row>
    </Stack>
  )
}

function VersionSection({
  snapshot,
  error,
  errorSource,
  action,
  loading,
  statusRef,
  retryRef,
  onRetry
}: {
  snapshot: HarnessSnapshot | null
  error: string | null
  errorSource: HarnessErrorSource | null
  action: HarnessAction | null
  loading: boolean
  statusRef: React.RefObject<HTMLDivElement | null>
  retryRef: React.RefObject<HTMLButtonElement | null>
  onRetry: () => void
}): React.JSX.Element {
  const opencode = snapshot?.opencode ?? null
  const minimum = opencode?.minimumVersion ?? OPENCODE_MIN_VERSION
  return (
    <SettingsSection title={label('harnesses.opencode.versionSection')}>
      <div
        ref={statusRef}
        tabIndex={-1}
        aria-label={label('harnesses.opencode.versionSection')}
        className="flex min-w-0 flex-col gap-2 rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {opencode ? (
          <>
            <VersionRows opencode={opencode} />
            <HealthStatus opencode={opencode} />
            <HealthActions opencode={opencode} action={action} />
            <SnapshotErrors opencode={opencode} error={error} errorSource={errorSource} />
          </>
        ) : loading || error === null ? (
          <MetaText as="p" role="status" wrap>
            {label('harnesses.opencode.checking')}
          </MetaText>
        ) : (
          <LoadFailure error={error} retryRef={retryRef} onRetry={onRetry} />
        )}
      </div>
      <MetaText as="p" wrap>
        {label('harnesses.opencode.versionNote', { minimum })}
      </MetaText>
    </SettingsSection>
  )
}

function ConnectionSection(): React.JSX.Element {
  const status = useAppStore((state) => state.status)
  return (
    <SettingsSection title={label('settings.general.connection')}>
      <InfoRow title={label('settings.general.status')}>{status.status}</InfoRow>
      {status.url ? <InfoRow title={label('settings.general.url')}>{status.url}</InfoRow> : null}
      {status.version ? (
        <InfoRow title={label('settings.general.serverVersion')}>{status.version}</InfoRow>
      ) : null}
      {status.error ? (
        <InfoRow title={label('settings.general.error')}>{status.error}</InfoRow>
      ) : null}
    </SettingsSection>
  )
}

/** OpenCode harness connection, version and update pane under Settings. */
export function HarnessSettings(): React.JSX.Element {
  const snapshot = useHarnessStore((state) => state.snapshot)
  const error = useHarnessStore((state) => state.error)
  const errorSource = useHarnessStore((state) => state.errorSource)
  const action = useHarnessStore((state) => state.action)
  const loading = useHarnessStore((state) => state.loading)
  const showRetry = snapshot === null && error !== null && !loading
  const { statusRef, retryRef, activateRetry } = useRetryFocus(loading, showRetry, () => {
    void useHarnessStore.getState().retryLoad()
  })
  return (
    <div className="@container/harness">
      <Stack gap={4}>
        <Stack gap={1}>
          <h2
            id={HARNESS_SETTINGS_HEADING_ID}
            tabIndex={-1}
            className="text-sm font-medium outline-none"
          >
            {label('harnesses.opencode.title')}
          </h2>
          <MetaText as="p" wrap>
            {label('harnesses.opencode.hint')}
          </MetaText>
        </Stack>
        <VersionSection
          snapshot={snapshot}
          error={error}
          errorSource={errorSource}
          action={action}
          loading={loading}
          statusRef={statusRef}
          retryRef={retryRef}
          onRetry={activateRetry}
        />
        <ConnectionSection />
      </Stack>
    </div>
  )
}
