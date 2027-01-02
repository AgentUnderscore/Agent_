import { label } from '../../../../shared/labels'
import {
  HintText,
  LabeledField,
  MetaText,
  Row,
  SelectField,
  Stack,
  WrapText
} from '@/components/common'
import { Button } from '@/components/ui/button'
import type { CreateForm } from './room-create-model'
import { folderFieldState } from './room-create-folder-model'
import { RoomErrorAction } from './room-error-action'
import { FieldError } from './room-participant-fields'
import type { RoomFolderPicker } from './use-room-folder-picker'

/** Id of the folder selector trigger, so handoff focus can land on it. */
export const FOLDER_SELECT_ID = 'room-create-folder-select'
/** Id of the Create project action, so canceling the handoff can focus it. */
export const CREATE_PROJECT_ID = 'room-create-create-project'
const FOLDER_ERROR_ID = 'room-create-folder-error'

function ProjectsStatus({
  picker,
  missing,
  disabled
}: {
  picker: RoomFolderPicker
  missing: boolean
  disabled: boolean
}): React.JSX.Element | null {
  if (picker.listLoading) {
    return (
      <MetaText as="p" role="status" wrap>
        {label('rooms.create.projectsLoading')}
      </MetaText>
    )
  }
  if (picker.listError !== null) {
    return (
      <RoomErrorAction
        message={label('rooms.create.projectsError')}
        actionLabel={label('rooms.create.retryProjects')}
        onAction={picker.retry}
        disabled={disabled}
      />
    )
  }
  if (missing) {
    return (
      <RoomErrorAction
        message={label('rooms.create.projectMissing')}
        actionLabel={label('rooms.create.retryProjects')}
        onAction={picker.retry}
        disabled={disabled}
      />
    )
  }
  if (picker.projects.length === 0) {
    return (
      <MetaText as="p" wrap>
        {label('rooms.create.projectsEmpty')}
      </MetaText>
    )
  }
  return null
}

/** Project folder selector, selected-path line, browse actions and list states. */
export function RoomFolderField({
  form,
  picker,
  pending,
  createProjectRef,
  onCreateProject
}: {
  form: CreateForm
  picker: RoomFolderPicker
  pending: boolean
  createProjectRef?: React.RefObject<HTMLButtonElement | null>
  onCreateProject: () => void
}): React.JSX.Element {
  const state = folderFieldState(picker.projects, form.folder, form.folderChoice)
  const actionDisabled = pending || picker.browsing
  const folderLabel = label(
    form.folderRequired ? 'rooms.create.folderRequiredLabel' : 'rooms.create.folder'
  )
  return (
    <Stack gap={2} className="min-w-0">
      <LabeledField label={folderLabel}>
        <SelectField
          id={FOLDER_SELECT_ID}
          value={state.value}
          options={state.options}
          ariaLabel={folderLabel}
          required={form.folderRequired}
          describedBy={form.folderError ? FOLDER_ERROR_ID : undefined}
          invalid={form.folderError !== null}
          disabled={actionDisabled || picker.listLoading}
          className="w-full"
          onChange={picker.choose}
        />
      </LabeledField>
      {form.folder.trim() !== '' ? (
        <WrapText as="p" className="break-all text-xs leading-4 text-muted-foreground">
          {label('rooms.create.folderSelected', { path: form.folder })}
        </WrapText>
      ) : null}
      <FieldError id={FOLDER_ERROR_ID} message={form.folderError} />
      <Row wrap>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={actionDisabled}
          onClick={() => void picker.browse()}
        >
          {label('rooms.create.browseFolder')}
        </Button>
        <Button
          ref={createProjectRef}
          id={CREATE_PROJECT_ID}
          type="button"
          variant="outline"
          size="sm"
          disabled={actionDisabled}
          onClick={onCreateProject}
        >
          {label('rooms.create.createProject')}
        </Button>
      </Row>
      {picker.browseError ? (
        <div role="alert">
          <HintText tone="danger" className="p-0">
            {picker.browseError}
          </HintText>
        </div>
      ) : null}
      <ProjectsStatus picker={picker} missing={state.missing} disabled={actionDisabled} />
    </Stack>
  )
}
