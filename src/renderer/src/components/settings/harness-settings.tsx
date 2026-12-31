import { label, type LabelKey } from '../../../../shared/labels'
import {
  CODEX_INSTALL_COMMAND,
  CODEX_INSTALL_URL,
  CODEX_MIN_VERSION,
  OPENCODE_INSTALL_COMMAND,
  OPENCODE_INSTALL_URL,
  OPENCODE_MIN_VERSION,
  type HarnessId,
  type HarnessStatus
} from '../../../../shared/harness'
import { MetaText, Row, Stack, WrapText } from '@/components/common'
import { Button } from '@/components/ui/button'
import { useAppStore } from '@/stores/app-store'
import { useHarnessStore, type HarnessAction, type HarnessError } from '@/stores/harness-store'
import { HARNESS_SETTINGS_HEADING_ID } from './harness-focus'
import { useRetryFocus } from './retry-focus'
import { ErrorNote } from './updates-settings-rows'
import { SettingsSection } from './settings-section'

interface HarnessCopy {
  versionSection: LabelKey
  installedVersion: LabelKey
  minimumVersion: LabelKey
  latestVersion: LabelKey
  latestUnavailable: LabelKey
  versionUnknown: LabelKey
  notInstalled: LabelKey
  versionPending: LabelKey
  checking: LabelKey
  probeError: LabelKey
  upToDate: LabelKey
  updateRequired: LabelKey
  updateAvailable: LabelKey
  missing: LabelKey
  missingDetail: LabelKey
  installCommand: LabelKey
  openInstall: LabelKey
  checkAgain: LabelKey
  checkingAction: LabelKey
  update: LabelKey
  updating: LabelKey
  latestError: LabelKey
  actionError: LabelKey
  upgradeError: LabelKey
  versionNote: LabelKey
}

interface HarnessSectionConfig {
  id: HarnessId
  installCommand: string
  installUrl: string
  minVersion: string
  copy: HarnessCopy
}

function harnessCopy(id: HarnessId): HarnessCopy {
  return {
    versionSection: `harnesses.${id}.versionSection`,
    installedVersion: `harnesses.${id}.installedVersion`,
    minimumVersion: `harnesses.${id}.minimumVersion`,
    latestVersion: `harnesses.${id}.latestVersion`,
    latestUnavailable: `harnesses.${id}.latestUnavailable`,
    versionUnknown: `harnesses.${id}.versionUnknown`,
    notInstalled: `harnesses.${id}.notInstalled`,
    versionPending: `harnesses.${id}.versionPending`,
    checking: `harnesses.${id}.checking`,
    probeError: `harnesses.${id}.probeError`,
    upToDate: `harnesses.${id}.upToDate`,
    updateRequired: `harnesses.${id}.updateRequired`,
    updateAvailable: `harnesses.${id}.updateAvailable`,
    missing: `harnesses.${id}.missing`,
    missingDetail: `harnesses.${id}.missingDetail`,
    installCommand: `harnesses.${id}.installCommand`,
    openInstall: `harnesses.${id}.openInstall`,
    checkAgain: `harnesses.${id}.checkAgain`,
    checkingAction: `harnesses.${id}.checkingAction`,
    update: `harnesses.${id}.update`,
    updating: `harnesses.${id}.updating`,
    latestError: `harnesses.${id}.latestError`,
    actionError: `harnesses.${id}.actionError`,
    upgradeError: `harnesses.${id}.upgradeError`,
    versionNote: `harnesses.${id}.versionNote`
  }
}

const OPENCODE_CONFIG: HarnessSectionConfig = {
  id: 'opencode',
  installCommand: OPENCODE_INSTALL_COMMAND,
  installUrl: OPENCODE_INSTALL_URL,
  minVersion: OPENCODE_MIN_VERSION,
  copy: harnessCopy('opencode')
}

const CODEX_CONFIG: HarnessSectionConfig = {
  id: 'codex',
  installCommand: CODEX_INSTALL_COMMAND,
  installUrl: CODEX_INSTALL_URL,
  minVersion: CODEX_MIN_VERSION,
  copy: harnessCopy('codex')
}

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

function InstallHelp({ command, copy }: { command: string; copy: HarnessCopy }): React.JSX.Element {
  const title = label(copy.installCommand)
  return (
    <Stack gap={1}>
      <span className="font-medium">{title}</span>
      <pre
        tabIndex={0}
        aria-label={title}
        className="rounded-md border border-border/60 bg-muted/30 p-2 font-mono text-xs break-all whitespace-pre-wrap"
      >
        {command}
      </pre>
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
      {missing ? <InstallHelp command={config.installCommand} copy={config.copy} /> : null}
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
      {error !== null ? (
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

function VersionSection({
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

/** OpenCode and Codex harness version, update and connection panes under Settings. */
export function HarnessSettings(): React.JSX.Element {
  const snapshot = useHarnessStore((state) => state.snapshot)
  const loadError = useHarnessStore((state) => state.loadError)
  const opencodeAction = useHarnessStore((state) => state.actions.opencode)
  const codexAction = useHarnessStore((state) => state.actions.codex)
  const opencodeError = useHarnessStore((state) => state.errors.opencode)
  const codexError = useHarnessStore((state) => state.errors.codex)
  const loading = useHarnessStore((state) => state.loading)
  const showRetry = snapshot === null && loadError !== null && !loading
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
          config={OPENCODE_CONFIG}
          status={snapshot?.opencode ?? null}
          error={opencodeError}
          action={opencodeAction}
          loading={loading}
          loadError={loadError}
          focusRef={statusRef}
          retryRef={retryRef}
          onRetry={activateRetry}
        />
        <ConnectionSection />
        {snapshot ? (
          <VersionSection
            config={CODEX_CONFIG}
            status={snapshot.codex}
            error={codexError}
            action={codexAction}
            loading={loading}
            loadError={null}
          />
        ) : null}
      </Stack>
    </div>
  )
}
