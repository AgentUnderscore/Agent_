import { label } from '../../../../shared/labels'
import type { ModelRef } from '../../../../shared/types'
import { LabeledField, Row } from '@/components/common'
import { Button } from '@/components/ui/button'
import { ModelSelect } from '@/components/shell/model-control'

/** One free/paid model slot: a model select plus a reset to the inherited default. */
export function ModelSlot({
  name,
  model,
  clearLabel,
  onChange
}: {
  name: string
  model?: ModelRef
  clearLabel?: string
  onChange: (model: ModelRef | null) => void
}): React.JSX.Element {
  return (
    <LabeledField label={name}>
      <Row>
        <ModelSelect
          value={model}
          ariaLabel={name}
          className="w-64 max-w-full"
          onChange={(next) => onChange(next)}
        />
        {model ? (
          <Button type="button" variant="ghost" size="xs" onClick={() => onChange(null)}>
            {clearLabel ?? label('agents.clearModel')}
          </Button>
        ) : null}
      </Row>
    </LabeledField>
  )
}
