import { label } from '../../../../shared/labels'
import {
  HintText,
  LabeledField,
  MetaText,
  Row,
  SelectField,
  Stack,
  Title
} from '@/components/common'
import type { SelectOption } from '@/components/common/select-field'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  MAX_A2A_EXPOSURES,
  targetOptions,
  type A2aExposureDraft,
  type A2aTargetOption
} from './a2a-server-model'
import { ErrorNote } from './updates-settings-rows'

type ExposureKind = A2aExposureDraft['kind']
type ExposureRowErrors = { target?: string; id?: string }

interface ExposureTargets {
  saving: boolean
  agents: A2aTargetOption[]
  teams: A2aTargetOption[]
}

interface ExposureRowHandlers {
  onKind: (key: string, kind: ExposureKind) => void
  onTarget: (key: string, targetId: string) => void
  onId: (key: string, id: string) => void
  onRemove: (key: string) => void
}

const KIND_OPTIONS: SelectOption<ExposureKind>[] = [
  { value: 'agent', label: label('settings.a2a.agent') },
  { value: 'team', label: label('settings.a2a.team') }
]

function removeLabel(row: A2aExposureDraft, index: number): string {
  const id = row.id.trim()
  return id !== ''
    ? label('settings.a2a.remove', { id })
    : label('settings.a2a.removeRow', { number: index + 1 })
}

function ExposureTargetField({
  baseId,
  row,
  errors,
  saving,
  agents,
  teams,
  onTarget
}: {
  baseId: string
  row: A2aExposureDraft
  errors: ExposureRowErrors | undefined
  onTarget: (key: string, targetId: string) => void
} & ExposureTargets): React.JSX.Element {
  const targetId = `${baseId}-${row.key}-target`
  const noTargetsId = `${targetId}-no-targets`
  const options = targetOptions(row.kind, row.targetId, agents, teams)
  const targetErrorId = errors?.target ? `${targetId}-error` : null
  const describedBy =
    [options.length === 0 ? noTargetsId : null, targetErrorId].filter(Boolean).join(' ') ||
    undefined
  return (
    <LabeledField
      as="div"
      label={label('settings.a2a.target')}
      className="min-w-0 max-w-full flex-1"
    >
      <SelectField
        id={targetId}
        value={row.targetId}
        options={options}
        ariaLabel={label('settings.a2a.target')}
        placeholder={label('settings.a2a.selectTarget')}
        invalid={errors?.target !== undefined}
        describedBy={describedBy}
        disabled={saving}
        className="w-full"
        onChange={(value) => onTarget(row.key, value)}
      />
      {options.length === 0 ? (
        <HintText id={noTargetsId} className="p-0">
          {label('settings.a2a.noTargets')}
        </HintText>
      ) : null}
      {errors?.target ? <ErrorNote id={targetErrorId ?? undefined} text={errors.target} /> : null}
    </LabeledField>
  )
}

function ExposureRow({
  baseId,
  row,
  index,
  errors,
  saving,
  agents,
  teams,
  onKind,
  onTarget,
  onId,
  onRemove
}: {
  baseId: string
  row: A2aExposureDraft
  index: number
  errors: ExposureRowErrors | undefined
} & ExposureTargets &
  ExposureRowHandlers): React.JSX.Element {
  const kindId = `${baseId}-${row.key}-kind`
  const idId = `${baseId}-${row.key}-id`
  return (
    <li className="flex flex-col gap-2 border-b border-border/60 py-3 last:border-b-0">
      <div className="flex flex-col gap-2 @[480px]/a2a:flex-row @[480px]/a2a:items-start">
        <LabeledField
          as="div"
          label={label('settings.a2a.kind')}
          className="min-w-0 @[480px]/a2a:w-36"
        >
          <SelectField
            id={kindId}
            value={row.kind}
            options={KIND_OPTIONS}
            ariaLabel={label('settings.a2a.kind')}
            disabled={saving}
            className="w-full"
            onChange={(value) => onKind(row.key, value)}
          />
        </LabeledField>
        <ExposureTargetField
          baseId={baseId}
          row={row}
          errors={errors}
          saving={saving}
          agents={agents}
          teams={teams}
          onTarget={onTarget}
        />
        <LabeledField
          as="div"
          label={label('settings.a2a.id')}
          className="min-w-0 @[480px]/a2a:w-56"
        >
          <Input
            id={idId}
            value={row.id}
            disabled={saving}
            aria-label={label('settings.a2a.id')}
            aria-invalid={errors?.id ? true : undefined}
            aria-describedby={errors?.id ? `${idId}-error` : undefined}
            onChange={(event) => onId(row.key, event.target.value)}
          />
          {errors?.id ? <ErrorNote id={`${idId}-error`} text={errors.id} /> : null}
        </LabeledField>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-end"
          aria-label={removeLabel(row, index)}
          disabled={saving}
          onClick={() => onRemove(row.key)}
        >
          {label('settings.a2a.removeLabel')}
        </Button>
      </div>
    </li>
  )
}

/** When to use: editing the A2A exposure list and adding or removing rows. */
export function A2aExposuresBlock({
  baseId,
  exposures,
  errors,
  saving,
  agents,
  teams,
  addButtonRef,
  limitError,
  onAdd,
  onKind,
  onTarget,
  onId,
  onRemove
}: {
  baseId: string
  exposures: A2aExposureDraft[]
  errors: Record<string, ExposureRowErrors | undefined>
  addButtonRef: React.RefObject<HTMLButtonElement | null>
  limitError: string | undefined
  onAdd: () => void
} & ExposureTargets &
  ExposureRowHandlers): React.JSX.Element {
  const atLimit = exposures.length >= MAX_A2A_EXPOSURES
  return (
    <Stack gap={2}>
      <Title as="h3">{label('settings.a2a.exposures')}</Title>
      {exposures.length === 0 ? (
        <MetaText as="p" wrap>
          {label('settings.a2a.empty')}
        </MetaText>
      ) : (
        <ul>
          {exposures.map((row, index) => (
            <ExposureRow
              key={row.key}
              baseId={baseId}
              row={row}
              index={index}
              errors={errors[row.key]}
              saving={saving}
              agents={agents}
              teams={teams}
              onKind={onKind}
              onTarget={onTarget}
              onId={onId}
              onRemove={onRemove}
            />
          ))}
        </ul>
      )}
      <Row wrap>
        <Button
          ref={addButtonRef}
          type="button"
          variant="outline"
          size="sm"
          disabled={saving || atLimit}
          aria-busy={saving || undefined}
          onClick={onAdd}
        >
          {label('settings.a2a.add')}
        </Button>
      </Row>
      {limitError !== undefined ? (
        <ErrorNote text={limitError} />
      ) : atLimit ? (
        <HintText className="p-0">{label('settings.a2a.limit')}</HintText>
      ) : null}
    </Stack>
  )
}
