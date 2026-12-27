import { label } from '../../../../shared/labels'
import type { Bot } from '../../../../shared/types'
import { DEFAULT_ROLE_ID } from '../../../../shared/roles'
import { SelectField, HintText, LabeledField, Stack, Title } from '@/components/common'
import { useAppStore } from '@/stores/app-store'
import { useAgentSettingsStore } from '@/stores/agent-settings-store'
import type { BotProfilePatch } from '@/stores/app-state'
import { AgentDefinition } from './agent-definition'
import { AgentSkills } from './agent-skills'
import { ModelSlot } from './model-slot'

/** Role, model slots, definition, and extra skills for one agent. */
export function AgentSetup({ bot }: { bot: Bot }): React.JSX.Element {
  const updateBot = useAppStore((state) => state.updateBot)
  const roles = useAgentSettingsStore((state) => state.roles)
  const profile = bot.profile ?? { roleID: DEFAULT_ROLE_ID, skillIDs: [] }

  const setProfile = (patch: BotProfilePatch): void => {
    void updateBot(bot.id, { profile: patch })
  }

  const toggleSkill = (id: string): void => {
    const next = profile.skillIDs.includes(id)
      ? profile.skillIDs.filter((item) => item !== id)
      : [...profile.skillIDs, id]
    setProfile({ skillIDs: next })
  }

  return (
    <div className="rounded-lg border border-border p-4 text-sm">
      <Title as="h3" className="mb-2">
        {label('agents.setup')}
      </Title>
      <Stack className="gap-4">
        <LabeledField label={label('agents.role')}>
          <SelectField
            value={profile.roleID}
            options={roles.map((role) => ({ value: role.id, label: role.name }))}
            ariaLabel={label('agents.role')}
            onChange={(roleID) => setProfile({ roleID })}
            className="w-56"
          />
          <HintText className="p-0">{label('agents.roleHint')}</HintText>
        </LabeledField>

        <div className="grid gap-4 sm:grid-cols-2">
          <ModelSlot
            name={label('agents.freeModel')}
            model={profile.freeModel}
            onChange={(model) => setProfile({ freeModel: model })}
          />
          <ModelSlot
            name={label('agents.paidModel')}
            model={profile.paidModel}
            onChange={(model) => setProfile({ paidModel: model })}
          />
        </div>
        <HintText className="p-0">{label('agents.modelHint')}</HintText>

        <AgentDefinition key={bot.id} profile={profile} onChange={setProfile} />
        <AgentSkills skillIDs={profile.skillIDs} onToggle={toggleSkill} />
      </Stack>
    </div>
  )
}
