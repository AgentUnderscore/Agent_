import { label } from '../../../../shared/labels'
import type { RemoteProfile, RemoteProfileCredentialState } from '../../../../shared/harness'
import { HintText, MetaText, Row, Stack, Title } from '@/components/common'
import { Button } from '@/components/ui/button'
import { RemoteProfileEditor } from './remote-profile-editor'
import {
  credentialStatusText,
  MAX_REMOTE_PROFILES,
  type RemoteProfileKind
} from './remote-profiles-model'
import {
  SettingsFocusSection,
  SettingsLoadFailure,
  SettingsRowActions,
  SettingsSaveActions
} from './settings-section'
import { ErrorNote } from './updates-settings-rows'
import { useRemoteParticipants, type RemoteParticipantsController } from './use-remote-profiles'

function kindLabel(kind: RemoteProfileKind): string {
  return label(kind === 'opencode' ? 'harnesses.remote.openCode' : 'harnesses.remote.a2a')
}

function RemoteProfileRow({
  profile,
  credential,
  disabled,
  editRef,
  onEdit,
  onRemove
}: {
  profile: RemoteProfile
  credential: RemoteProfileCredentialState | undefined
  disabled: boolean
  editRef: (node: HTMLButtonElement | null) => void
  onEdit: (profile: RemoteProfile) => void
  onRemove: (id: string) => void
}): React.JSX.Element {
  const details = [kindLabel(profile.kind), profile.id, credentialStatusText(credential)]
  const editLabel = label('harnesses.remote.edit', { name: profile.name })
  const removeLabel = label('harnesses.remote.remove', { name: profile.name })
  return (
    <li className="flex flex-col gap-2 border-b border-border/60 py-3 last:border-b-0 @[480px]/remote:flex-row @[480px]/remote:items-center @[480px]/remote:justify-between">
      <Stack gap={1} className="min-w-0">
        <Title className="break-words">{profile.name}</Title>
        {details.map((detail) => (
          <MetaText key={detail} as="p" wrap>
            {detail}
          </MetaText>
        ))}
      </Stack>
      <SettingsRowActions
        editLabel={editLabel}
        removeLabel={removeLabel}
        disabled={disabled}
        editRef={editRef}
        onEdit={() => onEdit(profile)}
        onRemove={() => onRemove(profile.id)}
      />
    </li>
  )
}

function RemoteProfileList({
  controller,
  disabled
}: {
  controller: RemoteParticipantsController
  disabled: boolean
}): React.JSX.Element {
  return (
    <ul>
      {controller.profiles.map((profile) => (
        <RemoteProfileRow
          key={profile.id}
          profile={profile}
          credential={controller.credentials[profile.id]}
          disabled={disabled}
          editRef={controller.registerRowAction(profile.id)}
          onEdit={controller.openEditor}
          onRemove={controller.removeProfile}
        />
      ))}
    </ul>
  )
}

function RemoteListActions({
  controller,
  addButtonRef,
  editorOpen,
  disabled
}: {
  controller: RemoteParticipantsController
  addButtonRef: React.RefObject<HTMLButtonElement | null>
  editorOpen: boolean
  disabled: boolean
}): React.JSX.Element {
  const atLimit = controller.profiles.length >= MAX_REMOTE_PROFILES
  const needsRefresh =
    (controller.saveUncertain || controller.credentialStale) && !controller.refreshError
  return (
    <div className="flex flex-col gap-2 @[480px]/remote:flex-row @[480px]/remote:flex-wrap @[480px]/remote:items-center">
      <Button
        ref={addButtonRef}
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled || editorOpen || atLimit}
        onClick={() => controller.openEditor(null)}
      >
        {label('harnesses.remote.add')}
      </Button>
      <SettingsSaveActions
        saving={controller.saving}
        saveDisabled={disabled || editorOpen || !controller.dirty || controller.saveUncertain}
        secondaryDisabled={disabled || editorOpen || !controller.dirty}
        secondaryBusy={controller.saving}
        saveLabel={label('harnesses.remote.save')}
        savingLabel={label('harnesses.remote.saving')}
        secondaryLabel={label('harnesses.remote.cancelChanges')}
        onSave={controller.save}
        onSecondary={controller.cancelChanges}
      />
      {needsRefresh ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || editorOpen}
          aria-busy={controller.refreshing || undefined}
          onClick={() => void controller.refresh()}
        >
          {label('harnesses.remote.refresh')}
        </Button>
      ) : null}
    </div>
  )
}

function RemoteRefreshFailure({
  refreshing,
  disabled,
  onRetry
}: {
  refreshing: boolean
  disabled: boolean
  onRetry: () => Promise<void>
}): React.JSX.Element {
  return (
    <Stack gap={2}>
      <ErrorNote text={label('harnesses.remote.refreshError')} />
      <Row wrap>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          aria-busy={refreshing || undefined}
          onClick={() => void onRetry()}
        >
          {label('settings.updates.retry')}
        </Button>
      </Row>
    </Stack>
  )
}

function RemoteProfilesBody({
  view,
  addButtonRef
}: {
  view: RemoteParticipantsController
  addButtonRef: React.RefObject<HTMLButtonElement | null>
}): React.JSX.Element {
  const editorOpen = view.editor !== null
  const disabled = view.saving || view.refreshing || view.credentialPending !== null
  const atLimit = view.profiles.length >= MAX_REMOTE_PROFILES
  return (
    <Stack gap={2}>
      {view.profiles.length === 0 && !editorOpen ? (
        <MetaText as="p" wrap>
          {label('harnesses.remote.empty')}
        </MetaText>
      ) : null}
      {view.profiles.length > 0 ? (
        <RemoteProfileList controller={view} disabled={disabled || editorOpen} />
      ) : null}
      {view.editor ? <RemoteProfileEditor controller={view} disabled={disabled} /> : null}
      {view.reconciled && view.dirty ? (
        <MetaText as="p" wrap>
          {label('harnesses.remote.reconcile')}
        </MetaText>
      ) : null}
      {view.droppedIds.length > 0 ? (
        <HintText className="p-0">{label('harnesses.remote.credentialDrop')}</HintText>
      ) : null}
      <RemoteListActions
        controller={view}
        addButtonRef={addButtonRef}
        editorOpen={editorOpen}
        disabled={disabled}
      />
      {atLimit ? <HintText className="p-0">{label('harnesses.remote.limit')}</HintText> : null}
      {view.saveUncertain ? <ErrorNote text={label('harnesses.remote.saveUncertain')} /> : null}
      {view.refreshError ? (
        <RemoteRefreshFailure
          refreshing={view.refreshing}
          disabled={disabled || editorOpen}
          onRetry={view.refresh}
        />
      ) : null}
    </Stack>
  )
}

/** Remote OpenCode and A2A participant profiles under Settings > Harnesses. */
export function RemoteParticipantsSettings(): React.JSX.Element {
  const { statusRef, retryRef, addButtonRef, ...view } = useRemoteParticipants()
  const ready = !view.loading && view.loadError === null
  return (
    <SettingsFocusSection
      title={label('harnesses.remote.title')}
      containerClass="@container/remote"
      focusRef={statusRef}
      stacked
      announcement={view.announcement}
    >
      {view.loading ? (
        <MetaText as="p" role="status" wrap>
          {label('harnesses.remote.loading')}
        </MetaText>
      ) : null}
      {!view.loading && view.loadError !== null ? (
        <SettingsLoadFailure
          text={label('harnesses.remote.loadError')}
          detail={view.loadError}
          retryRef={retryRef}
          onRetry={view.activateRetry}
        />
      ) : null}
      {ready ? <RemoteProfilesBody view={view} addButtonRef={addButtonRef} /> : null}
    </SettingsFocusSection>
  )
}
