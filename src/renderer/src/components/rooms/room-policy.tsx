import type { ReactNode } from 'react'
import { label } from '../../../../shared/labels'
import type { Room, RoomProfileSnapshot } from '../../../../shared/harness/room'
import { FieldLabel, MetaText, Stack } from '@/components/common'
import { RoomSection } from './room-parts'

function listText(values: readonly string[]): string {
  return values.length > 0 ? values.join(', ') : label('rooms.none')
}

function numberText(value: number | undefined): string {
  return value === undefined ? label('rooms.notSet') : String(value)
}

function limitText(limits: Record<string, number> | undefined): string {
  const entries = Object.entries(limits ?? {})
  if (entries.length === 0) return label('rooms.none')
  return entries.map(([key, value]) => `${key}: ${value}`).join(', ')
}

function PolicyField({ name, children }: { name: string; children: ReactNode }): React.JSX.Element {
  return (
    <Stack gap={1}>
      <FieldLabel>{name}</FieldLabel>
      <div className="break-words text-sm">{children}</div>
    </Stack>
  )
}

function BudgetFields({ budgets }: { budgets: RoomProfileSnapshot['budgets'] }): React.JSX.Element {
  return (
    <Stack gap={2}>
      <PolicyField name={label('rooms.policy.maxCost')}>{numberText(budgets.maxCost)}</PolicyField>
      <PolicyField name={label('rooms.policy.maxTokens')}>
        {numberText(budgets.maxTokens)}
      </PolicyField>
      <PolicyField name={label('rooms.policy.maxSteps')}>
        {numberText(budgets.maxSteps)}
      </PolicyField>
      <PolicyField name={label('rooms.policy.maxDuration')}>
        {numberText(budgets.maxDurationMs)}
      </PolicyField>
      <PolicyField name={label('rooms.policy.limits')}>{limitText(budgets.limits)}</PolicyField>
    </Stack>
  )
}

/** When to use: show the stored profile and policy snapshot without implying enforcement. */
export function RoomPolicySection({ room }: { room: Room }): React.JSX.Element {
  const policy = room.policy
  const workspace = room.workspace
  const perParticipant = policy.workspace.perParticipant
    ? label('rooms.policy.perParticipant')
    : label('rooms.policy.shared')

  return (
    <RoomSection title={label('rooms.policy')}>
      <div className="grid gap-3 sm:grid-cols-2">
        <PolicyField name={label('rooms.policy.profile')}>
          {policy.profileName} ({policy.profileId})
        </PolicyField>
        <PolicyField name={label('rooms.policy.workspace')}>
          {policy.workspace.provider} · {perParticipant}
        </PolicyField>
        <PolicyField name={label('rooms.policy.folder')}>
          {room.projectFolder || label('rooms.notSet')}
        </PolicyField>
        <PolicyField name={label('rooms.policy.location')}>
          {workspace
            ? `${workspace.path}${workspace.kind ? ` · ${workspace.kind}` : ''}`
            : label('rooms.notSet')}
        </PolicyField>
      </div>
      <PolicyField name={label('rooms.policy.tools')}>
        {policy.tools.length === 0 ? (
          label('rooms.none')
        ) : (
          <Stack as="ul" gap={2}>
            {policy.tools.map((tool) => (
              <li key={tool.id} className="break-words">
                <span className="font-medium">{tool.id}</span>
                <MetaText as="div">
                  {label('rooms.policy.scopes')}: {listText(tool.scopes)}
                </MetaText>
                <MetaText as="div">
                  {label('rooms.policy.risk')}: {tool.maxRisk ?? label('rooms.notSet')}
                </MetaText>
                <MetaText as="div">
                  {label('rooms.policy.limits')}: {limitText(tool.limits)}
                </MetaText>
              </li>
            ))}
          </Stack>
        )}
      </PolicyField>
      <PolicyField name={label('rooms.policy.approvals')}>
        {listText(policy.approvals.requireFor)}
      </PolicyField>
      <PolicyField name={label('rooms.policy.budgets')}>
        <BudgetFields budgets={policy.budgets} />
      </PolicyField>
    </RoomSection>
  )
}
