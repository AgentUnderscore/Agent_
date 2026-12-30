import { XIcon } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { label } from '../../../../shared/labels'
import { listRoomProfiles } from '../../../../shared/harness/profiles'
import type { RoomProfile } from '../../../../shared/harness/room'
import {
  CreateDialog,
  Grow,
  HintText,
  LabeledField,
  MetaText,
  SelectField,
  Stack,
  Title
} from '@/components/common'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useRoomsStore } from '@/stores/rooms-store'
import {
  MAX_PARTICIPANTS,
  participantHandleError,
  participantNameError,
  roomProfileLabel,
  roomWorkspaceSummary,
  type CreateForm,
  type ParticipantDraft,
  type ParticipantPatch
} from './room-create-model'
import { useCreateForm } from './use-room-create-form'

const NAME_ERROR_ID = 'room-create-name-error'
const FOLDER_ERROR_ID = 'room-create-folder-error'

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

function FieldError({
  id,
  message
}: {
  id: string
  message: string | null
}): React.JSX.Element | null {
  if (!message) return null
  return (
    <div role="alert">
      <HintText tone="danger" id={id} className="p-0">
        {message}
      </HintText>
    </div>
  )
}

function NameField({ form, pending }: { form: CreateForm; pending: boolean }): React.JSX.Element {
  return (
    <>
      <LabeledField as="label" label={label('rooms.create.name')}>
        <Input
          value={form.name}
          autoFocus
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

function FolderField({ form, pending }: { form: CreateForm; pending: boolean }): React.JSX.Element {
  return (
    <>
      <LabeledField as="label" label={label('rooms.create.folder')}>
        <Input
          value={form.folder}
          disabled={pending}
          aria-invalid={form.folderError ? true : undefined}
          aria-describedby={form.folderError ? FOLDER_ERROR_ID : undefined}
          onChange={(event) => form.setFolder(event.target.value)}
        />
      </LabeledField>
      <FieldError id={FOLDER_ERROR_ID} message={form.folderError} />
    </>
  )
}

function ParticipantRow({
  row,
  number,
  pending,
  attempted,
  onChange,
  onBlurRow,
  onRemove
}: {
  row: ParticipantDraft
  number: number
  pending: boolean
  attempted: boolean
  onChange: (key: number, patch: ParticipantPatch) => void
  onBlurRow: (key: number) => void
  onRemove: (key: number) => void
}): React.JSX.Element {
  const nameError = participantNameError(row, number, attempted)
  const handleError = participantHandleError(row, number)
  const nameErrorId = `room-create-participant-${row.key}-name-error`
  const handleErrorId = `room-create-participant-${row.key}-handle-error`
  return (
    <div className="border-b border-border/60 py-3 last:border-b-0">
      <Stack gap={2}>
        <div className="flex items-end gap-2">
          <Grow>
            <LabeledField as="label" label={label('rooms.create.participantName', { number })}>
              <Input
                value={row.name}
                disabled={pending}
                aria-invalid={nameError ? true : undefined}
                aria-describedby={nameError ? nameErrorId : undefined}
                onBlur={() => onBlurRow(row.key)}
                onChange={(event) => onChange(row.key, { name: event.target.value })}
              />
            </LabeledField>
          </Grow>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={label('rooms.create.removeParticipant', { number })}
            disabled={pending}
            onClick={() => onRemove(row.key)}
          >
            <XIcon aria-hidden />
          </Button>
        </div>
        <FieldError id={nameErrorId} message={nameError} />
        <LabeledField as="label" label={label('rooms.create.handle', { number })}>
          <Input
            value={row.handle}
            disabled={pending}
            aria-invalid={handleError ? true : undefined}
            aria-describedby={handleError ? handleErrorId : undefined}
            onBlur={() => onBlurRow(row.key)}
            onChange={(event) => onChange(row.key, { handle: event.target.value })}
          />
        </LabeledField>
        <FieldError id={handleErrorId} message={handleError} />
      </Stack>
    </div>
  )
}

function ParticipantsEditor({
  form,
  pending
}: {
  form: CreateForm
  pending: boolean
}): React.JSX.Element {
  return (
    <Stack gap={2}>
      <Title as="h3">{label('rooms.create.participants')}</Title>
      <MetaText>{label('rooms.create.limit')}</MetaText>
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
              onChange={form.updateRow}
              onBlurRow={form.blurRow}
              onRemove={form.removeRow}
            />
          ))}
        </Stack>
      )}
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={pending || form.rows.length >= MAX_PARTICIPANTS}
          onClick={form.addRow}
        >
          {label('rooms.create.addParticipant')}
        </Button>
      </div>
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
  )
}

function RoomFields({
  form,
  pending,
  profiles
}: {
  form: CreateForm
  pending: boolean
  profiles: RoomProfile[]
}): React.JSX.Element {
  return (
    <>
      <NameField form={form} pending={pending} />
      <ProfileField
        profiles={profiles}
        profileId={form.profileId}
        pending={pending}
        onChange={form.setProfileId}
      />
      <FolderField form={form} pending={pending} />
      <ParticipantsEditor form={form} pending={pending} />
    </>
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
  const form = useCreateForm(profiles)
  useOpenerFocus(open)

  const change = (next: boolean): void => {
    if (!next && useRoomsStore.getState().createPending) return
    if (!next) form.reset()
    onOpenChange(next)
  }

  const submit = async (): Promise<void> => {
    if (useRoomsStore.getState().createPending) return
    form.markAttempted()
    if (!form.valid) return
    const room = await createRoom(form.input())
    if (room) change(false)
  }

  return (
    <CreateDialog
      open={open}
      onOpenChange={change}
      title={label('rooms.create.title')}
      description={label('rooms.create.description')}
      contentClassName="sm:max-w-lg"
      submitLabel={pending ? label('rooms.create.pending') : label('rooms.create.submit')}
      submitDisabled={!form.valid || pending}
      dismissDisabled={pending}
      onSubmit={submit}
    >
      <Stack gap={4}>
        <RoomFields form={form} pending={pending} profiles={profiles} />
        {error ? (
          <div role="alert">
            <HintText tone="danger" className="p-0">
              {error}
            </HintText>
          </div>
        ) : null}
      </Stack>
    </CreateDialog>
  )
}
