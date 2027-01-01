import { useId, useState } from 'react'
import { label } from '../../../../shared/labels'
import type { RemoteProfileCredentialState } from '../../../../shared/harness'
import { FieldLabel, HintText, MetaText, Row, Stack } from '@/components/common'
import { Button } from '@/components/ui/button'
import {
  credentialStatusText,
  type RemoteAuth,
  type RemoteProfileKind
} from './remote-profiles-model'
import { SettingsField } from './settings-field'
import { ErrorNote } from './updates-settings-rows'

function secretLabel(auth: RemoteAuth): string {
  return label(auth === 'basic' ? 'harnesses.remote.password' : 'harnesses.remote.token')
}

function setButtonLabel(auth: RemoteAuth, pending: 'set' | 'clear' | null): string {
  if (pending === 'set') return label('harnesses.remote.settingCredential')
  return label(auth === 'basic' ? 'harnesses.remote.setPassword' : 'harnesses.remote.setToken')
}

function clearButtonLabel(kind: RemoteProfileKind, pending: 'set' | 'clear' | null): string {
  if (pending === 'clear') return label('harnesses.remote.clearingCredential')
  return label(kind === 'a2a' ? 'harnesses.remote.clearToken' : 'harnesses.remote.clearPassword')
}

function CredentialStatus({
  credential
}: {
  credential: RemoteProfileCredentialState | undefined
}): React.JSX.Element {
  return (
    <Stack gap={1}>
      <FieldLabel>{label('harnesses.remote.credential')}</FieldLabel>
      <MetaText as="p" wrap>
        {credentialStatusText(credential)}
      </MetaText>
    </Stack>
  )
}

/** Write-only credential field, set and clear controls below the authentication choice. */
export function RemoteProfileCredential({
  kind,
  auth,
  credential,
  error,
  pending,
  disabled,
  onSet,
  onClear
}: {
  kind: RemoteProfileKind
  auth: RemoteAuth
  credential: RemoteProfileCredentialState | undefined
  error: string | null
  pending: 'set' | 'clear' | null
  disabled: boolean
  onSet: (secret: string) => Promise<boolean>
  onClear: () => Promise<boolean>
}): React.JSX.Element {
  const id = useId()
  const [secret, setSecret] = useState('')
  const configured = credential?.configured === true
  const needsSecret = auth === 'basic' || auth === 'bearer'
  const settle = (run: () => Promise<boolean>): void => {
    void run().then((applied) => {
      if (applied) setSecret('')
    })
  }
  return (
    <Stack gap={2}>
      <CredentialStatus credential={credential} />
      <HintText className="p-0">{label('harnesses.remote.credentialImmediate')}</HintText>
      {needsSecret ? (
        <SettingsField
          id={`${id}-secret`}
          labelText={secretLabel(auth)}
          type="password"
          autoComplete="new-password"
          spellCheck={false}
          value={secret}
          error={error ?? undefined}
          disabled={disabled}
          onChange={setSecret}
        />
      ) : error !== null ? (
        <ErrorNote text={error} />
      ) : null}
      {needsSecret || configured ? (
        <Row wrap>
          {needsSecret ? (
            <Button
              type="button"
              size="sm"
              disabled={disabled}
              aria-busy={pending === 'set' || undefined}
              onClick={() => settle(() => onSet(secret))}
            >
              {setButtonLabel(auth, pending)}
            </Button>
          ) : null}
          {configured ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled}
              aria-busy={pending === 'clear' || undefined}
              onClick={() => settle(onClear)}
            >
              {clearButtonLabel(kind, pending)}
            </Button>
          ) : null}
        </Row>
      ) : null}
    </Stack>
  )
}
