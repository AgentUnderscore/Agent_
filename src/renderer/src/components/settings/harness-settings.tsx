import { label } from '../../../../shared/labels'
import {
  CODEX_INSTALL_COMMAND,
  CODEX_INSTALL_URL,
  CODEX_MIN_VERSION,
  OPENCODE_INSTALL_COMMAND,
  OPENCODE_INSTALL_URL,
  OPENCODE_MIN_VERSION
} from '../../../../shared/harness'
import { MetaText, Stack } from '@/components/common'
import { useAppStore } from '@/stores/app-store'
import { useHarnessStore } from '@/stores/harness-store'
import { A2aServerSettings } from './a2a-server-settings'
import { AcpProfilesSettings } from './acp-profiles-settings'
import { ClaudeHarnessSections } from './claude-harness-settings'
import { HARNESS_SETTINGS_HEADING_ID } from './harness-focus'
import { harnessCopy, type HarnessSectionConfig } from './harness-settings-config'
import { VersionSection } from './harness-settings-parts'
import { RemoteParticipantsSettings } from './remote-profiles-settings'
import { useRetryFocus } from './retry-focus'
import { InfoRow, SettingsSection } from './settings-section'

const OPENCODE_CONFIG: HarnessSectionConfig = {
  id: 'opencode',
  installCommands: [
    { labelKey: 'harnesses.opencode.installCommand', command: OPENCODE_INSTALL_COMMAND }
  ],
  installUrl: OPENCODE_INSTALL_URL,
  minVersion: OPENCODE_MIN_VERSION,
  copy: harnessCopy('opencode')
}

const CODEX_CONFIG: HarnessSectionConfig = {
  id: 'codex',
  installCommands: [{ labelKey: 'harnesses.codex.installCommand', command: CODEX_INSTALL_COMMAND }],
  installUrl: CODEX_INSTALL_URL,
  minVersion: CODEX_MIN_VERSION,
  copy: harnessCopy('codex')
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

/** OpenCode, Codex, Claude, ACP and remote participant harness settings under Settings. */
export function HarnessSettings(): React.JSX.Element {
  const snapshot = useHarnessStore((state) => state.snapshot)
  const loadError = useHarnessStore((state) => state.loadError)
  const opencodeAction = useHarnessStore((state) => state.actions.opencode)
  const codexAction = useHarnessStore((state) => state.actions.codex)
  const claudeAction = useHarnessStore((state) => state.actions.claude)
  const opencodeError = useHarnessStore((state) => state.errors.opencode)
  const codexError = useHarnessStore((state) => state.errors.codex)
  const claudeError = useHarnessStore((state) => state.errors.claude)
  const loading = useHarnessStore((state) => state.loading)
  const harnessOrchestrator = useAppStore((state) => state.harnessOrchestrator)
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
        {/* Claude follows the existing Codex pattern: shown once the first snapshot exists. */}
        {snapshot ? (
          <ClaudeHarnessSections
            status={snapshot.claude}
            error={claudeError}
            action={claudeAction}
            loading={loading}
            loadError={null}
          />
        ) : null}
        <AcpProfilesSettings />
        <RemoteParticipantsSettings />
        {harnessOrchestrator ? <A2aServerSettings /> : null}
      </Stack>
    </div>
  )
}
