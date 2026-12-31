import { useId, useState } from 'react'
import { label } from '../../../../shared/labels'
import type { AcpProfile } from '../../../../shared/harness'
import { HintText, LabeledField, MetaText, Row, Stack, Title } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { MAX_ACP_PROFILES, sameAcpProfiles, type AcpProfileDraft } from './acp-profiles-model'
import { ErrorNote } from './updates-settings-rows'
import { SettingsSection } from './settings-section'
import {
  useAcpEditor,
  useAcpProfileLoad,
  useAcpSave,
  type AcpEditorState
} from './use-acp-profiles'

/** Row actions stay inside the row when a profile name is one long token. */
const ROW_ACTION_CLASS =
  'h-auto min-w-0 max-w-full shrink justify-start whitespace-normal wrap-anywhere text-start'

function AcpField({
  id,
  labelText,
  hint,
  error,
  multiline = false,
  value,
  inputRef,
  onChange
}: {
  id: string
  labelText: string
  hint?: string
  error?: string
  multiline?: boolean
  value: string
  inputRef?: React.RefObject<HTMLInputElement | null>
  onChange: (value: string) => void
}): React.JSX.Element {
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined
  const invalid = error ? true : undefined
  return (
    <>
      <LabeledField as="label" label={labelText}>
        {multiline ? (
          <Textarea
            id={id}
            aria-label={labelText}
            aria-invalid={invalid}
            aria-describedby={describedBy}
            value={value}
            rows={3}
            onChange={(event) => onChange(event.target.value)}
          />
        ) : (
          <Input
            ref={inputRef}
            id={id}
            aria-label={labelText}
            aria-invalid={invalid}
            aria-describedby={describedBy}
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
        )}
      </LabeledField>
      {hint ? (
        <HintText id={hintId} className="p-0">
          {hint}
        </HintText>
      ) : null}
      {error ? <ErrorNote id={errorId} text={error} /> : null}
    </>
  )
}

function AcpEditorFields({
  editor,
  nameInputRef,
  onChange
}: {
  editor: AcpEditorState
  nameInputRef: React.RefObject<HTMLInputElement | null>
  onChange: (patch: Partial<AcpProfileDraft>) => void
}): React.JSX.Element {
  const id = useId()
  const { draft, errors } = editor
  return (
    <Stack gap={2}>
      <AcpField
        id={`${id}-name`}
        labelText={label('harnesses.acp.name')}
        error={errors.name}
        value={draft.name}
        inputRef={nameInputRef}
        onChange={(value) => onChange({ name: value })}
      />
      <AcpField
        id={`${id}-id`}
        labelText={label('harnesses.acp.id')}
        error={errors.id}
        value={draft.id}
        onChange={(value) => onChange({ id: value })}
      />
      <AcpField
        id={`${id}-command`}
        labelText={label('harnesses.acp.command')}
        error={errors.command}
        value={draft.command}
        onChange={(value) => onChange({ command: value })}
      />
      <AcpField
        id={`${id}-args`}
        labelText={label('harnesses.acp.args')}
        hint={label('harnesses.acp.argsFormat')}
        error={errors.args}
        value={draft.args}
        multiline
        onChange={(value) => onChange({ args: value })}
      />
      <AcpField
        id={`${id}-env`}
        labelText={label('harnesses.acp.env')}
        hint={label('harnesses.acp.envFormat')}
        error={errors.env}
        value={draft.env}
        multiline
        onChange={(value) => onChange({ env: value })}
      />
    </Stack>
  )
}

function AcpProfileEditor({
  editor,
  nameInputRef,
  onChange,
  onApply,
  onCancel
}: {
  editor: AcpEditorState
  nameInputRef: React.RefObject<HTMLInputElement | null>
  onChange: (patch: Partial<AcpProfileDraft>) => void
  onApply: () => void
  onCancel: () => void
}): React.JSX.Element {
  return (
    <form
      className="flex flex-col gap-2 border-t border-border/60 pt-3"
      onSubmit={(event) => {
        event.preventDefault()
        onApply()
      }}
    >
      <Title as="h3">
        {label(
          editor.editingId === null ? 'harnesses.acp.newProfile' : 'harnesses.acp.editProfile'
        )}
      </Title>
      <AcpEditorFields editor={editor} nameInputRef={nameInputRef} onChange={onChange} />
      {editor.errors.limit ? <ErrorNote text={editor.errors.limit} /> : null}
      <Row wrap>
        <Button type="submit" size="sm">
          {label('harnesses.acp.apply')}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onCancel}>
          {label('harnesses.acp.cancelEdit')}
        </Button>
      </Row>
    </form>
  )
}

function AcpProfileList({
  profiles,
  disabled,
  registerRowAction,
  onEdit,
  onRemove
}: {
  profiles: AcpProfile[]
  disabled: boolean
  registerRowAction: (id: string) => (node: HTMLButtonElement | null) => void
  onEdit: (profile: AcpProfile) => void
  onRemove: (id: string) => void
}): React.JSX.Element {
  return (
    <ul>
      {profiles.map((profile) => (
        <li
          key={profile.id}
          className="flex flex-col gap-2 border-b border-border/60 py-3 last:border-b-0 @[480px]/acp:flex-row @[480px]/acp:items-center @[480px]/acp:justify-between"
        >
          <Stack gap={1} className="min-w-0">
            <Title className="break-words">{profile.name}</Title>
            <MetaText as="p" wrap>
              {profile.id}
            </MetaText>
          </Stack>
          <Row wrap className="min-w-0">
            <Button
              ref={registerRowAction(profile.id)}
              type="button"
              variant="outline"
              size="sm"
              className={ROW_ACTION_CLASS}
              disabled={disabled}
              onClick={() => onEdit(profile)}
            >
              <span className="min-w-0">{label('harnesses.acp.edit', { name: profile.name })}</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={ROW_ACTION_CLASS}
              disabled={disabled}
              onClick={() => onRemove(profile.id)}
            >
              <span className="min-w-0">{label('harnesses.acp.remove', { name: profile.name })}</span>
            </Button>
          </Row>
        </li>
      ))}
    </ul>
  )
}

function AcpActions({
  profiles,
  editorOpen,
  saving,
  dirty,
  addRef,
  onAdd,
  onSave,
  onCancelChanges
}: {
  profiles: AcpProfile[]
  editorOpen: boolean
  saving: boolean
  dirty: boolean
  addRef: React.RefObject<HTMLButtonElement | null>
  onAdd: () => void
  onSave: () => Promise<void>
  onCancelChanges: () => void
}): React.JSX.Element {
  const atLimit = profiles.length >= MAX_ACP_PROFILES
  return (
    <Stack gap={2}>
      <div className="flex flex-col gap-2 @[480px]/acp:flex-row @[480px]/acp:flex-wrap @[480px]/acp:items-center">
        <Button
          ref={addRef}
          type="button"
          variant="outline"
          size="sm"
          disabled={saving || editorOpen || atLimit}
          aria-busy={saving || undefined}
          onClick={onAdd}
        >
          {label('harnesses.acp.add')}
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={saving || editorOpen || !dirty}
          aria-busy={saving || undefined}
          onClick={() => void onSave()}
        >
          {saving ? label('harnesses.acp.saving') : label('harnesses.acp.save')}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={saving || editorOpen || !dirty}
          aria-busy={saving || undefined}
          onClick={onCancelChanges}
        >
          {label('harnesses.acp.cancelChanges')}
        </Button>
      </div>
      {atLimit ? <HintText className="p-0">{label('harnesses.acp.limit')}</HintText> : null}
    </Stack>
  )
}

function AcpProfilesBody({
  profiles,
  editor,
  saving,
  saveError,
  dirty,
  nameInputRef,
  addButtonRef,
  registerRowAction,
  onOpenEditor,
  onChangeDraft,
  onApply,
  onCancelEdit,
  onRemove,
  onSave,
  onCancelChanges
}: {
  profiles: AcpProfile[]
  editor: AcpEditorState | null
  saving: boolean
  saveError: string | null
  dirty: boolean
  nameInputRef: React.RefObject<HTMLInputElement | null>
  addButtonRef: React.RefObject<HTMLButtonElement | null>
  registerRowAction: (id: string) => (node: HTMLButtonElement | null) => void
  onOpenEditor: (profile: AcpProfile | null) => void
  onChangeDraft: (patch: Partial<AcpProfileDraft>) => void
  onApply: () => void
  onCancelEdit: () => void
  onRemove: (id: string) => void
  onSave: () => Promise<void>
  onCancelChanges: () => void
}): React.JSX.Element {
  const editorOpen = editor !== null
  return (
    <Stack gap={2}>
      {profiles.length === 0 && !editorOpen ? (
        <MetaText as="p" wrap>
          {label('harnesses.acp.empty')}
        </MetaText>
      ) : null}
      {profiles.length > 0 ? (
        <AcpProfileList
          profiles={profiles}
          disabled={saving || editorOpen}
          registerRowAction={registerRowAction}
          onEdit={onOpenEditor}
          onRemove={onRemove}
        />
      ) : null}
      {editor ? (
        <AcpProfileEditor
          editor={editor}
          nameInputRef={nameInputRef}
          onChange={onChangeDraft}
          onApply={onApply}
          onCancel={onCancelEdit}
        />
      ) : null}
      <AcpActions
        profiles={profiles}
        editorOpen={editorOpen}
        saving={saving}
        dirty={dirty}
        addRef={addButtonRef}
        onAdd={() => onOpenEditor(null)}
        onSave={onSave}
        onCancelChanges={onCancelChanges}
      />
      {saveError !== null ? (
        <ErrorNote text={label('harnesses.acp.saveError')} detail={saveError} />
      ) : null}
    </Stack>
  )
}

function AcpLoadFailure({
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
      <ErrorNote text={label('harnesses.acp.loadError')} detail={error} />
      <Row wrap>
        <Button ref={retryRef} type="button" variant="outline" size="sm" onClick={onRetry}>
          {label('settings.updates.retry')}
        </Button>
      </Row>
    </Stack>
  )
}

/** ACP agent launch profiles under Settings > Harnesses. */
export function AcpProfilesSettings(): React.JSX.Element {
  const {
    loading,
    loadError,
    baseline,
    profiles,
    setBaseline,
    setProfiles,
    statusRef,
    retryRef,
    activateRetry
  } = useAcpProfileLoad()
  const [saveError, setSaveError] = useState<string | null>(null)
  const {
    editor,
    nameInputRef,
    addButtonRef,
    registerRowAction,
    openEditor,
    changeDraft,
    applyEditor,
    cancelEdit,
    removeProfile
  } = useAcpEditor(profiles, setProfiles, () => setSaveError(null))
  const { saving, announcement, save, cancelChanges } = useAcpSave(
    profiles,
    baseline,
    setBaseline,
    setProfiles,
    editor !== null,
    saveError,
    setSaveError
  )
  const dirty = !sameAcpProfiles(profiles, baseline)
  const ready = !loading && loadError === null
  return (
    <div className="@container/acp">
      <SettingsSection title={label('harnesses.acp.title')}>
        <div
          ref={statusRef}
          tabIndex={-1}
          aria-label={label('harnesses.acp.title')}
          className="flex min-w-0 flex-col gap-2 rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {loading ? (
            <MetaText as="p" role="status" wrap>
              {label('harnesses.acp.loading')}
            </MetaText>
          ) : null}
          {!loading && loadError !== null ? (
            <AcpLoadFailure error={loadError} retryRef={retryRef} onRetry={activateRetry} />
          ) : null}
          {ready ? (
            <AcpProfilesBody
              profiles={profiles}
              editor={editor}
              saving={saving}
              saveError={saveError}
              dirty={dirty}
              nameInputRef={nameInputRef}
              addButtonRef={addButtonRef}
              registerRowAction={registerRowAction}
              onOpenEditor={openEditor}
              onChangeDraft={changeDraft}
              onApply={applyEditor}
              onCancelEdit={cancelEdit}
              onRemove={removeProfile}
              onSave={save}
              onCancelChanges={cancelChanges}
            />
          ) : null}
        </div>
        <div aria-live="polite" aria-atomic="true" className="sr-only">
          {announcement}
        </div>
      </SettingsSection>
    </div>
  )
}
