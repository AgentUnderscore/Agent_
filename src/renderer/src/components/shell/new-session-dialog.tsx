import { useState } from 'react'
import { XIcon } from 'lucide-react'
import { label } from '../../../../shared/labels'
import { HintText } from '@/components/common'
import { ProjectCreateDialog } from '@/components/settings/project-create-dialog'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useAppStore } from '@/stores/app-store'
import { ChatParticipantPicker } from './chat-participant-picker'
import { NewSessionTeam } from './new-session-team'
import { SelectField } from '@/components/common/select-field'
import { useNewConversation } from './use-new-conversation'

function WorkspaceLocation({
  parent,
  defaultPath,
  disabled,
  onChoose,
  onClear
}: {
  parent: string | null
  defaultPath?: string
  disabled?: boolean
  onChoose: () => void
  onClear: () => void
}): React.JSX.Element {
  const current = parent ?? `${label('settings.general.workspaceDefault')}: ${defaultPath ?? '…'}`
  return (
    <div className="rounded-lg border border-border p-3">
      <div className="text-sm font-medium">{label('sessions.new.workspace')}</div>
      <p className="mt-0.5 text-xs text-muted-foreground">
        {label('sessions.new.workspaceDetail')}
      </p>
      <div className="mt-2 flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" title={current}>
          {current}
        </span>
        {parent ? (
          <Button variant="ghost" size="sm" type="button" disabled={disabled} onClick={onClear}>
            {label('sessions.new.useDefault')}
          </Button>
        ) : null}
        <Button variant="outline" size="sm" type="button" disabled={disabled} onClick={onChoose}>
          {label('sessions.new.chooseFolder')}
        </Button>
      </div>
    </div>
  )
}

const CREATE_PROJECT = '__create_project__'

/** Select options for a named list, led by a `none` entry. */
function pickerOptions(
  items: { id: string; name: string }[],
  noneLabel: string
): { value: string; label: string }[] {
  return [
    { value: 'none', label: noneLabel },
    ...items.map((item) => ({ value: item.id, label: item.name }))
  ]
}

/** One labelled compact select row in the new-conversation form. */
function PickerRow({
  heading,
  value,
  disabled,
  options,
  onChange
}: {
  heading: string
  value: string
  disabled?: boolean
  options: { value: string; label: string }[]
  onChange: (value: string) => void
}): React.JSX.Element {
  return (
    <div className="flex items-center gap-2">
      <span className="text-sm font-medium">{heading}</span>
      <SelectField
        ariaLabel={heading}
        value={value}
        disabled={disabled}
        options={options}
        onChange={onChange}
      />
    </div>
  )
}

/** Project selector shown above the roster. */
function ProjectPicker({
  projects,
  projectID,
  project,
  disabled,
  onChange,
  onCreate
}: {
  projects: { id: string; name: string }[]
  projectID: string | null
  project: boolean
  disabled?: boolean
  onChange: (id: string | null) => void
  onCreate: () => void
}): React.JSX.Element {
  return (
    <>
      <PickerRow
        heading={label('sessions.new.project')}
        value={projectID ?? 'none'}
        disabled={disabled}
        options={[
          ...pickerOptions(projects, label('sessions.new.noProject')),
          { value: CREATE_PROJECT, label: label('sessions.new.projectCreate') }
        ]}
        onChange={(value) => {
          if (disabled) return
          if (value === CREATE_PROJECT) {
            onCreate()
            return
          }
          onChange(value === 'none' ? null : value)
        }}
      />
      {project ? <HintText className="p-0">{label('sessions.new.projectHint')}</HintText> : null}
    </>
  )
}

function SessionHints({
  hostKey,
  project,
  bots
}: {
  hostKey: string | null
  project: boolean
  bots: number
}): React.JSX.Element {
  if (hostKey) return <HintText className="p-0">{label('sessions.new.hostHint')}</HintText>
  return (
    <HintText className="p-0" tone="danger">
      {project
        ? label('sessions.new.projectNoHost')
        : bots === 0
          ? label('sessions.new.noAgents')
          : label('sessions.new.pickHost')}
    </HintText>
  )
}

function ProjectTeamPicker({
  teams,
  teamID,
  disabled,
  onChange
}: {
  teams: { id: string; name: string }[]
  teamID: string | null
  disabled?: boolean
  onChange: (id: string | null) => void
}): React.JSX.Element {
  return (
    <>
      <PickerRow
        heading={label('sessions.new.projectTeam')}
        value={teamID ?? 'none'}
        disabled={disabled}
        options={pickerOptions(teams, label('sessions.new.projectTeam'))}
        onChange={(value) => {
          if (!disabled) onChange(value === 'none' ? null : value)
        }}
      />
      <HintText className="p-0">{label('sessions.new.projectTeamHint')}</HintText>
    </>
  )
}

function SessionBody({
  conversation,
  defaultChats,
  botCount
}: {
  conversation: ReturnType<typeof useNewConversation>
  defaultChats?: string
  botCount: number
}): React.JSX.Element {
  return (
    <>
      <ChatParticipantPicker
        candidates={conversation.candidates}
        selected={conversation.selected}
        paid={conversation.paid}
        hostKey={conversation.hostKey}
        readOnly={Boolean(conversation.project)}
        disabled={conversation.busy}
        scroll={false}
        onToggle={conversation.toggle}
        onTogglePaid={conversation.togglePaid}
        onSetHost={conversation.setHost}
      />

      {conversation.isChat && !conversation.project ? (
        <WorkspaceLocation
          parent={conversation.workspaceParent}
          defaultPath={defaultChats}
          disabled={conversation.busy}
          onChoose={() => void conversation.chooseWorkspaceParent()}
          onClear={conversation.clearWorkspaceParent}
        />
      ) : null}

      <SessionHints
        hostKey={conversation.hostKey}
        project={Boolean(conversation.project)}
        bots={botCount}
      />
    </>
  )
}

function StartFooter({
  canStart,
  busy,
  onCancel
}: {
  canStart: boolean
  busy: boolean
  onCancel: () => void
}): React.JSX.Element {
  return (
    <DialogFooter className="mx-0 mb-0 shrink-0 rounded-none border-t bg-muted px-4 py-3">
      <Button variant="outline" type="button" disabled={busy} onClick={onCancel}>
        {label('common.cancel')}
      </Button>
      <Button type="submit" disabled={!canStart}>
        {label('sessions.new.start')}
      </Button>
    </DialogFooter>
  )
}

function SessionFormFields({
  conversation,
  defaultChats,
  botCount,
  onCreateProject
}: {
  conversation: ReturnType<typeof useNewConversation>
  defaultChats?: string
  botCount: number
  onCreateProject: () => void
}): React.JSX.Element {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-3">
      <ProjectPicker
        projects={conversation.projects}
        projectID={conversation.projectID}
        project={Boolean(conversation.project)}
        disabled={conversation.busy}
        onChange={conversation.setProject}
        onCreate={onCreateProject}
      />

      {conversation.projectTeams.length > 0 ? (
        <ProjectTeamPicker
          teams={conversation.projectTeams}
          teamID={conversation.teamID}
          disabled={conversation.busy}
          onChange={conversation.setTeam}
        />
      ) : null}

      {conversation.project ? null : (
        <NewSessionTeam
          teams={conversation.teams}
          applied={conversation.applied}
          brief={conversation.brief}
          missingMembers={conversation.missingMembers}
          presets={conversation.presets}
          presetPending={conversation.presetPending}
          presetError={conversation.presetError}
          presetNotice={conversation.presetNotice}
          disabled={conversation.busy}
          onPreset={(preset) => void conversation.applyPreset(preset)}
          onRefresh={() => void conversation.refresh()}
          onAdd={conversation.applyTeam}
          onRemove={conversation.removeTeam}
          onClear={conversation.clearTeams}
        />
      )}

      <SessionBody conversation={conversation} defaultChats={defaultChats} botCount={botCount} />
    </div>
  )
}

function NewSessionForm({
  conversation,
  defaultChats,
  botCount,
  onCancel,
  onCreateProject
}: {
  conversation: ReturnType<typeof useNewConversation>
  defaultChats?: string
  botCount: number
  onCancel: () => void
  onCreateProject: () => void
}): React.JSX.Element {
  return (
    <DialogContent
      showCloseButton={false}
      className="flex max-h-[calc(100vh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg"
    >
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="absolute top-2 right-2"
        aria-label={label('common.close')}
        disabled={conversation.busy}
        onClick={onCancel}
      >
        <XIcon />
      </Button>
      <form
        className="flex min-h-0 w-full flex-1 flex-col"
        onSubmit={(event) => {
          event.preventDefault()
          void conversation.submit()
        }}
      >
        <DialogHeader className="min-w-0 shrink-0 px-4 pt-4 pb-2 pe-10">
          <DialogTitle>{label('sessions.new')}</DialogTitle>
          <DialogDescription>{label('sessions.new.description')}</DialogDescription>
        </DialogHeader>
        <SessionFormFields
          conversation={conversation}
          defaultChats={defaultChats}
          botCount={botCount}
          onCreateProject={onCreateProject}
        />
        <StartFooter
          canStart={conversation.canStart}
          busy={conversation.busy}
          onCancel={onCancel}
        />
      </form>
    </DialogContent>
  )
}

/**
 * Choose one or many agents for a new conversation.
 * @chrome custom - Host, teams, project and workspace are chosen in one composing pass.
 * @surface conversation.start - Choose one or many agents; one of yours hosts, extras make it a chat.
 */
export function NewSessionDialog(): React.JSX.Element {
  const open = useAppStore((state) => state.newSessionOpen)
  const setOpen = useAppStore((state) => state.setNewSessionOpen)
  const bots = useAppStore((state) => state.bots)
  const workspaceInfo = useAppStore((state) => state.workspaceInfo)
  const conversation = useNewConversation()
  const [creatingProject, setCreatingProject] = useState(false)

  const close = (next: boolean): void => {
    if (!next && conversation.presetPending) return
    if (!next) {
      conversation.reset()
      setCreatingProject(false)
    }
    setOpen(next)
  }

  return (
    <>
      <Dialog open={open && !creatingProject} onOpenChange={close}>
        <NewSessionForm
          conversation={conversation}
          defaultChats={workspaceInfo?.chats}
          botCount={bots.length}
          onCancel={() => close(false)}
          onCreateProject={() => setCreatingProject(true)}
        />
      </Dialog>

      <ProjectCreateDialog
        open={open && creatingProject}
        onOpenChange={(next) => {
          if (!next) setCreatingProject(false)
        }}
        onCreated={(project) => {
          conversation.setProject(project.id)
          setCreatingProject(false)
        }}
      />
    </>
  )
}
