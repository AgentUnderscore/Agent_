import { useEffect } from 'react'
import { label } from '../../../../shared/labels'
import type { ModelRef } from '../../../../shared/types'
import { cn } from 'cn'
import { SelectField } from '@/components/common/select-field'
import { useAppStore } from '@/stores/app-store'

/** The stable key for one model. */
function keyOf(model: { providerID: string; id: string }): string {
  return `${model.providerID}/${model.id}`
}

/** The reasoning variants the selected model offers, empty when it has none. */
function variantsOf(
  value: ModelRef | undefined,
  models: Array<{ providerID: string; id: string; variants?: string[] }>
): string[] {
  const current = value ? models.find((model) => keyOf(model) === keyOf(value)) : undefined
  return current?.variants ?? []
}

/** The model picker alone, for callers that place model and reasoning in separate slots. */
export function ModelSelect({
  value,
  disabled,
  ariaLabel,
  className,
  onChange
}: {
  value?: ModelRef
  disabled?: boolean
  ariaLabel?: string
  className?: string
  onChange: (model: ModelRef) => void
}): React.JSX.Element {
  const models = useAppStore((state) => state.models)
  const status = useAppStore((state) => state.status.status)
  const refreshCatalog = useAppStore((state) => state.refreshCatalog)
  const options = models.map((model) => ({
    value: keyOf(model),
    label: model.name,
    group: model.providerID
  }))

  useEffect(() => {
    if (status === 'connected' && models.length === 0) void refreshCatalog()
  }, [status, models.length, refreshCatalog])

  return (
    <SelectField
      searchable
      ariaLabel={ariaLabel ?? label('chat.model')}
      value={value ? keyOf(value) : ''}
      options={options}
      disabled={disabled}
      placeholder={label('chat.default')}
      align="start"
      className={cn('w-48 max-w-full text-xs', className)}
      onChange={(next) => {
        const model = models.find((item) => keyOf(item) === next)
        if (model) onChange({ providerID: model.providerID, id: model.id })
      }}
    />
  )
}

/**
 * The reasoning picker alone, or nothing when the selected model has no
 * variants, for callers that place model and reasoning in separate slots.
 */
export function ReasoningSelect({
  value,
  disabled,
  ariaLabel,
  className,
  onChange
}: {
  value?: ModelRef
  disabled?: boolean
  ariaLabel?: string
  className?: string
  onChange: (model: ModelRef) => void
}): React.JSX.Element | null {
  const models = useAppStore((state) => state.models)
  const variants = variantsOf(value, models)
  if (!value || variants.length === 0) return null
  const options = [
    { value: 'default', label: label('chat.default') },
    ...variants.map((variant) => ({ value: variant, label: variant }))
  ]

  return (
    <SelectField
      ariaLabel={ariaLabel ?? label('chat.reasoning')}
      value={value.variant ?? 'default'}
      options={options}
      disabled={disabled}
      align="start"
      className={cn('w-24 text-xs capitalize', className)}
      onChange={(next) =>
        onChange({
          providerID: value.providerID,
          id: value.id,
          variant: next !== 'default' ? next : undefined
        })
      }
    />
  )
}

/** A themed model picker with the model's reasoning variants beside it. */
export function ModelControl({
  value,
  disabled,
  withReasoning = true,
  onChange
}: {
  value?: ModelRef
  disabled?: boolean
  withReasoning?: boolean
  onChange: (model: ModelRef) => void
}): React.JSX.Element {
  const models = useAppStore((state) => state.models)
  const variants = withReasoning ? variantsOf(value, models) : []

  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <ModelSelect value={value} disabled={disabled} onChange={onChange} />
      {variants.length > 0 && value ? (
        <ReasoningSelect value={value} disabled={disabled} onChange={onChange} />
      ) : null}
    </span>
  )
}
