import { label } from '../../../../shared/labels'
import type { HarnessId, HarnessStatus } from '../../../../shared/harness'
import { MetaText, Row, Stack, WrapText } from '@/components/common'
import { Button } from '@/components/ui/button'
import { useHarnessStore, type HarnessAction, type HarnessError } from '@/stores/harness-store'
import { ErrorNote } from './updates-settings-rows'
import { SettingsSection } from './settings-section'
import type { HarnessCopy, HarnessSectionConfig } from './harness-settings-config'

/** When to use: showing one labelled value row inside a harness settings section. */
export function InfoRow({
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

function healthText(status: HarnessStatus, copy: HarnessCopy): string {
  if (status.health === 'checking') return label(copy.checking)
  if (status.health === 'error') return label(copy.probeError)
  if (status.health === 'ok') return label(copy.upToDate)
  if (status.health === 'update-required') {
    return label(copy.updateRequired, {
      version: status.version ?? '',
      minimum: status.minimumVersion
    })
  }
  if (status.health === 'update-available') {
    return label(copy.updateAvailable, {
      version: status.version ?? '',
      latest: status.latestVersion ?? ''
    })
  }
  return label(copy.missing)
}

function HealthStatus({
  status,
  copy
}: {
  status: HarnessStatus
  copy: HarnessCopy
}): React.JSX.Element | null {
  if (status.health === 'error') return null
  const checking = status.health === 'checking'
  return (
    <Stack gap={1}>
      <WrapText as="p" role={checking ? 'status' : undefined} className="font-medium">
        {healthText(status, copy)}
      </WrapText>
      {status.health === 'missing' ? (
        <MetaText as="p" wrap>
          {label(copy.missingDetail)}
        </MetaText>
      ) : null}
    </Stack>
  )
}

function VersionRows({
  status,
  copy
}: {
  status: HarnessStatus
  copy: HarnessCopy
}): React.JSX.Element {
  const checking = status.health === 'checking'
  const installed = checking
    ? label(copy.versionPending)
    : status.installed && status.version
      ? status.version
      : status.health === 'error'
        ? label(copy.versionUnknown)
        : label(copy.notInstalled)
  const latest = checking
    ? label(copy.versionPending)
    : (status.latestVersion ?? label(copy.latestUnavailable))
  return (
    <Stack gap={2}>
      <InfoRow title={label(copy.installedVersion)}>{installed}</InfoRow>
      <InfoRow title={label(copy.minimumVersion)}>{status.minimumVersion}</InfoRow>
      <InfoRow title={label(copy.latestVersion)}>{latest}</InfoRow>
    </Stack>
  )
}

/** Labelled, focusable code/output block for one install or sign-in command. */
export function InstallHelp({
  commands
}: {
  commands: Array<{ labelText: string; command: string }>
}): React.JSX.Element {
  return (
    <Stack gap={2}>
      {commands.map(({ labelText, command }) => (
        <Stack key={labelText} gap={1}>
          <span className="font-medium">{labelText}</span>
          <pre
            tabIndex={0}
            aria-label={labelText}
            className="rounded-md border border-border/60 bg-muted/30 p-2 font-mono text-xs break-all whitespace-pre-wrap"
          >
            {command}
          </pre>
        </Stack>
      ))}
    </Stack>
  )
}

function harnessLocked(id: HarnessId): boolean {
  const state = useHarnessStore.getState()
  return state.actions[id] !== null || state.snapshot?.[id]?.updating === true
}

function runRefresh(id: HarnessId): void {
  if (harnessLocked(id)) return
  void useHarnessStore.getState().refresh(id)
}

function runUpgrade(id: HarnessId): void {
  if (harnessLocked(id)) return
  void useHarnessStore.getState().upgrade(id)
}

function installHelpCommands(
  config: HarnessSectionConfig
): Array<{ labelText: string; command: string }> {
  return config.installCommands.map((item) => ({
    labelText: label(item.labelKey),
    command: item.command
  }))
}

function HealthActions({
  config,
  status,
  action
}: {
  config: HarnessSectionConfig
  status: HarnessStatus
  action: HarnessAction | null
}): React.JSX.Element {
  const checking = status.health === 'checking'
  const refreshPending = action === 'refresh'
  const upgradePending = action === 'upgrade' || status.updating
  const locked = action !== null || status.updating || checking
  const missing = status.health === 'missing'
  const outdated = status.health === 'update-required' || status.health === 'update-available'
  return (
    <Stack gap={2}>
      {missing ? <InstallHelp commands={installHelpCommands(config)} /> : null}
      <Row wrap>
        {missing ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              void window.api.openExternal(config.installUrl)
            }}
          >
            {label(config.copy.openInstall)}
          </Button>
        ) : null}
        {outdated ? (
          <Button
            size="sm"
            disabled={locked}
            aria-busy={upgradePending || undefined}
            onClick={() => runUpgrade(config.id)}
          >
            {upgradePending ? label(config.copy.updating) : label(config.copy.update)}
          </Button>
        ) : null}
        <Button
          variant="outline"
          size="sm"
          disabled={locked}
          aria-busy={refreshPending || undefined}
          onClick={() => runRefresh(config.id)}
        >
          {refreshPending ? label(config.copy.checkingAction) : label(config.copy.checkAgain)}
        </Button>
      </Row>
    </Stack>
  )
}

function SnapshotErrors({
  status,
  error,
  copy
}: {
  status: HarnessStatus
  error: HarnessError | null
  copy: HarnessCopy
}): React.JSX.Element {
  return (
    <Stack gap={2}>
      {error !== null && error.source !== 'setPath' ? (
        <ErrorNote
          text={label(error.source === 'upgrade' ? copy.upgradeError : copy.actionError)}
          detail={error.message}
        />
      ) : null}
      {status.probeError !== undefined ? (
        <ErrorNote text={label(copy.probeError)} detail={status.probeError} />
      ) : null}
      {status.latestError !== undefined ? (
        <ErrorNote text={label(copy.latestError)} detail={status.latestError} />
      ) : null}
      {status.upgradeError !== undefined ? (
        <ErrorNote text={label(copy.upgradeError)} detail={status.upgradeError} />
      ) : null}
    </Stack>
  )
}

function LoadFailure({
  error,
  copy,
  retryRef,
  onRetry
}: {
  error: string | null
  copy: HarnessCopy
  retryRef: React.RefObject<HTMLButtonElement | null>
  onRetry: () => void
}): React.JSX.Element {
  return (
    <Stack gap={2}>
      <ErrorNote text={label(copy.actionError)} detail={error} />
      <Row wrap>
        <Button ref={retryRef} variant="outline" size="sm" onClick={onRetry}>
          {label('settings.updates.retry')}
        </Button>
      </Row>
    </Stack>
  )
}

/** When to use: rendering a harness's version, install help and refresh/update controls. */
export function VersionSection({
  config,
  status,
  error,
  action,
  loading,
  loadError,
  focusRef,
  retryRef,
  onRetry
}: {
  config: HarnessSectionConfig
  status: HarnessStatus | null
  error: HarnessError | null
  action: HarnessAction | null
  loading: boolean
  loadError: string | null
  focusRef?: React.RefObject<HTMLDivElement | null>
  retryRef?: React.RefObject<HTMLButtonElement | null>
  onRetry?: () => void
}): React.JSX.Element {
  const minimum = status?.minimumVersion ?? config.minVersion
  return (
    <SettingsSection title={label(config.copy.versionSection)}>
      <div
        ref={focusRef}
        tabIndex={-1}
        aria-label={label(config.copy.versionSection)}
        className="flex min-w-0 flex-col gap-2 rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {status ? (
          <>
            <VersionRows status={status} copy={config.copy} />
            <HealthStatus status={status} copy={config.copy} />
            <HealthActions config={config} status={status} action={action} />
            <SnapshotErrors status={status} error={error} copy={config.copy} />
          </>
        ) : !loading && loadError !== null && retryRef && onRetry ? (
          <LoadFailure error={loadError} copy={config.copy} retryRef={retryRef} onRetry={onRetry} />
        ) : (
          <MetaText as="p" role="status" wrap>
            {label(config.copy.checking)}
          </MetaText>
        )}
      </div>
      <MetaText as="p" wrap>
        {label(config.copy.versionNote, { minimum })}
      </MetaText>
    </SettingsSection>
  )
}
