import { CommonSchemas } from '@a2ui/web_core/v1_0'
import { createComponentImplementation } from '@a2ui/react'
import { cn } from 'cn'
import { z } from 'zod3'
import { label } from '../../../../../shared/labels'
import { Button } from '@/components/ui/button'
import {
  Dialog as DialogPrimitiveRoot,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from '@/components/ui/dialog'
import { Tabs as TabsPrimitiveRoot, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { renderChildren } from './catalog-kit'
import { STACK_CLASS } from './catalog-styles'

const tabSchema = z
  .object({
    value: z.string().min(1).max(60),
    label: CommonSchemas.DynamicString
  })
  .strict()

const TabsApi = {
  name: 'Tabs',
  schema: z
    .object({
      label: CommonSchemas.DynamicString.optional(),
      tabs: z.array(tabSchema).min(1).max(8),
      panels: CommonSchemas.ChildList,
      defaultValue: CommonSchemas.DynamicString.optional()
    })
    .strict()
}

const Tabs = createComponentImplementation(TabsApi, ({ props, buildChild }) => {
  const tabs = props.tabs
  const requested = props.defaultValue
  const initial = tabs.some((tab) => tab.value === requested) ? requested : tabs[0]?.value
  return (
    <TabsPrimitiveRoot defaultValue={initial} className="min-w-0">
      <TabsList
        variant="line"
        aria-label={props.label ?? label('chat.a2ui.tabs.label')}
        className="max-w-full self-start overflow-x-auto"
      >
        {tabs.map((tab) => (
          <TabsTrigger key={tab.value} value={tab.value}>
            {tab.label}
          </TabsTrigger>
        ))}
      </TabsList>
      {tabs.map((tab, index) => {
        const panel = props.panels[index]
        return (
          <TabsContent key={tab.value} value={tab.value} className="min-w-0 pt-2">
            <div className={STACK_CLASS.lg}>
              {renderChildren(panel === undefined ? undefined : [panel], buildChild)}
            </div>
          </TabsContent>
        )
      })}
    </TabsPrimitiveRoot>
  )
})

const DIALOG_VARIANT = {
  default: 'default',
  secondary: 'secondary',
  outline: 'outline'
} as const

const DialogApi = {
  name: 'Dialog',
  schema: z
    .object({
      triggerLabel: CommonSchemas.DynamicString,
      title: CommonSchemas.DynamicString,
      description: CommonSchemas.DynamicString.optional(),
      children: CommonSchemas.ChildList,
      variant: z.enum(['default', 'secondary', 'outline']).optional()
    })
    .strict()
}

const Dialog = createComponentImplementation(DialogApi, ({ props, buildChild }) => (
  <DialogPrimitiveRoot>
    <DialogTrigger
      render={
        <Button type="button" size="sm" variant={DIALOG_VARIANT[props.variant ?? 'outline']} />
      }
    >
      {props.triggerLabel}
    </DialogTrigger>
    <DialogContent className="max-h-[min(85dvh,44rem)] grid-rows-[auto_minmax(0,1fr)] sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{props.title}</DialogTitle>
        {props.description ? <DialogDescription>{props.description}</DialogDescription> : null}
      </DialogHeader>
      <div className={cn(STACK_CLASS.lg, 'min-h-0 overflow-y-auto pe-1')}>
        {renderChildren(props.children, buildChild)}
      </div>
    </DialogContent>
  </DialogPrimitiveRoot>
))

/**
 * Container entries of the app A2UI catalog, built on the app's Tabs and Dialog primitives.
 * @chrome custom - Catalog-driven A2UI Dialog renders agent layout data with a bounded scroll body; no fixed app shell fits.
 */
export const containerComponents = [Tabs, Dialog]
