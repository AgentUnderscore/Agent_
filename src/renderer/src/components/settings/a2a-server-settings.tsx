import { useState } from 'react'
import { label } from '../../../../shared/labels'
import {
  HintText,
  LabeledField,
  MetaText,
  Row,
  SelectField,
  Stack,
  ToggleSwitch
} from '@/components/common'
import type { SelectOption } from '@/components/common/select-field'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import { isA2aDraftDirty } from './a2a-server-model'
import { A2aExposuresBlock } from './a2a-server-exposures'
import { A2aStatusBlock } from './a2a-server-status'
import { ErrorNote } from './updates-settings-rows'
import { SettingsFocusSection, SettingsSaveActions } from './settings-section'
import { useA2aServer } from './use-a2a-server'

type A2aController = ReturnType<typeof useA2aServer>
type A2aLoaded = NonNullable<A2aController['loaded']>
type Mode = A2aLoaded['draft']['mode']
type CopySource = 'token' | 'url'
type A2aReadyView = Omit<
  A2aController,
  | 'statusRef'
  | 'retryRef'
  | 'activateRetry'
  | 'loading'
  | 'loadError'
  | 'targetsError'
  | 'loaded'
  | 'retry'
  | 'addButtonRef'
  | 'announcement'
  | 'setAnnouncement'
>

const MODE_OPTIONS: SelectOption<Mode>[] = [
  { value: 'loopback', label: label('settings.a2a.loopback') },
  { value: 'lan', label: label('settings.a2a.lan') }
]

function LoadFailure({
  loadError,
  targetsError,
  retryRef,
  onRetry
}: {
  loadError: string | null
  targetsError: string | null
  retryRef: React.RefObject<HTMLButtonElement | null>
  onRetry: () => void
}): React.JSX.Element {
  return (
    <Stack gap={2}>
      {loadError !== null ? (
        <ErrorNote text={label('settings.a2a.loadError')} detail={loadError} />
      ) : null}
      {targetsError !== null ? (
        <ErrorNote text={label('settings.a2a.targetsError')} detail={targetsError} />
      ) : null}
      <Row wrap>
        <Button ref={retryRef} type="button" variant="outline" size="sm" onClick={onRetry}>
          {label('settings.updates.retry')}
        </Button>
      </Row>
    </Stack>
  )
}

function ServerOptions({
  enabled,
  mode,
  saving,
  onEnabled,
  onMode
}: {
  enabled: boolean
  mode: Mode
  saving: boolean
  onEnabled: (enabled: boolean) => void
  onMode: (mode: Mode) => void
}): React.JSX.Element {
  return (
    <Stack gap={2}>
      <Row wrap className="justify-between">
        <span className="font-medium">{label('settings.a2a.enabled')}</span>
        <ToggleSwitch
          checked={enabled}
          disabled={saving}
          labelText={label('settings.a2a.enabled')}
          onChange={() => onEnabled(!enabled)}
        />
      </Row>
      <LabeledField as="div" label={label('settings.a2a.mode')}>
        <SelectField
          value={mode}
          options={MODE_OPTIONS}
          ariaLabel={label('settings.a2a.mode')}
          disabled={saving}
          className="w-56 max-w-full"
          onChange={onMode}
        />
      </LabeledField>
    </Stack>
  )
}

function TokenBlock({
  baseId,
  token,
  tokenVisible,
  error,
  saving,
  copyError,
  onToggleVisible,
  onChange,
  onGenerate,
  onCopy
}: {
  baseId: string
  token: string
  tokenVisible: boolean
  error: string | undefined
  saving: boolean
  copyError: CopySource | null
  onToggleVisible: () => void
  onChange: (token: string) => void
  onGenerate: () => void
  onCopy: () => void
}): React.JSX.Element {
  const hintId = `${baseId}-token-hint`
  const errorId = `${baseId}-token-error`
  const describedBy = [hintId, error ? errorId : null].filter(Boolean).join(' ')
  return (
    <Stack gap={2}>
      <LabeledField as="div" label={label('settings.a2a.token')}>
        <Input
          id={`${baseId}-token`}
          type={tokenVisible ? 'text' : 'password'}
          value={token}
          disabled={saving}
          aria-label={label('settings.a2a.token')}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          onChange={(event) => onChange(event.target.value)}
        />
      </LabeledField>
      <HintText id={hintId} className="p-0">
        {label('settings.a2a.tokenHint')}
      </HintText>
      {error ? <ErrorNote id={errorId} text={error} /> : null}
      {copyError === 'token' ? <ErrorNote text={label('settings.a2a.copyError')} /> : null}
      <Row wrap>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={saving}
          onClick={onToggleVisible}
        >
          {label(tokenVisible ? 'settings.a2a.hideToken' : 'settings.a2a.showToken')}
        </Button>
        <Button type="button" variant="outline" size="sm" disabled={saving} onClick={onGenerate}>
          {label('settings.a2a.generateToken')}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={saving || token.trim() === ''}
          onClick={onCopy}
        >
          {label('settings.a2a.copyToken')}
        </Button>
      </Row>
    </Stack>
  )
}

function ReadyBody({
  view,
  loaded,
  targetsError,
  tokenVisible,
  onToggleToken,
  addButtonRef
}: {
  view: A2aReadyView
  loaded: A2aLoaded
  targetsError: string | null
  tokenVisible: boolean
  onToggleToken: () => void
  addButtonRef: React.RefObject<HTMLButtonElement | null>
}): React.JSX.Element {
  const { draft, status } = loaded
  const dirty = isA2aDraftDirty(draft, loaded.baseline)
  const locked = view.saving || view.discarding
  return (
    <Stack gap={4}>
      <A2aStatusBlock
        status={status}
        refreshing={view.refreshing}
        saving={locked}
        refreshError={view.refreshError}
        notice={loaded.notice}
        copyError={view.copyError}
        onRefresh={view.refresh}
        copyText={view.copyText}
      />
      {targetsError !== null ? (
        <ErrorNote text={label('settings.a2a.targetsError')} detail={targetsError} />
      ) : null}
      <Separator />
      <ServerOptions
        enabled={draft.enabled}
        mode={draft.mode}
        saving={locked}
        onEnabled={view.changeEnabled}
        onMode={view.changeMode}
      />
      <TokenBlock
        baseId={view.baseId}
        token={draft.token}
        tokenVisible={tokenVisible}
        error={view.errors.token}
        saving={locked}
        copyError={view.copyError}
        onToggleVisible={onToggleToken}
        onChange={view.changeToken}
        onGenerate={view.generateToken}
        onCopy={() => view.copyText(draft.token.trim(), 'token')}
      />
      <Separator />
      <A2aExposuresBlock
        baseId={view.baseId}
        exposures={draft.exposures}
        errors={view.errors.rows}
        saving={locked}
        agents={view.agents}
        teams={view.teams}
        addButtonRef={addButtonRef}
        limitError={view.errors.limit}
        onAdd={view.addExposure}
        onKind={view.changeExposureKind}
        onTarget={view.changeExposureTarget}
        onId={view.changeExposureId}
        onRemove={view.removeExposure}
      />
      <Row wrap>
        <SettingsSaveActions
          saving={view.saving}
          saveDisabled={
            view.saving || view.discarding || view.refreshing || !dirty || !status.available
          }
          secondaryDisabled={view.saving || view.discarding || view.refreshing || !dirty}
          secondaryBusy={view.discarding}
          saveLabel={label('settings.a2a.save')}
          savingLabel={label('settings.a2a.saving')}
          secondaryLabel={label('settings.a2a.discard')}
          onSave={view.save}
          onSecondary={view.discardChanges}
        />
      </Row>
      {view.saveError !== null ? (
        <ErrorNote text={label('settings.a2a.saveError')} detail={view.saveError} />
      ) : null}
      <MetaText as="p" wrap>
        {label('settings.a2a.protocol')}
      </MetaText>
    </Stack>
  )
}

function A2aServerShell({
  statusRef,
  retryRef,
  addButtonRef,
  loading,
  loadError,
  targetsError,
  loaded,
  activateRetry,
  announcement,
  view,
  tokenVisible,
  onToggleToken
}: {
  statusRef: React.RefObject<HTMLDivElement | null>
  retryRef: React.RefObject<HTMLButtonElement | null>
  addButtonRef: React.RefObject<HTMLButtonElement | null>
  loading: boolean
  loadError: string | null
  targetsError: string | null
  loaded: A2aLoaded | null
  activateRetry: () => void
  announcement: string
  view: A2aReadyView
  tokenVisible: boolean
  onToggleToken: () => void
}): React.JSX.Element {
  const failed = loadError !== null || targetsError !== null
  return (
    <SettingsFocusSection
      title={label('settings.a2a.title')}
      containerClass="@container/a2a"
      focusRef={statusRef}
      announcement={announcement}
    >
      {loading ? (
        <MetaText as="p" role="status" wrap>
          {label('settings.a2a.loading')}
        </MetaText>
      ) : loaded ? (
        <ReadyBody
          view={view}
          loaded={loaded}
          targetsError={targetsError}
          tokenVisible={tokenVisible}
          onToggleToken={onToggleToken}
          addButtonRef={addButtonRef}
        />
      ) : failed ? (
        <LoadFailure
          loadError={loadError}
          targetsError={targetsError}
          retryRef={retryRef}
          onRetry={activateRetry}
        />
      ) : null}
    </SettingsFocusSection>
  )
}

/** A2A v1.0 JSON-RPC server settings under Settings > Harnesses. */
export function A2aServerSettings(): React.JSX.Element {
  const {
    statusRef,
    retryRef,
    addButtonRef,
    loading,
    loadError,
    targetsError,
    loaded,
    activateRetry,
    announcement,
    baseId,
    errors,
    agents,
    teams,
    changeEnabled,
    changeMode,
    changeToken,
    generateToken,
    addExposure,
    changeExposureKind,
    changeExposureTarget,
    changeExposureId,
    removeExposure,
    saving,
    discarding,
    saveError,
    save,
    discardChanges,
    refreshing,
    refreshError,
    refresh,
    copyError,
    copyText
  } = useA2aServer()
  const [tokenVisible, setTokenVisible] = useState(false)
  const view: A2aReadyView = {
    baseId,
    errors,
    agents,
    teams,
    changeEnabled,
    changeMode,
    changeToken,
    generateToken,
    addExposure,
    changeExposureKind,
    changeExposureTarget,
    changeExposureId,
    removeExposure,
    saving,
    discarding,
    saveError,
    save,
    discardChanges,
    refreshing,
    refreshError,
    refresh,
    copyError,
    copyText
  }
  return (
    <A2aServerShell
      statusRef={statusRef}
      retryRef={retryRef}
      addButtonRef={addButtonRef}
      loading={loading}
      loadError={loadError}
      targetsError={targetsError}
      loaded={loaded}
      activateRetry={activateRetry}
      announcement={announcement}
      view={view}
      tokenVisible={tokenVisible}
      onToggleToken={() => setTokenVisible((value) => !value)}
    />
  )
}
