import { label } from '../../../../shared/labels'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
  ComboboxValue
} from '@/components/ui/combobox'

/** One option in a select control. */
export interface SelectOption<T extends string = string> {
  value: T
  label: string
  group?: string
}

type SelectFieldProps<T extends string> = {
  /** The trigger's id, so validation can move focus to it. */
  id?: string
  value: T
  options: SelectOption<T>[]
  ariaLabel: string
  /** Ids of hint text that explains the choice. */
  describedBy?: string
  /** Marks the trigger invalid for assistive technology and styling. */
  invalid?: boolean
  /** Marks the trigger required for assistive technology. */
  required?: boolean
  /** Disables the control while a related write is pending. */
  disabled?: boolean
  /** Shown in the trigger when the value matches no option. */
  placeholder?: string
  /** Tooltip override; defaults to the selected label. */
  title?: string
  onChange: (value: T) => void
  size?: 'sm' | 'default'
  /** Popup alignment against the trigger. */
  align?: 'start' | 'center' | 'end'
  className?: string
  /** Adds a search field inside the popup for long option lists. */
  searchable?: boolean
  /** Placeholder for the search field. */
  searchPlaceholder?: string
}

/** Options in first-seen group order; ungrouped options keep the empty key. */
function groupOptions<T extends string>(
  options: SelectOption<T>[]
): Array<[string, SelectOption<T>[]]> {
  const groups = new Map<string, SelectOption<T>[]>()
  for (const option of options) {
    const key = option.group ?? ''
    const list = groups.get(key) ?? []
    list.push(option)
    groups.set(key, list)
  }
  return [...groups]
}

/** Case-insensitive match over label, group and value. */
function matchesOption<T extends string>(option: SelectOption<T>, query: string): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  return [option.label, option.group ?? '', option.value].some((text) =>
    text.toLowerCase().includes(needle)
  )
}

interface TriggerAriaProps {
  id?: string
  ariaLabel: string
  describedBy?: string
  invalid?: boolean
  required?: boolean
  title?: string
}

/** Common accessible props shared by the select and combobox triggers. */
function triggerAriaProps({
  id,
  ariaLabel,
  describedBy,
  invalid,
  required,
  title
}: TriggerAriaProps): {
  id?: string
  'aria-label': string
  'aria-describedby'?: string
  'aria-invalid'?: boolean
  'aria-required'?: boolean
  title?: string
} {
  return {
    id,
    'aria-label': ariaLabel,
    'aria-describedby': describedBy,
    'aria-invalid': invalid || undefined,
    'aria-required': required || undefined,
    title
  }
}

/** Searchable popup: trigger shows the label, popup filters as you type. */
function SearchableSelect<T extends string>({
  id,
  value,
  options,
  ariaLabel,
  describedBy,
  invalid,
  required,
  disabled,
  placeholder,
  title,
  onChange,
  size,
  align,
  className,
  searchPlaceholder
}: SelectFieldProps<T>): React.JSX.Element {
  const selected = options.find((option) => option.value === value) ?? null
  const triggerTitle = title ?? selected?.label
  return (
    <Combobox
      items={options}
      value={selected}
      disabled={disabled}
      onValueChange={(next) => {
        if (next && typeof next === 'object' && 'value' in next) {
          const option = options.find((item) => item.value === next.value)
          if (option) onChange(option.value)
        }
      }}
      isItemEqualToValue={(item, current) => item.value === current.value}
      itemToStringLabel={(item) => item.label}
      filter={(option, query) => matchesOption(option, query)}
    >
      <ComboboxTrigger
        {...triggerAriaProps({
          id,
          ariaLabel,
          describedBy,
          invalid,
          required,
          title: triggerTitle
        })}
        size={size}
        className={className}
      >
        <span
          data-slot="combobox-value"
          className="flex min-w-0 flex-1 truncate text-left"
        >
          <ComboboxValue placeholder={placeholder}>
            {(current: SelectOption<T> | null) => current?.label ?? placeholder ?? ''}
          </ComboboxValue>
        </span>
      </ComboboxTrigger>
      <ComboboxContent align={align}>
        <ComboboxInput
          autoFocus
          aria-label={ariaLabel}
          placeholder={searchPlaceholder ?? label('common.searchOptions')}
        />
        <ComboboxEmpty>{label('common.noOptions')}</ComboboxEmpty>
        <ComboboxList>
          {(option: SelectOption<T>) => (
            <ComboboxItem key={option.value} value={option}>
              <span className="flex min-w-0 flex-1 items-baseline gap-2">
                <span className="truncate">{option.label}</span>
                {option.group ? (
                  <span className="ml-auto text-xs text-muted-foreground">{option.group}</span>
                ) : null}
              </span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

/** The one app-level select: dark popup, optional search for long lists. */
export function SelectField<T extends string>(
  props: SelectFieldProps<T>
): React.JSX.Element {
  if (props.searchable) return <SearchableSelect {...props} />
  const {
    id,
    value,
    options,
    ariaLabel,
    describedBy,
    invalid = false,
    required = false,
    disabled = false,
    placeholder,
    title,
    onChange,
    size = 'sm',
    align = 'center',
    className
  } = props
  const selected = options.find((option) => option.value === value)
  const triggerTitle = title ?? selected?.label
  const groups = groupOptions(options)
  const grouped = groups.some(([group]) => group !== '')
  return (
    <Select
      value={selected ? selected.value : null}
      disabled={disabled}
      onValueChange={(next) => {
        if (typeof next !== 'string') return
        const option = options.find((item) => item.value === next)
        if (option) onChange(option.value)
      }}
      items={options}
    >
      <SelectTrigger
        {...triggerAriaProps({
          id,
          ariaLabel,
          describedBy,
          invalid,
          required,
          title: triggerTitle
        })}
        size={size}
        className={className}
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent align={align} alignItemWithTrigger={false}>
        {groups.map(([group, items]) =>
          grouped && group ? (
            <SelectGroup key={group}>
              <SelectLabel>{group}</SelectLabel>
              {items.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectGroup>
          ) : (
            items.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))
          )
        )}
      </SelectContent>
    </Select>
  )
}
