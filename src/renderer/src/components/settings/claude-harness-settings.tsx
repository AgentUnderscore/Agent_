import { useId, useState } from 'react'
import { label } from '../../../../shared/labels'
import {
  CLAUDE_INSTALL_COMMAND,
  CLAUDE_INSTALL_COMMAND_UNIX,
  CLAUDE_INSTALL_URL,
  CLAUDE_LOGIN_COMMAND,
  CLAUDE_MIN_VERSION,
  type HarnessStatus
} from '../../../../shared/harness'
import { LabeledField, MetaText, Row, Stack } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useHarnessStore, type HarnessAction, type HarnessError } from '@/stores/harness-store'
import { ErrorNote } from './updates-settings-rows'
import { SettingsSection } from './settings-section'
import { harnessCopy, type HarnessSectionConfig } from './harness-settings-config'
import { InfoRow, InstallHelp, VersionSection } from './harness-settings-parts'

const CLAUDE_CONFIG: HarnessSectionConfig = {
  id: 'claude',
  installCommands: [
    { labelKey: 'harnesses.claude.installCommand', command: CLAUDE_INSTALL_COMMAND },
    { labelKey: 'harnesses.claude.installCommandUnix', command: CLAUDE_INSTALL_COMMAND_UNIX }
  ],
  installUrl: CLAUDE_INSTALL_URL,
  minVersion: CLAUDE_MIN_VERSION,
  copy: harnessCopy('claude')
}

function AuthRows({ status }: { status: HarnessStatus }): React.JSX.Element {
  const auth = status.auth
  if (!auth) {
    return (
      <InfoRow title={label('harnesses.claude.authentication')}>
        {label('harnesses.claude.authUnavailable')}
      </InfoRow>
    )
  }
  const details: Array<{ title: string; value: string }> = []
  const addDetail = (title: string, value: string | undefined): void => {
    const trimmed = value?.trim()
    if (trimmed) details.push({ title, value: trimmed })
  }
  if (auth.authenticated) {
    addDetail(label('harnesses.claude.email'), auth.email)
    addDetail(label('harnesses.claude.subscription'), auth.subscriptionType)
    addDetail(label('harnesses.claude.method'), auth.method)
    addDetail(label('harnesses.claude.provider'), auth.provider)
    addDetail(label('harnesses.claude.detail'), auth.detail)
  }
  return (
    <Stack gap={2}>
      <InfoRow title={label('harnesses.claude.authentication')}>
        {auth.authenticated
          ? label('harnesses.claude.authenticated')
          : label('harnesses.claude.unauthenticated')}
      </InfoRow>
      {details.map((detail) => (
        <InfoRow key={detail.title} title={detail.title}>
          {detail.value}
        </InfoRow>
      ))}
      {!auth.authenticated ? (
        <Stack gap={1}>
          <InstallHelp
            commands={[
              {
                labelText: label('harnesses.claude.loginCommand'),
                command: CLAUDE_LOGIN_COMMAND
              }
            ]}
          />
          <MetaText as="p" wrap>
            {label('harnesses.claude.loginHint')}
          </MetaText>
        </Stack>
      ) : null}
      {auth.error ? (
        <ErrorNote text={label('harnesses.claude.authError')} detail={auth.error} />
      ) : null}
    </Stack>
  )
}

function PathSection({
  status,
  error,
  action
}: {
  status: HarnessStatus
  error: HarnessError | null
  action: HarnessAction | null
}): React.JSX.Element {
  const [draft, setDraft] = useState('')
  const id = useId()
  const pathErrorId = `${id}-path-error`
  const pathError = error?.source === 'setPath' ? error : null
  const locked = action !== null || status.updating || status.health === 'checking'
  const saving = action === 'setPath'
  const detected = status.path?.trim() ? status.path : label('harnesses.claude.pathMissing')

  const applyPath = async (path: string | null): Promise<void> => {
    if (locked) return
    await useHarnessStore.getState().setClaudePath(path)
    if (useHarnessStore.getState().errors.claude?.source !== 'setPath') setDraft('')
  }
  const save = (): void => {
    const trimmed = draft.trim()
    if (trimmed === '' || locked) return
    void applyPath(trimmed)
  }
  return (
    <Stack gap={2}>
      <InfoRow title={label('harnesses.claude.path')}>{detected}</InfoRow>
      <LabeledField as="label" label={label('harnesses.claude.manualPath')}>
        <Input
          value={draft}
          disabled={locked}
          aria-invalid={pathError ? true : undefined}
          aria-describedby={pathError ? pathErrorId : undefined}
          onChange={(event) => setDraft(event.target.value)}
        />
      </LabeledField>
      {pathError ? (
        <ErrorNote
          id={pathErrorId}
          text={label('harnesses.claude.pathError')}
          detail={pathError.message}
        />
      ) : null}
      <Row wrap>
        <Button
          type="button"
          size="sm"
          disabled={locked || draft.trim() === ''}
          aria-busy={saving || undefined}
          onClick={save}
        >
          {saving ? label('harnesses.claude.savingPath') : label('harnesses.claude.savePath')}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={locked}
          aria-busy={saving || undefined}
          onClick={() => void applyPath(null)}
        >
          {label('harnesses.claude.clearPath')}
        </Button>
      </Row>
    </Stack>
  )
}

function ClaudeAccessSection({
  status,
  error,
  action
}: {
  status: HarnessStatus
  error: HarnessError | null
  action: HarnessAction | null
}): React.JSX.Element {
  return (
    <SettingsSection title={label('harnesses.claude.accessSection')}>
      <AuthRows status={status} />
      <PathSection status={status} error={error} action={action} />
      <MetaText as="p" wrap>
        {label('harnesses.claude.hostingNote')}
      </MetaText>
    </SettingsSection>
  )
}

/** Claude version, authentication and executable-path settings sections. */
export function ClaudeHarnessSections({
  status,
  error,
  action,
  loading,
  loadError
}: {
  status: HarnessStatus | null
  error: HarnessError | null
  action: HarnessAction | null
  loading: boolean
  loadError: string | null
}): React.JSX.Element {
  return (
    <>
      <VersionSection
        config={CLAUDE_CONFIG}
        status={status}
        error={error}
        action={action}
        loading={loading}
        loadError={loadError}
      />
      {status ? <ClaudeAccessSection status={status} error={error} action={action} /> : null}
    </>
  )
}
