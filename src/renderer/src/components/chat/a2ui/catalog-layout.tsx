import { CommonSchemas } from '@a2ui/web_core/v1_0'
import { createComponentImplementation } from '@a2ui/react'
import { cn } from 'cn'
import { z } from 'zod3'
import { useWorkspaceTarget } from '@/hooks/use-workspace-target'
import { Button as ButtonPrimitive } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { ReplyMarkdown } from '../reply-markdown'
import { resolveReplyImage } from '../reply-image'
import {
  COMMON_PROPS,
  alignClass,
  gapClass,
  justifyClass,
  renderChildren,
  toneClass
} from './catalog-kit'
import { FIELD_HINT_CLASS, STACK_CLASS } from './catalog-styles'

const childrenProp = CommonSchemas.ChildList

const ColumnApi = {
  name: 'Column',
  schema: z
    .object({
      children: childrenProp,
      gap: COMMON_PROPS.gap,
      align: COMMON_PROPS.align
    })
    .strict()
}

const Column = createComponentImplementation(ColumnApi, ({ props, buildChild }) => (
  <div
    className={cn(
      'flex min-w-0 flex-col',
      alignClass(props.align ?? 'stretch'),
      gapClass(props.gap)
    )}
  >
    {renderChildren(props.children, buildChild)}
  </div>
))

const RowApi = {
  name: 'Row',
  schema: z
    .object({
      children: childrenProp,
      gap: COMMON_PROPS.gap,
      align: COMMON_PROPS.align,
      justify: COMMON_PROPS.justify,
      wrap: z.boolean().optional()
    })
    .strict()
}

const Row = createComponentImplementation(RowApi, ({ props, buildChild }) => (
  <div
    data-a2ui-row=""
    className={cn(
      'flex min-w-0 flex-row',
      props.wrap === false ? 'flex-nowrap' : 'flex-wrap',
      alignClass(props.align ?? 'center'),
      justifyClass(props.justify),
      gapClass(props.gap)
    )}
  >
    {renderChildren(props.children, buildChild)}
  </div>
))

const BOX_PADDING = {
  none: 'p-0',
  sm: 'p-2',
  md: 'p-3',
  lg: 'p-4'
} as const

const BOX_TONE = {
  plain: '',
  muted: 'bg-muted/50',
  outline: 'border border-border bg-card'
} as const

const BoxApi = {
  name: 'Box',
  schema: z
    .object({
      children: childrenProp,
      padding: z.enum(['none', 'sm', 'md', 'lg']).optional(),
      surface: z.enum(['plain', 'muted', 'outline']).optional(),
      gap: COMMON_PROPS.gap,
      align: COMMON_PROPS.align
    })
    .strict()
}

const Box = createComponentImplementation(BoxApi, ({ props, buildChild }) => (
  <div
    className={cn(
      'flex min-w-0 flex-col rounded-lg',
      BOX_PADDING[props.padding ?? 'none'],
      BOX_TONE[props.surface ?? 'plain'],
      alignClass(props.align ?? 'stretch'),
      gapClass(props.gap)
    )}
  >
    {renderChildren(props.children, buildChild)}
  </div>
))

const CardApi = {
  name: 'Card',
  schema: z
    .object({
      title: CommonSchemas.DynamicString.optional(),
      subtitle: CommonSchemas.DynamicString.optional(),
      children: childrenProp,
      tone: COMMON_PROPS.tone
    })
    .strict()
}

const Card = createComponentImplementation(CardApi, ({ props, buildChild }) => (
  <section className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4 text-foreground shadow-sm">
    {props.title || props.subtitle ? (
      <header className={STACK_CLASS.sm}>
        {props.title ? (
          <h3 className={cn('text-sm leading-snug font-semibold', toneClass(props.tone))}>
            {props.title}
          </h3>
        ) : null}
        {props.subtitle ? <p className={FIELD_HINT_CLASS}>{props.subtitle}</p> : null}
      </header>
    ) : null}
    <div className={STACK_CLASS.xl}>{renderChildren(props.children, buildChild)}</div>
  </section>
))

const TEXT_VARIANT_CLASS = {
  title: 'text-base leading-snug font-semibold tracking-tight',
  subtitle: 'text-sm leading-snug font-medium',
  label: 'text-[11px] font-semibold tracking-wide uppercase',
  caption: 'text-xs leading-relaxed',
  body: 'text-sm leading-relaxed'
} as const

const TextApi = {
  name: 'Text',
  schema: z
    .object({
      text: CommonSchemas.DynamicString,
      variant: z.enum(['title', 'subtitle', 'label', 'caption', 'body']).optional(),
      tone: COMMON_PROPS.tone
    })
    .strict()
}

const Text = createComponentImplementation(TextApi, ({ props }) => {
  const variant = props.variant ?? 'body'
  if (variant === 'body') {
    return (
      <div className={cn('min-w-0', toneClass(props.tone))}>
        <ReplyMarkdown text={props.text} />
      </div>
    )
  }
  return (
    <p className={cn('min-w-0', TEXT_VARIANT_CLASS[variant], toneClass(props.tone ?? 'muted'))}>
      {props.text}
    </p>
  )
})

const IMAGE_SIZE_CLASS = {
  sm: 'h-24 w-36',
  md: 'h-40 w-full max-w-xs',
  lg: 'h-56 w-full max-w-md',
  full: 'h-auto w-full max-w-full'
} as const

const ImageApi = {
  name: 'Image',
  schema: z
    .object({
      url: CommonSchemas.DynamicString,
      alt: CommonSchemas.DynamicString.optional(),
      caption: CommonSchemas.DynamicString.optional(),
      fit: z.enum(['cover', 'contain']).optional(),
      size: z.enum(['sm', 'md', 'lg', 'full']).optional()
    })
    .strict()
}

const Image = createComponentImplementation(ImageApi, ({ props }) => {
  const target = useWorkspaceTarget()
  const resolved = resolveReplyImage(props.url, target)
  const alt = props.alt ?? ''
  if (!resolved) return null
  return (
    <figure className="flex min-w-0 flex-col gap-1.5">
      <img
        src={resolved.src}
        alt={alt}
        loading="lazy"
        draggable={false}
        className={cn(
          'rounded-lg border border-border bg-muted/30 object-center',
          IMAGE_SIZE_CLASS[props.size ?? 'md'],
          props.fit === 'contain' ? 'object-contain' : 'object-cover'
        )}
      />
      {props.caption ? <figcaption className={FIELD_HINT_CLASS}>{props.caption}</figcaption> : null}
    </figure>
  )
})

const BUTTON_VARIANT = {
  default: 'default',
  secondary: 'secondary',
  outline: 'outline',
  ghost: 'ghost',
  destructive: 'destructive'
} as const

const BUTTON_SIZE = {
  sm: 'sm',
  default: 'default',
  lg: 'lg'
} as const

const ButtonApi = {
  name: 'Button',
  schema: z
    .object({
      label: CommonSchemas.DynamicString,
      onClick: CommonSchemas.Action.optional(),
      variant: z.enum(['default', 'secondary', 'outline', 'ghost', 'destructive']).optional(),
      size: z.enum(['sm', 'default', 'lg']).optional(),
      disabled: CommonSchemas.DynamicBoolean.optional()
    })
    .strict()
}

const Button = createComponentImplementation(ButtonApi, ({ props }) => (
  <ButtonPrimitive
    type="button"
    variant={BUTTON_VARIANT[props.variant ?? 'default']}
    size={BUTTON_SIZE[props.size ?? 'default']}
    disabled={props.disabled ?? false}
    onClick={() => {
      void props.onClick?.()
    }}
  >
    {props.label}
  </ButtonPrimitive>
))

const DividerApi = {
  name: 'Divider',
  schema: z
    .object({
      axis: z.enum(['horizontal', 'vertical']).optional()
    })
    .strict()
}

const Divider = createComponentImplementation(DividerApi, ({ props }) => (
  <Separator
    orientation={props.axis === 'vertical' ? 'vertical' : 'horizontal'}
    className={props.axis === 'vertical' ? 'min-h-6 self-stretch' : 'my-0.5'}
  />
))

/** Layout and content entries of the app A2UI catalog. */
export const layoutComponents = [Column, Row, Box, Card, Text, Image, Button, Divider]
