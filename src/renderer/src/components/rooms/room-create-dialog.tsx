import { useEffect, useRef, useState } from 'react'
import { label } from '../../../../shared/labels'
import { listRoomProfiles } from '../../../../shared/harness/profiles'
import type { RoomProfile } from '../../../../shared/harness/room'
import type { Project } from '../../../../shared/project-types'
import {
  CreateDialog,
  HintText,
  LabeledField,
  MetaText,
  Row,
  SelectField,
  Stack,
  Title
} from '@/components/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ProjectCreateDialog } from '@/components/settings/project-create-dialog'
import { useRoomsStore } from '@/stores/rooms-store'
import { CREATE_PROJECT_ID, FOLDER_SELECT_ID, RoomFolderField } from './room-create-folder-field'
import {
  MAX_PARTICIPANTS,
  roomProfileLabel,
  roomWorkspaceSummary,
  type CreateForm
} from './room-create-model'
import { projectFolderValue } from './room-create-folder-model'
import type { RoomAdapterCatalog } from './room-participant-options'
import { FieldError, ParticipantRow } from './room-participant-fields'
import { useRoomCreateLifecycle } from './use-room-create-lifecycle'
import { useRoomFolderPicker, type RoomFolderPicker } from './use-room-folder-picker'
import { useCreateForm } from './use-room-create-form'

const NAME_ERROR_ID = 'room-create-name-error'
const PROFILE_COMING_SOON_ID = 'room-create-profile-coming-soon'

function useOpenerFocus(open: boolean): void {
  const returnFocus = useRef<HTMLElement | null>(null)
  const wasOpen = useRef(false)
  useEffect(() => {
    if (open) return
    const capture = (event: FocusEvent): void => {
      if (event.target instanceof HTMLElement) returnFocus.current = event.target
    }
    document.addEventListener('focusin', capture)
    return () => document.removeEventListener('focusin', capture)
  }, [open])
  useEffect(() => {
    if (wasOpen.current && !open) {
      const target = returnFocus.current
      if (target?.isConnected) target.focus()
      returnFocus.current = null
    }
    wasOpen.current = open
  }, [open])
}

function NameField({
  form,
  pending,
  autoFocus
}: {
  form: CreateForm
  pending: boolean
  autoFocus: boolean
}): React.JSX.Element {
  return (
    <>
      <LabeledField as="label" label={label('rooms.create.name')}>
        <Input
          value={form.name}
          autoFocus={autoFocus}
          aria-required
          disabled={pending}
          aria-invalid={form.nameError ? true : undefined}
          aria-describedby={form.nameError ? NAME_ERROR_ID : undefined}
          onBlur={form.blurName}
          onChange={(event) => form.setName(event.target.value)}
        />
      </LabeledField>
      <FieldError id={NAME_ERROR_ID} message={form.nameError} />
    </>
  )
}

function AdapterCatalogStatus({
  catalog,
  pending,
  onRetry
}: {
  catalog: RoomAdapterCatalog
  pending: boolean
  onRetry: () => void
}): React.JSX.Element | null {
  if (catalog.loading) {
    return (
      <MetaText as="p" role="status" wrap>
        {label('rooms.create.adaptersLoading')}
      </MetaText>
    )
  }
  if (catalog.error !== null) {
    return (
      <Stack gap={2}>
        <div role="alert">
          <HintText tone="danger" className="p-0">
            {label('rooms.create.adaptersError')}
          </HintText>
        </div>
        <Row wrap>
          <Button type="button" variant="outline" size="sm" disabled={pending} onClick={onRetry}>
            {label('rooms.create.retryAdapters')}
          </Button>
        </Row>
      </Stack>
    )
  }
  if (catalog.adapters !== null && catalog.adapters.length === 0) {
    return (
      <MetaText as="p" wrap>
        {label('rooms.create.adaptersEmpty')}
      </MetaText>
    )
  }
  return null
}

function ParticipantsEditor({
  form,
  pending,
  catalog,
  loadAdapters
}: {
  form: CreateForm
  pending: boolean
  catalog: RoomAdapterCatalog
  loadAdapters: () => Promise<void>
}): React.JSX.Element {
  return (
    <Stack gap={2}>
      <Title as="h3">{label('rooms.create.participants')}</Title>
      <MetaText>{label('rooms.create.limit')}</MetaText>
      <AdapterCatalogStatus
        catalog={catalog}
        pending={pending}
        onRetry={() => void loadAdapters()}
      />
      {form.rows.length === 0 ? (
        <MetaText as="p">{label('rooms.create.participantsEmpty')}</MetaText>
      ) : (
        <Stack gap={0}>
          {form.rows.map((row, index) => (
            <ParticipantRow
              key={row.key}
              row={row}
              number={index + 1}
              pending={pending}
              attempted={form.attempted}
              catalog={catalog}
              onChange={form.updateRow}
              onBlurRow={form.blurRow}
              onRemove={form.removeRow}
            />
          ))}
        </Stack>
      )}
      <Row wrap>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={pending || form.rows.length >= MAX_PARTICIPANTS}
          onClick={form.addRow}
        >
          {label('rooms.create.addParticipant')}
        </Button>
      </Row>
    </Stack>
  )
}

function ProfileField({
  profiles,
  profileId,
  pending,
  onChange
}: {
  profiles: RoomProfile[]
  profileId: string
  pending: boolean
  onChange: (value: string) => void
}): React.JSX.Element {
  const selected = profiles.find((profile) => profile.id === profileId)
  return (
    <Stack gap={2} className="min-w-0">
      <LabeledField label={label('rooms.create.profile')}>
        {profiles.length === 0 ? (
          <HintText className="p-0">{label('rooms.create.profileEmpty')}</HintText>
        ) : (
          <>
            <SelectField
              value={profileId}
              ariaLabel={label('rooms.create.profile')}
              className="w-full"
              disabled={pending}
              options={profiles.map((profile) => ({
                value: profile.id,
                label: roomProfileLabel(profile)
              }))}
              onChange={onChange}
            />
            <HintText className="p-0">{roomWorkspaceSummary(selected)}</HintText>
          </>
        )}
      </LabeledField>
      <Row wrap>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled
          aria-describedby={PROFILE_COMING_SOON_ID}
        >
          {label('rooms.create.createProfile')}
        </Button>
        <MetaText id={PROFILE_COMING_SOON_ID} wrap>
          {label('rooms.create.profileComingSoon')}
        </MetaText>
      </Row>
    </Stack>
  )
}

interface RoomFieldsProps {
  form: CreateForm
  pending: boolean
  profiles: RoomProfile[]
  catalog: RoomAdapterCatalog
  loadAdapters: () => Promise<void>
  picker: RoomFolderPicker
  createProjectRef: React.RefObject<HTMLButtonElement | null>
  onCreateProject: () => void
  autoFocusName: boolean
}

function RoomFields({
  form,
  pending,
  profiles,
  catalog,
  loadAdapters,
  picker,
  createProjectRef,
  onCreateProject,
  autoFocusName
}: RoomFieldsProps): React.JSX.Element {
  return (
    <>
      <NameField form={form} pending={pending} autoFocus={autoFocusName} />
      <ProfileField
        profiles={profiles}
        profileId={form.profileId}
        pending={pending}
        onChange={form.setProfileId}
      />
      <RoomFolderField
        form={form}
        picker={picker}
        pending={pending}
        createProjectRef={createProjectRef}
        onCreateProject={onCreateProject}
      />
      <ParticipantsEditor
        form={form}
        pending={pending}
        catalog={catalog}
        loadAdapters={loadAdapters}
      />
    </>
  )
}

function focusStillIntended(selector: HTMLElement): boolean {
  const active = document.activeElement
  if (!(active instanceof HTMLElement)) return true
  if (active === document.body || active === document.documentElement) return true
  if (active === selector || active.id === CREATE_PROJECT_ID) return true
  return active.closest('[data-slot="dialog-content"]') === active
}

/** Project creation handoff: sibling dialog, folder selection and focus restoration. */
function useProjectHandoff(
  open: boolean,
  blocked: boolean,
  listLoading: boolean,
  selectFolder: (choice: string, folder: string) => void
): {
  creatingProject: boolean
  createProjectRef: React.RefObject<HTMLButtonElement | null>
  autoFocusName: boolean
  initialFocus: () => HTMLElement | null
  openProjectCreate: () => void
  projectHandoffClosed: () => void
  projectCreated: (project: Project) => void
  reset: () => void
} {
  const [creatingProject, setCreatingProject] = useState(false)
  const [handoffFocus, setHandoffFocus] = useState<'createProject' | 'folder' | null>(null)
  const [folderFocusRevision, setFolderFocusRevision] = useState(0)
  const handledFolderFocus = useRef(-1)
  const createProjectRef = useRef<HTMLButtonElement | null>(null)
  const generation = useRef(0)
  const session = generation.current

  useEffect(() => {
    if (!open || creatingProject || blocked || listLoading) return
    if (handoffFocus !== 'folder' || handledFolderFocus.current === folderFocusRevision) return
    const selector = document.getElementById(FOLDER_SELECT_ID) as HTMLButtonElement | null
    if (!selector) return
    const attempt = (): boolean => {
      if (selector.disabled || !selector.isConnected) return false
      handledFolderFocus.current = folderFocusRevision
      if (focusStillIntended(selector)) selector.focus()
      return true
    }
    if (attempt()) return
    const observer = new MutationObserver(() => {
      if (attempt()) observer.disconnect()
    })
    observer.observe(selector, { attributes: true, attributeFilter: ['disabled'] })
    return () => observer.disconnect()
  }, [open, creatingProject, blocked, listLoading, handoffFocus, folderFocusRevision])

  return {
    creatingProject,
    createProjectRef,
    autoFocusName: handoffFocus === null,
    initialFocus: () => {
      if (handoffFocus === 'folder') return document.getElementById(FOLDER_SELECT_ID)
      if (handoffFocus === 'createProject') {
        return createProjectRef.current ?? document.getElementById(CREATE_PROJECT_ID)
      }
      return null
    },
    openProjectCreate: () => {
      if (blocked) return
      generation.current += 1
      setCreatingProject(true)
    },
    projectHandoffClosed: () => {
      if (session !== generation.current) return
      setCreatingProject(false)
      setHandoffFocus('createProject')
    },
    projectCreated: (project) => {
      if (session !== generation.current) return
      selectFolder(projectFolderValue(project.id, project.folder), project.folder)
      setCreatingProject(false)
      setHandoffFocus('folder')
      setFolderFocusRevision((revision) => revision + 1)
    },
    reset: () => {
      generation.current += 1
      setCreatingProject(false)
      setHandoffFocus(null)
    }
  }
}

function RoomCreateBody({
  form,
  pending,
  profiles,
  catalog,
  loadAdapters,
  picker,
  createProjectRef,
  onCreateProject,
  autoFocusName,
  error
}: RoomFieldsProps & { error: string | null }): React.JSX.Element {
  return (
    <Stack gap={4}>
      <RoomFields
        form={form}
        pending={pending}
        profiles={profiles}
        catalog={catalog}
        loadAdapters={loadAdapters}
        picker={picker}
        createProjectRef={createProjectRef}
        onCreateProject={onCreateProject}
        autoFocusName={autoFocusName}
      />
      {error ? (
        <div role="alert">
          <HintText tone="danger" className="p-0">
            {error}
          </HintText>
        </div>
      ) : null}
    </Stack>
  )
}

/**
 * Create a peer room with a profile and participants in one step.
 * @chrome form - Create a room in one step.
 * @surface room.create - Create a peer room with a profile and participants.
 */
export function RoomCreateDialog({
  open,
  onOpenChange
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}): React.JSX.Element {
  const profiles = listRoomProfiles()
  const pending = useRoomsStore((state) => state.createPending)
  const error = useRoomsStore((state) => state.createError)
  const createRoom = useRoomsStore((state) => state.createRoom)
  const adapters = useRoomsStore((state) => state.adapters)
  const adaptersLoading = useRoomsStore((state) => state.adaptersLoading)
  const adaptersError = useRoomsStore((state) => state.adaptersError)
  const loadAdapters = useRoomsStore((state) => state.loadAdapters)
  const catalog: RoomAdapterCatalog = {
    adapters,
    loading: adaptersLoading,
    error: adaptersError
  }
  const form = useCreateForm(profiles, catalog)
  const picker = useRoomFolderPicker(open, pending, form.selectFolder)
  const blocked = pending || picker.browsing
  const handoff = useProjectHandoff(open, blocked, picker.listLoading, form.selectFolder)
  useOpenerFocus(open)
  const { change } = useRoomCreateLifecycle({ open, onOpenChange, form, picker, handoff })

  const submit = async (): Promise<void> => {
    if (useRoomsStore.getState().createPending || picker.browsing) return
    form.markAttempted()
    if (!form.valid) return
    const room = await createRoom(form.input())
    if (room) change(false)
  }

  return (
    <>
      <CreateDialog
        open={open && !handoff.creatingProject}
        onOpenChange={change}
        returnFocus={!open || !handoff.creatingProject}
        initialFocus={handoff.initialFocus}
        title={label('rooms.create.title')}
        description={label('rooms.create.description')}
        contentClassName="sm:max-w-lg"
        submitLabel={pending ? label('rooms.create.pending') : label('rooms.create.submit')}
        submitDisabled={!form.valid || blocked}
        dismissDisabled={blocked}
        onSubmit={submit}
      >
        <RoomCreateBody
          form={form}
          pending={pending}
          profiles={profiles}
          catalog={catalog}
          loadAdapters={loadAdapters}
          picker={picker}
          createProjectRef={handoff.createProjectRef}
          onCreateProject={handoff.openProjectCreate}
          autoFocusName={handoff.autoFocusName}
          error={error}
        />
      </CreateDialog>
      <ProjectCreateDialog
        open={open && handoff.creatingProject}
        onOpenChange={(next) => {
          if (!next) handoff.projectHandoffClosed()
        }}
        onCreated={handoff.projectCreated}
      />
    </>
  )
}
