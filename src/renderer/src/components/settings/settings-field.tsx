import { HintText, LabeledField } from '@/components/common'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ErrorNote } from './updates-settings-rows'

/**
 * When to use: render one labelled settings form field as a single-line input
 * or a textarea, with its hint and id-linked inline validation error.
 * @primitive Shared settings form field.
 */
export function SettingsField({
  id,
  labelText,
  hint,
  error,
  multiline = false,
  type = 'text',
  inputMode,
  autoComplete,
  spellCheck,
  readOnly = false,
  disabled = false,
  value,
  inputRef,
  onChange
}: {
  id: string
  labelText: string
  hint?: string
  error?: string
  multiline?: boolean
  type?: 'text' | 'url' | 'password'
  inputMode?: 'text' | 'url'
  autoComplete?: string
  spellCheck?: boolean
  readOnly?: boolean
  disabled?: boolean
  value: string
  inputRef?: React.RefObject<HTMLInputElement | null>
  onChange: (value: string) => void
}): React.JSX.Element {
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined
  const invalid = error ? true : undefined
  return (
    <>
      <LabeledField as="label" label={labelText}>
        {multiline ? (
          <Textarea
            id={id}
            aria-label={labelText}
            aria-invalid={invalid}
            aria-describedby={describedBy}
            value={value}
            rows={3}
            disabled={disabled}
            readOnly={readOnly}
            onChange={(event) => onChange(event.target.value)}
          />
        ) : (
          <Input
            ref={inputRef}
            id={id}
            type={type}
            inputMode={inputMode}
            aria-label={labelText}
            aria-invalid={invalid}
            aria-describedby={describedBy}
            aria-readonly={readOnly || undefined}
            autoComplete={autoComplete}
            spellCheck={spellCheck}
            disabled={disabled}
            readOnly={readOnly}
            value={value}
            onChange={(event) => onChange(event.target.value)}
          />
        )}
      </LabeledField>
      {hint ? (
        <HintText id={hintId} className="p-0">
          {hint}
        </HintText>
      ) : null}
      {error ? <ErrorNote id={errorId} text={error} /> : null}
    </>
  )
}
