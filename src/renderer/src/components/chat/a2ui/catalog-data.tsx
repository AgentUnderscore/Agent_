/* eslint-disable react-refresh/only-export-components -- Catalog registries are built once, not hot-refreshed as React components. */
import { CommonSchemas } from '@a2ui/web_core/v1_0'
import { createComponentImplementation } from '@a2ui/react'
import { Check, Circle, Clock, Minus, TrendingDown, TrendingUp } from 'lucide-react'
import { cn } from 'cn'
import { z } from 'zod3'
import { label } from '../../../../../shared/labels'
import {
  aggregateA2uiRows,
  filterA2uiRows,
  sortA2uiRows
} from '../../../../../shared/a2ui-transform'
import { COMMON_PROPS, formatValue, renderChildren, toneClass } from './catalog-kit'
import { FIELD_HINT_CLASS, MUTED_LABEL_CLASS, STACK_CLASS } from './catalog-styles'

const TREND_ICON_CLASS = 'size-3.5 shrink-0'

const StatApi = {
  name: 'Stat',
  schema: z
    .object({
      label: CommonSchemas.DynamicString,
      value: CommonSchemas.DynamicValue,
      delta: CommonSchemas.DynamicString.optional(),
      trend: z.enum(['up', 'down', 'flat']).optional(),
      hint: CommonSchemas.DynamicString.optional(),
      tone: COMMON_PROPS.tone
    })
    .strict()
}

const Stat = createComponentImplementation(StatApi, ({ props }) => {
  const shown =
    typeof props.value === 'number' ? formatValue(props.value) : String(props.value ?? '—')
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-xl border border-border bg-card p-3 text-foreground">
      <p className={MUTED_LABEL_CLASS}>{props.label}</p>
      <p
        className={cn(
          'text-2xl leading-tight font-semibold tracking-tight tabular-nums',
          toneClass(props.tone)
        )}
      >
        {shown}
      </p>
      {props.delta || props.trend ? (
        <p className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
          {props.trend === 'up' ? (
            <TrendingUp aria-hidden="true" className={TREND_ICON_CLASS} />
          ) : props.trend === 'down' ? (
            <TrendingDown aria-hidden="true" className={TREND_ICON_CLASS} />
          ) : (
            <Minus aria-hidden="true" className={TREND_ICON_CLASS} />
          )}
          {props.delta ? <span className="truncate">{props.delta}</span> : null}
        </p>
      ) : null}
      {props.hint ? (
        <p className="text-[11px] leading-relaxed text-muted-foreground">{props.hint}</p>
      ) : null}
    </div>
  )
})

const STAT_COLUMNS = {
  '2': 'grid-cols-1 sm:grid-cols-2',
  '3': 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3',
  '4': 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
} as const

const StatGroupApi = {
  name: 'StatGroup',
  schema: z
    .object({
      children: CommonSchemas.ChildList,
      columns: z.enum(['2', '3', '4']).optional()
    })
    .strict()
}

const StatGroup = createComponentImplementation(StatGroupApi, ({ props, buildChild }) => (
  <div className={cn('grid min-w-0 gap-3', STAT_COLUMNS[props.columns ?? '3'])}>
    {renderChildren(props.children, buildChild)}
  </div>
))

const KeyValueListApi = {
  name: 'KeyValueList',
  schema: z
    .object({
      title: CommonSchemas.DynamicString.optional(),
      items: z
        .array(
          z
            .object({
              label: CommonSchemas.DynamicString,
              value: CommonSchemas.DynamicValue,
              hint: CommonSchemas.DynamicString.optional()
            })
            .strict()
        )
        .min(1)
        .max(30)
    })
    .strict()
}

const KeyValueList = createComponentImplementation(KeyValueListApi, ({ props }) => (
  <section className={STACK_CLASS.lg}>
    {props.title ? (
      <h4 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        {props.title}
      </h4>
    ) : null}
    <dl className="flex min-w-0 flex-col">
      {props.items.map((item, index) => (
        <div
          key={`${item.label}:${index}`}
          className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-b border-border/60 py-1.5 last:border-b-0"
        >
          <dt className="min-w-0 text-xs text-muted-foreground">{item.label}</dt>
          <dd className="min-w-0 text-right text-xs font-medium break-words text-foreground">
            {formatValue(item.value)}
            {item.hint ? (
              <span className="block text-[11px] font-normal text-muted-foreground">
                {item.hint}
              </span>
            ) : null}
          </dd>
        </div>
      ))}
    </dl>
  </section>
))

const ProgressApi = {
  name: 'Progress',
  schema: z
    .object({
      label: CommonSchemas.DynamicString.optional(),
      value: CommonSchemas.DynamicNumber,
      max: z.number().positive().optional(),
      unit: CommonSchemas.DynamicString.optional(),
      showValue: z.boolean().optional(),
      tone: z.enum(['default', 'accent', 'danger']).optional()
    })
    .strict()
}

const PROGRESS_FILL = {
  default: 'bg-primary',
  accent: 'bg-primary',
  danger: 'bg-destructive'
} as const

const Progress = createComponentImplementation(ProgressApi, ({ props }) => {
  const max = props.max ?? 100
  const clamped = Math.min(Math.max(props.value ?? 0, 0), max)
  const percent = Math.round((clamped / max) * 100)
  const shown = `${Math.round(clamped)}${props.unit ?? ''}`
  return (
    <div className={STACK_CLASS.md}>
      <div className="flex min-w-0 items-baseline justify-between gap-2">
        <span className="min-w-0 truncate text-xs font-medium text-foreground">
          {props.label ?? label('chat.a2ui.progress.label')}
        </span>
        {props.showValue !== false ? (
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{shown}</span>
        ) : null}
      </div>
      <div
        role="progressbar"
        aria-label={props.label ?? label('chat.a2ui.progress.label')}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={clamped}
        aria-valuetext={shown}
        className="h-2 w-full overflow-hidden rounded-full bg-muted"
      >
        <div
          className={cn(
            'h-full rounded-full transition-[width]',
            PROGRESS_FILL[props.tone ?? 'default']
          )}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  )
})

const tableColumnSchema = z
  .object({
    key: z.string().min(1).max(60),
    label: CommonSchemas.DynamicString,
    align: z.enum(['start', 'center', 'end']).optional()
  })
  .strict()

function tableRows(value: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) return []
  return value
    .filter(
      (row): row is Record<string, unknown> =>
        Boolean(row) && typeof row === 'object' && !Array.isArray(row)
    )
    .slice(0, 50)
}

function cellClass(align: 'start' | 'center' | 'end' | undefined, header: boolean): string {
  return cn(
    'px-3 py-2 align-top',
    align === 'end' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left',
    header ? 'text-xs font-medium text-muted-foreground' : 'text-xs text-foreground'
  )
}

const filterSchema = z
  .object({
    column: z.string().min(1).max(60),
    op: z.enum([
      'equals',
      'notEquals',
      'contains',
      'startsWith',
      'greaterThan',
      'lessThan',
      'greaterOrEqual',
      'lessOrEqual'
    ]),
    value: z.union([z.string().max(200), z.number(), z.boolean()]).optional()
  })
  .strict()

const sortSchema = z
  .object({
    column: z.string().min(1).max(60),
    direction: z.enum(['asc', 'desc'])
  })
  .strict()

const aggregateSchema = z
  .object({
    column: z.string().min(1).max(60),
    op: z.enum(['sum', 'avg', 'min', 'max', 'count']),
    label: CommonSchemas.DynamicString
  })
  .strict()

const DataTableApi = {
  name: 'DataTable',
  schema: z
    .object({
      caption: CommonSchemas.DynamicString.optional(),
      emptyText: CommonSchemas.DynamicString.optional(),
      columns: z.array(tableColumnSchema).min(1).max(10),
      rows: CommonSchemas.DynamicValue,
      sort: sortSchema.optional(),
      filters: z.array(filterSchema).max(8).optional(),
      aggregates: z.array(aggregateSchema).max(6).optional()
    })
    .strict()
}

function TableSummary({
  items
}: {
  items: Array<{ label: string; value: number }>
}): React.JSX.Element | null {
  if (items.length === 0) return null
  return (
    <dl className="flex min-w-0 flex-wrap gap-x-4 gap-y-1 border-b border-border px-3 py-2">
      {items.map((item, index) => (
        <div key={`${item.label}:${index}`} className="flex min-w-0 items-baseline gap-1.5">
          <dt className={MUTED_LABEL_CLASS}>{item.label}</dt>
          <dd className="text-xs font-medium tabular-nums text-foreground">
            {formatValue(item.value)}
          </dd>
        </div>
      ))}
    </dl>
  )
}

const DataTable = createComponentImplementation(DataTableApi, ({ props }) => {
  const source = tableRows(props.rows)
  const filtered = filterA2uiRows(source, props.filters ?? [])
  const sorted = sortA2uiRows(filtered, props.sort)
  const rows = sorted
  const summary = aggregateA2uiRows(
    sorted,
    (props.aggregates ?? []).map((item) => ({ ...item, label: item.label ?? item.column }))
  )
  return (
    <div className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-card">
      <TableSummary items={summary} />
      <div className="min-w-0 overflow-x-auto">
        <table className="w-full min-w-max border-collapse text-sm">
          {props.caption ? (
            <caption className="px-3 pt-2.5 pb-1 text-left text-xs text-muted-foreground">
              {props.caption}
            </caption>
          ) : null}
          <thead className="border-b border-border bg-muted/40">
            <tr>
              {props.columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  aria-sort={
                    props.sort?.column === column.key
                      ? props.sort.direction === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : undefined
                  }
                  className={cellClass(column.align, true)}
                >
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={props.columns.length}
                  className="px-3 py-4 text-center text-xs text-muted-foreground"
                >
                  {props.emptyText ?? label('chat.a2ui.table.empty')}
                </td>
              </tr>
            ) : (
              rows.map((row, rowIndex) => (
                <tr key={rowIndex} className="border-b border-border/60 last:border-b-0">
                  {props.columns.map((column) => (
                    <td key={column.key} className={cellClass(column.align, false)}>
                      {formatValue(row[column.key])}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
})

const timelineStatusSchema = z.enum(['done', 'active', 'pending'])

const TimelineApi = {
  name: 'Timeline',
  schema: z
    .object({
      title: CommonSchemas.DynamicString.optional(),
      items: z
        .array(
          z
            .object({
              title: CommonSchemas.DynamicString,
              description: CommonSchemas.DynamicString.optional(),
              time: CommonSchemas.DynamicString.optional(),
              status: timelineStatusSchema.optional()
            })
            .strict()
        )
        .min(1)
        .max(20)
    })
    .strict()
}

function timelineDot(status: 'done' | 'active' | 'pending' | undefined): React.JSX.Element {
  if (status === 'done') {
    return (
      <span className="flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
        <Check aria-hidden="true" className="size-3" />
      </span>
    )
  }
  if (status === 'active') {
    return (
      <span className="flex size-4 items-center justify-center rounded-full border-2 border-primary bg-card">
        <Circle aria-hidden="true" className="size-1.5 fill-primary text-primary" />
      </span>
    )
  }
  return (
    <span className="flex size-4 items-center justify-center rounded-full border border-border bg-card text-muted-foreground">
      <Clock aria-hidden="true" className="size-2.5" />
    </span>
  )
}

const TIMELINE_STATUS_LABEL = {
  done: 'chat.a2ui.timeline.done',
  active: 'chat.a2ui.timeline.active',
  pending: 'chat.a2ui.timeline.pending'
} as const

const Timeline = createComponentImplementation(TimelineApi, ({ props }) => (
  <section className={STACK_CLASS.lg}>
    {props.title ? (
      <h4 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        {props.title}
      </h4>
    ) : null}
    <ol className="flex min-w-0 list-none flex-col gap-0 p-0">
      {props.items.map((item, index) => (
        <li key={`${item.title}:${index}`} className="flex min-w-0 gap-2.5">
          <span className="flex shrink-0 flex-col items-center">
            {timelineDot(item.status)}
            {index < props.items.length - 1 ? (
              <span className="my-0.5 w-px flex-1 bg-border" />
            ) : null}
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5 pb-3">
            <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2">
              <p className="text-xs font-medium text-foreground">
                {item.status ? (
                  <span className="sr-only">{label(TIMELINE_STATUS_LABEL[item.status])}: </span>
                ) : null}
                {item.title}
              </p>
              {item.time ? (
                <span className="shrink-0 text-[11px] text-muted-foreground">{item.time}</span>
              ) : null}
            </div>
            {item.description ? <p className={FIELD_HINT_CLASS}>{item.description}</p> : null}
          </div>
        </li>
      ))}
    </ol>
  </section>
))

/** Data-display entries of the app A2UI catalog. */
export const dataComponents = [Stat, StatGroup, KeyValueList, Progress, DataTable, Timeline]
