/* eslint-disable react-refresh/only-export-components -- Catalog registries are built once, not hot-refreshed as React components. */
import { useId, type ReactNode, type Ref } from 'react'
import { CommonSchemas } from '@a2ui/web_core/v1_0'
import { createComponentImplementation } from '@a2ui/react'
import { z } from 'zod3'
import { label } from '../../../../../shared/labels'
import { SelectField } from '@/components/common'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { optionText } from './catalog-kit'
import { FIELD_HINT_CLASS, FIELD_LABEL_CLASS, STACK_CLASS } from './catalog-styles'

interface FieldShellProps {
  id: string
  labelText?: string
  description?: string
  children: ReactNode
}

function FieldShell({ id, labelText, description, children }: FieldShellProps): React.JSX.Element {
  return (
    <div className={STACK_CLASS.md}>
      {labelText ? (
        <label htmlFor={id} className={FIELD_LABEL_CLASS}>
          {labelText}
        </label>
      ) : null}
      {children}
      {description ? (
        <p id={`${id}-hint`} className={FIELD_HINT_CLASS}>
          {description}
        </p>
      ) : null}
    </div>
  )
}

const TextFieldApi = {
  name: 'TextField',
  schema: z
    .object({
      label: CommonSchemas.DynamicString,
      value: CommonSchemas.DynamicString,
      placeholder: CommonSchemas.DynamicString.optional(),
      description: CommonSchemas.DynamicString.optional(),
      multiline: z.boolean().optional(),
      disabled: z.boolean().optional()
    })
    .strict()
}

const TextField = createComponentImplementation(TextFieldApi, ({ props, accessibilityRef }) => {
  const id = useId()
  const control = {
    id,
    value: props.value,
    placeholder: props.placeholder,
    disabled: props.disabled ?? false,
    'aria-describedby': props.description ? `${id}-hint` : undefined,
    onChange: (event: { target: { value: string } }) => props.setValue(event.target.value)
  }
  return (
    <FieldShell id={id} labelText={props.label} description={props.description}>
      {props.multiline ? (
        <Textarea ref={accessibilityRef} {...control} />
      ) : (
        <Input ref={accessibilityRef} {...control} />
      )}
    </FieldShell>
  )
})

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const TIME_PATTERN = /^\d{2}:\d{2}(?::\d{2})?$/

const temporalBase = {
  label: CommonSchemas.DynamicString.optional(),
  value: CommonSchemas.DynamicString,
  description: CommonSchemas.DynamicString.optional(),
  disabled: z.boolean().optional()
}

const DatePickerApi = {
  name: 'DatePicker',
  schema: z
    .object({
      ...temporalBase,
      min: z.string().regex(DATE_PATTERN, 'min must be YYYY-MM-DD').optional(),
      max: z.string().regex(DATE_PATTERN, 'max must be YYYY-MM-DD').optional()
    })
    .strict()
}

const TimeFieldApi = {
  name: 'TimeField',
  schema: z
    .object({
      ...temporalBase,
      min: z.string().regex(TIME_PATTERN, 'min must be HH:MM').optional(),
      max: z.string().regex(TIME_PATTERN, 'max must be HH:MM').optional()
    })
    .strict()
}

interface TemporalViewProps {
  type: 'date' | 'time'
  id: string
  labelText?: string
  description?: string
  value: string
  min?: string
  max?: string
  disabled: boolean
  setValue: (value: string) => void
  inputRef?: Ref<HTMLInputElement>
}

/** Native date/time input inside the shared field shell: keyboard and picker for free. */
function TemporalView({
  type,
  id,
  labelText,
  description,
  value,
  min,
  max,
  disabled,
  setValue,
  inputRef
}: TemporalViewProps): React.JSX.Element {
  const fallback = label(type === 'date' ? 'chat.a2ui.date.label' : 'chat.a2ui.time.label')
  return (
    <FieldShell id={id} labelText={labelText} description={description}>
      <Input
        ref={inputRef}
        id={id}
        type={type}
        value={value}
        min={min}
        max={max}
        disabled={disabled}
        aria-label={labelText ? undefined : fallback}
        aria-describedby={description ? `${id}-hint` : undefined}
        onChange={(event) => setValue(event.target.value)}
        className="w-full min-w-0 [color-scheme:light] dark:[color-scheme:dark]"
      />
    </FieldShell>
  )
}

const DatePicker = createComponentImplementation(DatePickerApi, ({ props, accessibilityRef }) => {
  const id = useId()
  return (
    <TemporalView
      type="date"
      id={id}
      labelText={asText(props.label)}
      description={asText(props.description)}
      value={asText(props.value) ?? ''}
      min={props.min}
      max={props.max}
      disabled={props.disabled ?? false}
      setValue={props.setValue}
      inputRef={accessibilityRef}
    />
  )
})

const TimeField = createComponentImplementation(TimeFieldApi, ({ props, accessibilityRef }) => {
  const id = useId()
  return (
    <TemporalView
      type="time"
      id={id}
      labelText={asText(props.label)}
      description={asText(props.description)}
      value={asText(props.value) ?? ''}
      min={props.min}
      max={props.max}
      disabled={props.disabled ?? false}
      setValue={props.setValue}
      inputRef={accessibilityRef}
    />
  )
})

const SliderApi = {
  name: 'Slider',
  schema: z
    .object({
      label: CommonSchemas.DynamicString.optional(),
      value: CommonSchemas.DynamicNumber,
      min: z.number().optional(),
      max: z.number(),
      step: z.number().positive().optional(),
      unit: CommonSchemas.DynamicString.optional(),
      description: CommonSchemas.DynamicString.optional(),
      disabled: z.boolean().optional()
    })
    .strict()
}

const Slider = createComponentImplementation(SliderApi, ({ props, accessibilityRef }) => {
  const id = useId()
  const min = props.min ?? 0
  const step = props.step ?? 1
  const shown = Math.min(Math.max(props.value ?? min, min), props.max)
  return (
    <div className={STACK_CLASS.md}>
      <div className="flex items-baseline justify-between gap-2">
        {props.label ? (
          <label htmlFor={id} className={FIELD_LABEL_CLASS}>
            {props.label}
          </label>
        ) : null}
        <output htmlFor={id} className="text-xs font-medium tabular-nums text-muted-foreground">
          {shown}
          {props.unit ?? ''}
        </output>
      </div>
      <input
        ref={accessibilityRef}
        id={id}
        type="range"
        min={min}
        max={props.max}
        step={step}
        value={shown}
        disabled={props.disabled ?? false}
        onChange={(event) => props.setValue(Number(event.target.value))}
        className="h-2 w-full cursor-pointer accent-primary disabled:cursor-not-allowed disabled:opacity-50"
      />
      {props.description ? <p className={FIELD_HINT_CLASS}>{props.description}</p> : null}
    </div>
  )
})

const selectSchema = z
  .object({
    label: CommonSchemas.DynamicString.optional(),
    options: z
      .array(
        z
          .object({
            value: z.string().min(1).max(80),
            label: CommonSchemas.DynamicString,
            group: CommonSchemas.DynamicString.optional()
          })
          .strict()
      )
      .min(1)
      .max(80),
    value: CommonSchemas.DynamicString,
    placeholder: CommonSchemas.DynamicString.optional(),
    description: CommonSchemas.DynamicString.optional(),
    disabled: z.boolean().optional()
  })
  .strict()

const SelectApi = { name: 'Select', schema: selectSchema }
const ComboboxApi = { name: 'Combobox', schema: selectSchema }

function asText(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined
}

interface SelectViewProps {
  labelText?: string
  description?: string
  options: ReadonlyArray<{ value: string; label?: unknown; group?: unknown }>
  value: string
  placeholder?: string
  disabled: boolean
  setValue: (value: string) => void
}

function SelectView({
  labelText,
  description,
  options,
  value,
  placeholder,
  disabled,
  setValue,
  searchable
}: SelectViewProps & { searchable: boolean }): React.JSX.Element {
  const id = useId()
  const ariaLabel = labelText ?? placeholder ?? label('chat.a2ui.select.label')
  const items = options.map((option) => ({
    value: option.value,
    label: optionText(option),
    ...(typeof option.group === 'string' && option.group ? { group: option.group } : {})
  }))
  return (
    <FieldShell id={id} labelText={labelText} description={description}>
      <SelectField
        id={id}
        value={value}
        options={items}
        ariaLabel={ariaLabel}
        describedBy={description ? `${id}-hint` : undefined}
        disabled={disabled}
        placeholder={placeholder ?? label('chat.a2ui.select.placeholder')}
        searchable={searchable}
        className="w-full min-w-0"
        onChange={setValue}
      />
    </FieldShell>
  )
}

function selectViewProps(props: {
  label?: unknown
  description?: unknown
  options: ReadonlyArray<{ value: string; label?: unknown; group?: unknown }>
  value?: unknown
  placeholder?: unknown
  disabled?: boolean
  setValue: (value: string) => void
}): SelectViewProps {
  return {
    labelText: asText(props.label),
    description: asText(props.description),
    options: props.options,
    value: asText(props.value) ?? '',
    placeholder: asText(props.placeholder),
    disabled: props.disabled ?? false,
    setValue: props.setValue
  }
}

const Select = createComponentImplementation(SelectApi, ({ props }) => (
  <SelectView {...selectViewProps(props)} searchable={false} />
))

const Combobox = createComponentImplementation(ComboboxApi, ({ props }) => (
  <SelectView {...selectViewProps(props)} searchable />
))

/** Text, temporal and select entries of the app A2UI catalog, backed by the canonical SelectField. */
export const inputComponents = [TextField, Slider, Select, Combobox, DatePicker, TimeField]
