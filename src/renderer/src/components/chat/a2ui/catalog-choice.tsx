/* eslint-disable react-refresh/only-export-components -- Catalog registries and their private radio/copy helpers live together. */
import { useId, type ReactNode } from 'react'
import { CommonSchemas } from '@a2ui/web_core/v1_0'
import { createComponentImplementation } from '@a2ui/react'
import { cn } from 'cn'
import { z } from 'zod3'
import { label } from '../../../../../shared/labels'
import { choiceOptionSchema, optionDescription, optionText } from './catalog-kit'
import {
  FIELD_HINT_CLASS,
  FIELD_LABEL_CLASS,
  GROW_STACK_CLASS,
  OPTION_TEXT_CLASS,
  OPTION_TITLE_CLASS,
  STACK_CLASS
} from './catalog-styles'

const optionsProp = z.array(choiceOptionSchema).min(1).max(40)

interface RadioInputProps {
  name: string
  value: string
  checked: boolean
  disabled: boolean
  onSelect: (value: string) => void
  className: string
}

/** Shared native radio input so every option group keeps the same keyboard behaviour. */
function RadioInput({
  name,
  value,
  checked,
  disabled,
  onSelect,
  className
}: RadioInputProps): React.JSX.Element {
  return (
    <input
      type="radio"
      name={name}
      value={value}
      checked={checked}
      disabled={disabled}
      onChange={() => onSelect(value)}
      className={className}
    />
  )
}

/** Label card wrapping a visually hidden radio, shared by choice cards and segmented options. */
function RadioCard({
  name,
  value,
  checked,
  disabled,
  onSelect,
  className,
  children
}: RadioInputProps & { children: ReactNode }): React.JSX.Element {
  return (
    <label className={cn(className, disabled && 'pointer-events-none opacity-50')}>
      <RadioInput
        name={name}
        value={value}
        checked={checked}
        disabled={disabled}
        onSelect={onSelect}
        className="sr-only"
      />
      {children}
    </label>
  )
}

interface OptionItem {
  value: string
  label?: unknown
  description?: unknown
}

interface OptionRadiosProps {
  name: string
  options: ReadonlyArray<OptionItem>
  value: string
  disabled?: boolean
  onSelect: (value: string) => void
  tone: 'card' | 'segmented'
  children: (option: OptionItem, selected: boolean) => ReactNode
}

/** Selected and resting classes for the two radio-list presentations. */
function radioCardClass(tone: 'card' | 'segmented', selected: boolean): string {
  if (tone === 'segmented') {
    return cn(
      'relative inline-flex h-6 cursor-pointer items-center justify-center rounded-md border border-transparent px-2.5 text-xs font-medium whitespace-nowrap transition-colors select-none has-[>input:focus-visible]:border-ring has-[>input:focus-visible]:ring-3 has-[>input:focus-visible]:ring-ring/50',
      selected
        ? 'bg-background text-foreground shadow-sm dark:border-input dark:bg-input/30'
        : 'text-muted-foreground hover:text-foreground'
    )
  }
  return cn(
    'relative flex min-w-0 cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 text-start text-sm transition-colors select-none has-[>input:focus-visible]:border-ring has-[>input:focus-visible]:ring-3 has-[>input:focus-visible]:ring-ring/50',
    selected ? 'border-primary/50 bg-muted' : 'border-input bg-transparent hover:bg-muted/50'
  )
}

/** Map options to hidden-radio label cards with the shared selected-state check. */
function OptionRadios({
  name,
  options,
  value,
  disabled,
  onSelect,
  tone,
  children
}: OptionRadiosProps): React.JSX.Element {
  return (
    <>
      {options.map((option) => {
        const selected = value === option.value
        return (
          <RadioCard
            key={option.value}
            name={name}
            value={option.value}
            checked={selected}
            disabled={disabled ?? false}
            onSelect={onSelect}
            className={radioCardClass(tone, selected)}
          >
            {children(option, selected)}
          </RadioCard>
        )
      })}
    </>
  )
}

/** Option title and optional description shared by choice cards and radio groups. */
function OptionCopy({
  option
}: {
  option: { value: string; label?: unknown; description?: unknown }
}): React.JSX.Element {
  const description = optionDescription(option)
  return (
    <>
      <span className={OPTION_TITLE_CLASS}>{optionText(option)}</span>
      {description ? <span className={FIELD_HINT_CLASS}>{description}</span> : null}
    </>
  )
}

const ChoicePickerApi = {
  name: 'ChoicePicker',
  schema: z
    .object({
      label: CommonSchemas.DynamicString.optional(),
      description: CommonSchemas.DynamicString.optional(),
      options: optionsProp,
      value: CommonSchemas.DynamicString,
      disabled: z.boolean().optional()
    })
    .strict()
}

const ChoicePicker = createComponentImplementation(ChoicePickerApi, ({ props }) => {
  const name = useId()
  const hintId = `${name}-hint`
  return (
    <fieldset className={STACK_CLASS.lg} aria-describedby={props.description ? hintId : undefined}>
      {props.label ? <legend className={FIELD_LABEL_CLASS}>{props.label}</legend> : null}
      {props.description ? (
        <p id={hintId} className={FIELD_HINT_CLASS}>
          {props.description}
        </p>
      ) : null}
      <div className={STACK_CLASS.lg}>
        <OptionRadios
          name={name}
          options={props.options}
          value={props.value}
          disabled={props.disabled}
          onSelect={props.setValue}
          tone="card"
        >
          {(option, selected) => (
            <>
              <span
                aria-hidden="true"
                className={cn(
                  'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border',
                  selected ? 'border-primary' : 'border-input'
                )}
              >
                {selected ? <span className="size-2 rounded-full bg-primary" /> : null}
              </span>
              <span className={GROW_STACK_CLASS}>
                <OptionCopy option={option} />
              </span>
            </>
          )}
        </OptionRadios>
      </div>
    </fieldset>
  )
})

const RadioGroupApi = {
  name: 'RadioGroup',
  schema: z
    .object({
      label: CommonSchemas.DynamicString.optional(),
      description: CommonSchemas.DynamicString.optional(),
      options: optionsProp,
      value: CommonSchemas.DynamicString,
      orientation: z.enum(['vertical', 'horizontal']).optional(),
      disabled: z.boolean().optional()
    })
    .strict()
}

const RadioGroup = createComponentImplementation(RadioGroupApi, ({ props }) => {
  const name = useId()
  return (
    <fieldset className={STACK_CLASS.md}>
      {props.label ? <legend className={FIELD_LABEL_CLASS}>{props.label}</legend> : null}
      {props.description ? <p className={FIELD_HINT_CLASS}>{props.description}</p> : null}
      <div
        className={cn(
          'flex min-w-0 gap-x-4 gap-y-1.5',
          props.orientation === 'horizontal' ? 'flex-row flex-wrap' : 'flex-col'
        )}
      >
        {props.options.map((option) => (
          <label
            key={option.value}
            className={cn(
              'flex min-w-0 cursor-pointer items-start gap-2 text-sm',
              props.disabled && 'pointer-events-none opacity-50'
            )}
          >
            <RadioInput
              name={name}
              value={option.value}
              checked={props.value === option.value}
              disabled={props.disabled ?? false}
              onSelect={props.setValue}
              className="mt-0.5 size-4 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            />
            <span className={OPTION_TEXT_CLASS}>
              <OptionCopy option={option} />
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
})

const CheckBoxApi = {
  name: 'CheckBox',
  schema: z
    .object({
      label: CommonSchemas.DynamicString,
      description: CommonSchemas.DynamicString.optional(),
      checked: CommonSchemas.DynamicBoolean,
      disabled: z.boolean().optional()
    })
    .strict()
}

const CheckBox = createComponentImplementation(CheckBoxApi, ({ props, accessibilityRef }) => (
  <label
    className={cn(
      'flex min-w-0 cursor-pointer items-start gap-2.5 rounded-lg border border-border bg-card px-3 py-2.5 text-sm transition-colors has-[:focus-visible]:border-ring has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50',
      props.disabled && 'pointer-events-none opacity-50'
    )}
  >
    <input
      ref={accessibilityRef}
      type="checkbox"
      checked={props.checked ?? false}
      disabled={props.disabled ?? false}
      onChange={(event) => props.setChecked(event.target.checked)}
      className="mt-0.5 size-4 shrink-0 accent-primary"
    />
    <span className={GROW_STACK_CLASS}>
      <span className={OPTION_TITLE_CLASS}>{props.label}</span>
      {props.description ? <span className={FIELD_HINT_CLASS}>{props.description}</span> : null}
    </span>
  </label>
))

const ChipSelectApi = {
  name: 'ChipSelect',
  schema: z
    .object({
      label: CommonSchemas.DynamicString.optional(),
      description: CommonSchemas.DynamicString.optional(),
      options: optionsProp,
      value: CommonSchemas.DynamicStringList,
      disabled: z.boolean().optional()
    })
    .strict()
}

const ChipSelect = createComponentImplementation(ChipSelectApi, ({ props }) => {
  const selected = props.value ?? []
  const toggle = (value: string): void => {
    props.setValue(
      selected.includes(value) ? selected.filter((item) => item !== value) : [...selected, value]
    )
  }
  return (
    <div
      role="group"
      aria-label={props.label ?? label('chat.a2ui.chips.label')}
      className={STACK_CLASS.md}
    >
      {props.label ? <span className={FIELD_LABEL_CLASS}>{props.label}</span> : null}
      {props.description ? <p className={FIELD_HINT_CLASS}>{props.description}</p> : null}
      <div className="flex min-w-0 flex-wrap gap-1.5">
        {props.options.map((option) => {
          const active = selected.includes(option.value)
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={active}
              disabled={props.disabled ?? false}
              title={optionDescription(option)}
              onClick={() => toggle(option.value)}
              className={cn(
                'inline-flex h-7 items-center rounded-full border px-2.5 text-xs font-medium whitespace-nowrap transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50',
                active
                  ? 'border-primary/60 bg-primary/10 text-foreground'
                  : 'border-border bg-transparent text-muted-foreground hover:bg-muted hover:text-foreground'
              )}
            >
              {optionText(option)}
            </button>
          )
        })}
      </div>
    </div>
  )
})

const SegmentedControlApi = {
  name: 'SegmentedControl',
  schema: z
    .object({
      label: CommonSchemas.DynamicString.optional(),
      options: optionsProp,
      value: CommonSchemas.DynamicString,
      disabled: z.boolean().optional()
    })
    .strict()
}

const SegmentedControl = createComponentImplementation(SegmentedControlApi, ({ props }) => {
  const name = useId()
  return (
    <fieldset className={STACK_CLASS.md}>
      <legend className={props.label ? FIELD_LABEL_CLASS : 'sr-only'}>
        {props.label ?? label('chat.a2ui.segmented.label')}
      </legend>
      <div className="flex w-fit max-w-full flex-wrap items-center gap-1 rounded-lg bg-muted p-[3px]">
        <OptionRadios
          name={name}
          options={props.options}
          value={props.value}
          disabled={props.disabled}
          onSelect={props.setValue}
          tone="segmented"
        >
          {(option) => optionText(option)}
        </OptionRadios>
      </div>
    </fieldset>
  )
})

/** Choice and toggle entries of the app A2UI catalog. */
export const choiceComponents = [ChoicePicker, RadioGroup, CheckBox, ChipSelect, SegmentedControl]
