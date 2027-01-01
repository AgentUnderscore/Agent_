import { useEffect, useId, useRef } from 'react'
import { label } from '../../../../shared/labels'
import { HintText, LabeledField, Row, SelectField, Stack, Title } from '@/components/common'
import type { SelectOption } from '@/components/common/select-field'
import { Button } from '@/components/ui/button'
import type { RemoteAuth, RemoteDraftField, RemoteProfileKind } from './remote-profiles-model'
import { RemoteProfileCredential } from './remote-profile-credential'
import { SettingsField } from './settings-field'
import { SETTINGS_INLINE_EDITOR_CLASS } from './settings-section'
import { ErrorNote } from './updates-settings-rows'
import type { RemoteEditorState } from './use-remote-editor'
import type { RemoteParticipantsController } from './use-remote-profiles'

const KIND_OPTIONS: SelectOption<RemoteProfileKind>[] = [
  { value: 'opencode', label: label('harnesses.remote.openCode') },
  { value: 'a2a', label: label('harnesses.remote.a2a') }
]

const AUTH_OPTIONS: Record<RemoteProfileKind, SelectOption<RemoteAuth>[]> = {
  opencode: [
    { value: 'none', label: label('harnesses.remote.authNone') },
    { value: 'basic', label: label('harnesses.remote.authBasic') }
  ],
  a2a: [
    { value: 'none', label: label('harnesses.remote.authNone') },
    { value: 'bearer', label: label('harnesses.remote.authBearer') }
  ]
}

const SELECT_CLASS = 'w-56 max-w-full'

interface FieldRefs {
  name: React.RefObject<HTMLInputElement | null>
  id: React.RefObject<HTMLInputElement | null>
  baseUrl: React.RefObject<HTMLInputElement | null>
  cardPath: React.RefObject<HTMLInputElement | null>
}

function RemoteIdentityFields({
  baseId,
  editor,
  identityLocked,
  disabled,
  refs,
  controller
}: {
  baseId: string
  editor: RemoteEditorState
  identityLocked: boolean
  disabled: boolean
  refs: FieldRefs
  controller: RemoteParticipantsController
}): React.JSX.Element {
  const { draft, errors } = editor
  const lockedHintId = identityLocked ? `${baseId}-id-hint` : undefined
  return (
    <>
      <SettingsField
        id={`${baseId}-name`}
        labelText={label('harnesses.remote.name')}
        error={errors.name}
        value={draft.name}
        inputRef={refs.name}
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        onChange={(value) => controller.changeDraft({ name: value })}
      />
      <SettingsField
        id={`${baseId}-id`}
        labelText={label('harnesses.remote.id')}
        hint={identityLocked ? label('harnesses.remote.identityLocked') : undefined}
        error={errors.id}
        value={draft.id}
        inputRef={refs.id}
        readOnly={identityLocked}
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        onChange={(value) => controller.changeDraft({ id: value })}
      />
      <LabeledField as="div" label={label('harnesses.remote.kind')}>
        <SelectField
          value={draft.kind}
          options={KIND_OPTIONS}
          ariaLabel={label('harnesses.remote.kind')}
          describedBy={lockedHintId}
          disabled={disabled || identityLocked}
          size="sm"
          className={SELECT_CLASS}
          onChange={controller.changeKind}
        />
      </LabeledField>
    </>
  )
}

/**
 * Endpoint fields for one remote profile. The base URL stays a single-line
 * input that scrolls long values instead of wrapping; SettingsField has no
 * wrapping single-line primitive.
 */
function RemoteEndpointFields({
  baseId,
  editor,
  disabled,
  refs,
  controller
}: {
  baseId: string
  editor: RemoteEditorState
  disabled: boolean
  refs: FieldRefs
  controller: RemoteParticipantsController
}): React.JSX.Element {
  const { draft, errors } = editor
  return (
    <>
      <SettingsField
        id={`${baseId}-url`}
        labelText={label('harnesses.remote.baseUrl')}
        hint={label('harnesses.remote.baseUrlHint')}
        error={errors.baseUrl}
        value={draft.baseUrl}
        inputRef={refs.baseUrl}
        type="url"
        inputMode="url"
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        onChange={(value) => controller.changeDraft({ baseUrl: value })}
      />
      {draft.kind === 'a2a' ? (
        <SettingsField
          id={`${baseId}-card`}
          labelText={label('harnesses.remote.cardPath')}
          error={errors.cardPath}
          value={draft.cardPath}
          inputRef={refs.cardPath}
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          onChange={(value) => controller.changeDraft({ cardPath: value })}
        />
      ) : null}
    </>
  )
}

function RemoteAuthFields({
  editor,
  authNeedsCredential,
  disabled,
  controller
}: {
  editor: RemoteEditorState
  authNeedsCredential: boolean
  disabled: boolean
  controller: RemoteParticipantsController
}): React.JSX.Element {
  const { draft } = editor
  return (
    <>
      <LabeledField as="div" label={label('harnesses.remote.auth')}>
        <SelectField
          value={draft.auth}
          options={AUTH_OPTIONS[draft.kind]}
          ariaLabel={label('harnesses.remote.auth')}
          disabled={disabled}
          size="sm"
          className={SELECT_CLASS}
          onChange={controller.changeAuth}
        />
      </LabeledField>
      {draft.auth === 'basic' ? (
        <HintText className="p-0">{label('harnesses.remote.basicUsername')}</HintText>
      ) : null}
      {authNeedsCredential ? (
        <HintText className="p-0">{label('harnesses.remote.authRequired')}</HintText>
      ) : null}
    </>
  )
}

function RemoteCredentialBlock({
  editor,
  credentialReady,
  credentialPending,
  disabled,
  controller
}: {
  editor: RemoteEditorState
  credentialReady: boolean
  credentialPending: 'set' | 'clear' | null
  disabled: boolean
  controller: RemoteParticipantsController
}): React.JSX.Element {
  if (!credentialReady || editor.editingId === null) {
    return <HintText className="p-0">{label('harnesses.remote.credentialSaveFirst')}</HintText>
  }
  const profileId = editor.editingId
  return (
    <RemoteProfileCredential
      key={editor.openId}
      kind={editor.draft.kind}
      auth={editor.draft.auth}
      credential={controller.credentials[profileId]}
      error={editor.credentialError}
      pending={credentialPending}
      disabled={disabled || credentialPending !== null}
      onSet={(value) => controller.setCredential(profileId, value)}
      onClear={() => controller.clearCredential(profileId)}
    />
  )
}

function focusInvalidField(field: RemoteDraftField | null, refs: FieldRefs): void {
  if (field === 'name') refs.name.current?.focus()
  else if (field === 'id') refs.id.current?.focus()
  else if (field === 'baseUrl') refs.baseUrl.current?.focus()
  else if (field === 'cardPath') refs.cardPath.current?.focus()
}

function RemoteEditorFields({
  baseId,
  editor,
  refs,
  disabled,
  controller
}: {
  baseId: string
  editor: RemoteEditorState
  refs: FieldRefs
  disabled: boolean
  controller: RemoteParticipantsController
}): React.JSX.Element {
  const savedCredential =
    editor.editingId === null ? undefined : controller.credentials[editor.editingId]
  const authNeedsCredential = editor.draft.auth !== 'none' && savedCredential?.configured !== true
  return (
    <Stack gap={2}>
      <RemoteIdentityFields
        baseId={baseId}
        editor={editor}
        identityLocked={controller.identityLocked}
        disabled={disabled}
        refs={refs}
        controller={controller}
      />
      <RemoteEndpointFields
        baseId={baseId}
        editor={editor}
        disabled={disabled}
        refs={refs}
        controller={controller}
      />
      <RemoteAuthFields
        editor={editor}
        authNeedsCredential={authNeedsCredential}
        disabled={disabled}
        controller={controller}
      />
      <RemoteCredentialBlock
        editor={editor}
        credentialReady={controller.credentialReady}
        credentialPending={controller.credentialPending}
        disabled={disabled}
        controller={controller}
      />
    </Stack>
  )
}

function RemoteEditorFooter({
  disabled,
  onCancel
}: {
  disabled: boolean
  onCancel: () => void
}): React.JSX.Element {
  return (
    <Row wrap>
      <Button type="submit" size="sm" disabled={disabled}>
        {label('harnesses.remote.apply')}
      </Button>
      <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={onCancel}>
        {label('harnesses.remote.cancelEdit')}
      </Button>
    </Row>
  )
}

/** Inline editor for one staged remote participant profile and its credential. */
export function RemoteProfileEditor({
  controller,
  disabled
}: {
  controller: RemoteParticipantsController
  disabled: boolean
}): React.JSX.Element | null {
  const editor = controller.editor
  const baseId = useId()
  const nameRef = useRef<HTMLInputElement>(null)
  const idRef = useRef<HTMLInputElement>(null)
  const baseUrlRef = useRef<HTMLInputElement>(null)
  const cardPathRef = useRef<HTMLInputElement>(null)
  const refs: FieldRefs = { name: nameRef, id: idRef, baseUrl: baseUrlRef, cardPath: cardPathRef }

  useEffect(() => {
    nameRef.current?.focus()
  }, [])

  if (!editor) return null
  const heading = label(
    editor.editingId === null ? 'harnesses.remote.newProfile' : 'harnesses.remote.editProfile'
  )
  return (
    <form
      noValidate
      className={SETTINGS_INLINE_EDITOR_CLASS}
      onSubmit={(event) => {
        event.preventDefault()
        focusInvalidField(controller.applyEditor(), refs)
      }}
    >
      <Title as="h3">{heading}</Title>
      <RemoteEditorFields
        baseId={baseId}
        editor={editor}
        refs={refs}
        disabled={disabled}
        controller={controller}
      />
      {editor.errors.limit ? <ErrorNote text={editor.errors.limit} /> : null}
      <RemoteEditorFooter disabled={disabled} onCancel={controller.cancelEdit} />
    </form>
  )
}
