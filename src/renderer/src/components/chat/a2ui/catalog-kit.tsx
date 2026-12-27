import { Fragment, type ReactNode } from 'react'
import { CommonSchemas } from '@a2ui/web_core/v1_0'
import { cn } from 'cn'
import { z } from 'zod3'

/** Shared visual tones exposed by layout, text and data components. */
export type A2uiTone = 'default' | 'muted' | 'accent' | 'danger'

const TONE_CLASS: Record<A2uiTone, string> = {
  default: 'text-foreground',
  muted: 'text-muted-foreground',
  accent: 'text-primary',
  danger: 'text-destructive'
}

/** Token class for a component tone, defaulting to the foreground colour. */
export function toneClass(tone: A2uiTone | undefined): string {
  return TONE_CLASS[tone ?? 'default']
}

/** Spacing steps shared by layout containers. */
export type A2uiGap = 'none' | 'sm' | 'md' | 'lg'

const GAP_CLASS: Record<A2uiGap, string> = {
  none: 'gap-0',
  sm: 'gap-2',
  md: 'gap-3',
  lg: 'gap-5'
}

/** Token class for a layout gap. */
export function gapClass(gap: A2uiGap | undefined): string {
  return GAP_CLASS[gap ?? 'md']
}

/** Cross-axis alignment steps shared by Row, Column and Box. */
export type A2uiAlign = 'start' | 'center' | 'end' | 'stretch'

const ALIGN_CLASS: Record<A2uiAlign, string> = {
  start: 'items-start',
  center: 'items-center',
  end: 'items-end',
  stretch: 'items-stretch'
}

/** Token class for a flex alignment. */
export function alignClass(align: A2uiAlign | undefined): string {
  return ALIGN_CLASS[align ?? 'stretch']
}

/** Main-axis distribution for Row. */
export type A2uiJustify = 'start' | 'center' | 'end' | 'between'

const JUSTIFY_CLASS: Record<A2uiJustify, string> = {
  start: 'justify-start',
  center: 'justify-center',
  end: 'justify-end',
  between: 'justify-between'
}

/** Token class for a flex distribution. */
export function justifyClass(justify: A2uiJustify | undefined): string {
  return JUSTIFY_CLASS[justify ?? 'start']
}

/** Child-list prop shape after the A2UI binder resolves it. */
export type A2uiChildren = readonly (string | { id: string; basePath: string })[]

/** Render one resolved child id at an optional data-model path. */
export type A2uiBuildChild = (id: string, basePath?: string) => ReactNode

/**
 * Render an A2UI child list through the surface's buildChild. Tokens coming
 * from a template carry their own data path, so key and basePath both use it.
 */
export function renderChildren(
  children: A2uiChildren | undefined,
  buildChild: A2uiBuildChild
): ReactNode[] {
  return (children ?? []).map((child) => {
    const id = typeof child === 'string' ? child : child.id
    const basePath = typeof child === 'string' ? undefined : child.basePath
    const key = `${id}:${basePath ?? ''}`
    return (
      <Fragment key={key}>
        {basePath === undefined ? buildChild(id) : buildChild(id, basePath)}
      </Fragment>
    )
  })
}

/** Label/value option shared by pickers, radio groups, selects and chips. */
export const choiceOptionSchema = z
  .object({
    value: z.string().min(1).max(80),
    label: CommonSchemas.DynamicString,
    description: CommonSchemas.DynamicString.optional()
  })
  .strict()

/** Text for one resolved choice option, falling back to its value. */
export function optionText(option: { value: string; label?: unknown }): string {
  return typeof option.label === 'string' && option.label ? option.label : option.value
}

/** Description for one resolved choice option, when it is text. */
export function optionDescription(option: { description?: unknown }): string | undefined {
  return typeof option.description === 'string' && option.description
    ? option.description
    : undefined
}

const TONE_SCHEMA = z.enum(['default', 'muted', 'accent', 'danger'])

const GAP_SCHEMA = z.enum(['none', 'sm', 'md', 'lg'])

const ALIGN_SCHEMA = z.enum(['start', 'center', 'end', 'stretch'])

const JUSTIFY_SCHEMA = z.enum(['start', 'center', 'end', 'between'])

/** Optional enum props shared by several catalog schemas. */
export const COMMON_PROPS = {
  tone: TONE_SCHEMA.optional(),
  gap: GAP_SCHEMA.optional(),
  align: ALIGN_SCHEMA.optional(),
  justify: JUSTIFY_SCHEMA.optional()
} as const

/** Format an arbitrary JSON value as text for stats, table cells and key/value rows. */
export function formatValue(value: unknown): string {
  if (value === null || value === undefined) return '—'
  if (typeof value === 'string') return value
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '—'
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  try {
    const text = JSON.stringify(value)
    return text && text.length > 120 ? `${text.slice(0, 117)}…` : (text ?? '—')
  } catch {
    return '—'
  }
}

/** Join an optional agent-provided tone into a class list. */
export function tonedClass(base: string, tone: A2uiTone | undefined): string {
  return cn(base, toneClass(tone))
}
