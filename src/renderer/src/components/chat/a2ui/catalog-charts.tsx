/* eslint-disable react-refresh/only-export-components -- Catalog registries are built once, not hot-refreshed as React components. */
import type { ComponentProps, CSSProperties, ReactNode } from 'react'
import { CommonSchemas } from '@a2ui/web_core/v1_0'
import { createComponentImplementation } from '@a2ui/react'
import { areaY, barY, defineChart, dot, lineY } from '@tanstack/charts'
import { pie, polar, radialArc } from '@tanstack/charts/polar'
import { Chart } from '@tanstack/charts/react'
import { scaleBand } from '@tanstack/charts/scales/band'
import { scaleLinear } from '@tanstack/charts/scales/linear'
import { scalePoint } from '@tanstack/charts/scales/point'
import { z } from 'zod3'
import { label } from '../../../../../shared/labels'
import { STACK_CLASS } from './catalog-styles'

const CHART_VARS = {
  '--ts-chart-1': 'var(--chart-1)',
  '--ts-chart-2': 'var(--chart-2)',
  '--ts-chart-3': 'var(--chart-3)',
  '--ts-chart-4': 'var(--chart-4)',
  '--ts-chart-5': 'var(--chart-5)',
  '--ts-chart-6': 'var(--chart-6)',
  '--ts-chart-7': 'var(--chart-7)',
  '--ts-chart-8': 'var(--chart-8)',
  '--ts-chart-9': 'var(--chart-9)',
  '--ts-chart-10': 'var(--chart-10)',
  color: 'var(--foreground)'
} as unknown as CSSProperties

// Theme-mixed variants keep marks above 3:1 on both the light and dark card
// surfaces; the raw light chart tokens are too pale for marks on their own.
const CHART_COLOR = {
  '1': 'color-mix(in oklab, var(--chart-1) 55%, var(--foreground))',
  '2': 'color-mix(in oklab, var(--chart-2) 55%, var(--foreground))',
  '3': 'var(--chart-3)',
  '4': 'color-mix(in oklab, var(--chart-4) 55%, var(--foreground))',
  '5': 'color-mix(in oklab, var(--chart-5) 55%, var(--foreground))',
  '6': 'var(--chart-6)',
  '7': 'var(--chart-7)',
  '8': 'var(--chart-8)',
  '9': 'var(--chart-9)',
  '10': 'var(--chart-10)'
} as const

interface ChartRow {
  label: string
  value: number
}

interface ScatterRow {
  x: number
  y: number
  label?: string
}

interface PieSlice {
  id: string
  label: string
  value: number
}

const CHART_PALETTE = [
  CHART_COLOR['1'],
  CHART_COLOR['2'],
  CHART_COLOR['3'],
  CHART_COLOR['4'],
  CHART_COLOR['5'],
  CHART_COLOR['6'],
  CHART_COLOR['7'],
  CHART_COLOR['8'],
  CHART_COLOR['9'],
  CHART_COLOR['10']
] as const

function objectRows(value: unknown, limit: number): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) return []
  return value
    .filter(
      (entry): entry is Record<string, unknown> =>
        Boolean(entry) && typeof entry === 'object' && !Array.isArray(entry)
    )
    .slice(0, limit)
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** Read label/value rows from a literal or data-bound array, bounded for display. */
function chartRows(value: unknown): ChartRow[] {
  return objectRows(value, 24).flatMap((row) => {
    const rawLabel = row.label ?? row.name
    const rawValue = finiteNumber(row.value)
    if (typeof rawLabel !== 'string' && typeof rawLabel !== 'number') return []
    if (rawValue === null) return []
    return [{ label: String(rawLabel).slice(0, 40), value: rawValue }]
  })
}

/** Read x/y scatter rows from a literal or data-bound array, bounded for display. */
function scatterRows(value: unknown): ScatterRow[] {
  return objectRows(value, 60).flatMap((row) => {
    const x = finiteNumber(row.x)
    const y = finiteNumber(row.y)
    if (x === null || y === null) return []
    const label = typeof row.label === 'string' ? row.label.slice(0, 40) : undefined
    return [{ x, y, ...(label ? { label } : {}) }]
  })
}

/** Positive slices only, bounded, with stable ids for the polar arc keys. */
function pieSlices(value: unknown): PieSlice[] {
  return chartRows(value)
    .filter((row) => row.value > 0)
    .slice(0, 8)
    .map((row, index) => ({ id: `${index}:${row.label}`, label: row.label, value: row.value }))
}

const chartFrame = {
  title: CommonSchemas.DynamicString.optional(),
  description: CommonSchemas.DynamicString.optional(),
  data: CommonSchemas.DynamicValue,
  color: z.enum(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']).optional(),
  height: z.number().int().min(140).max(360).optional()
}

const chartBase = {
  ...chartFrame,
  xLabel: CommonSchemas.DynamicString.optional(),
  yLabel: CommonSchemas.DynamicString.optional()
}

function ChartPanel({
  title,
  description,
  children
}: {
  title?: string
  description?: string
  children: ReactNode
}): React.JSX.Element {
  return (
    <figure className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-card p-3 text-foreground [[data-a2ui-row]>&]:flex-[1_1_24rem] [[data-a2ui-row]>[data-a2ui-id]>&]:flex-[1_1_24rem]">
      {title || description ? (
        <figcaption className={STACK_CLASS.xs}>
          {title ? <span className="text-xs font-semibold text-foreground">{title}</span> : null}
          {description ? (
            <span className="text-[11px] leading-relaxed text-muted-foreground">{description}</span>
          ) : null}
        </figcaption>
      ) : null}
      <div style={CHART_VARS} className="min-w-0 text-foreground">
        {children}
      </div>
    </figure>
  )
}

type ChartDefinition = ComponentProps<typeof Chart>['definition']

interface ChartDataProps {
  title?: string
  description?: string
  data?: unknown
  xLabel?: string
  yLabel?: string
  color?: '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10'
  height?: number
}

function axisSpec(text?: string): { axis?: { label: string } } {
  return text ? { axis: { label: text } } : {}
}

/** Shared value-axis config: a nice linear scale with horizontal grid lines. */
function valueAxis(yLabel?: string): {
  scale: typeof scaleLinear
  nice: true
  grid: true
  axis?: { label: string }
} {
  return { scale: scaleLinear, nice: true, grid: true, ...axisSpec(yLabel) }
}

/** Build the TanStack chart definition for one chart kind from shared rows and props. */
function buildChart(
  kind: 'bar' | 'line' | 'area',
  rows: ChartRow[],
  props: ChartDataProps
): ChartDefinition {
  const color = CHART_COLOR[props.color ?? '2']
  if (kind === 'bar') {
    return defineChart({
      marks: [barY(rows, { x: 'label', y: 'value', fill: color, inset: 2, radius: 4 })],
      scales: {
        x: { scale: () => scaleBand<string>().padding(0.18), ...axisSpec(props.xLabel) },
        y: valueAxis(props.yLabel)
      }
    })
  }
  const x = { scale: () => scalePoint<string>().padding(0.3), ...axisSpec(props.xLabel) }
  if (kind === 'area') {
    return defineChart({
      marks: [
        areaY(rows, { x: 'label', y: 'value', fill: color, fillOpacity: 0.22 }),
        lineY(rows, { x: 'label', y: 'value', points: true, stroke: color, strokeWidth: 2 })
      ],
      scales: { x, y: valueAxis(props.yLabel) }
    })
  }
  return defineChart({
    marks: [lineY(rows, { x: 'label', y: 'value', points: true, stroke: color, strokeWidth: 2 })],
    scales: { x, y: valueAxis(props.yLabel) }
  })
}

function buildScatter(rows: ScatterRow[], props: ChartDataProps): ChartDefinition {
  const color = CHART_COLOR[props.color ?? '2']
  return defineChart({
    marks: [dot(rows, { x: 'x', y: 'y', r: 5, fill: color })],
    scales: {
      x: { scale: scaleLinear, nice: true, grid: true, ...axisSpec(props.xLabel) },
      y: valueAxis(props.yLabel)
    }
  })
}

function buildPolar(slices: PieSlice[], donut: boolean): ChartDefinition {
  const data = pie(slices, { value: 'value' })
  return defineChart({
    marks: [
      polar({
        inset: 8,
        radiusRatio: 0.82,
        marks: [
          radialArc(data, {
            innerRadius: donut ? ({ radius }) => radius * 0.58 : 0,
            cornerRadius: 4,
            color: 'id',
            key: 'id'
          })
        ],
        scales: { angle: null, radius: null }
      })
    ],
    scales: { x: null, y: null },
    color: {
      domain: slices.map((slice) => slice.id),
      range: slices.map((_, index) => CHART_PALETTE[index % CHART_PALETTE.length])
    }
  })
}

function PieLegend({ slices }: { slices: PieSlice[] }): React.JSX.Element {
  return (
    <ul className="mt-2 flex list-none flex-wrap gap-x-3 gap-y-1.5 p-0 text-xs text-muted-foreground">
      {slices.map((slice, index) => (
        <li key={slice.id} className="flex min-w-0 items-center gap-1.5">
          <span
            aria-hidden="true"
            className="size-2.5 shrink-0 rounded-sm"
            style={{ background: CHART_PALETTE[index % CHART_PALETTE.length] }}
          />
          <span className="truncate text-foreground">{slice.label}</span>
          <span className="tabular-nums">{slice.value}</span>
        </li>
      ))}
    </ul>
  )
}

/** Shared chart frame: the panel, the empty state, the TanStack chart and an optional legend. */
function ChartView({
  title,
  description,
  yLabel,
  height,
  definition,
  legend
}: Pick<ChartDataProps, 'title' | 'description' | 'yLabel' | 'height'> & {
  definition: ChartDefinition | null
  legend?: ReactNode
}): React.JSX.Element {
  return (
    <ChartPanel title={title} description={description}>
      {definition ? (
        <>
          <Chart
            definition={definition}
            height={height ?? 220}
            ariaLabel={title ?? yLabel ?? label('chat.a2ui.chart.label')}
            ariaDescription={description}
            className="w-full"
          />
          {legend}
        </>
      ) : (
        <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
          {label('chat.a2ui.chart.empty')}
        </p>
      )}
    </ChartPanel>
  )
}

/** Render chart rows for one chart kind, falling back to the empty state. */
function ChartBody({
  kind,
  ...props
}: ChartDataProps & { kind: 'bar' | 'line' | 'area' }): React.JSX.Element {
  const rows = chartRows(props.data)
  const definition = rows.length === 0 ? null : buildChart(kind, rows, props)
  return <ChartView {...props} definition={definition} />
}

function ScatterBody(props: ChartDataProps): React.JSX.Element {
  const rows = scatterRows(props.data)
  const definition = rows.length === 0 ? null : buildScatter(rows, props)
  return <ChartView {...props} definition={definition} />
}

function PieBody({ donut, ...props }: ChartDataProps & { donut: boolean }): React.JSX.Element {
  const slices = pieSlices(props.data)
  const definition = slices.length === 0 ? null : buildPolar(slices, donut)
  return (
    <ChartView
      {...props}
      yLabel={undefined}
      definition={definition}
      legend={slices.length > 0 ? <PieLegend slices={slices} /> : undefined}
    />
  )
}

const BarChartApi = { name: 'BarChart', schema: z.object(chartBase).strict() }
const LineChartApi = { name: 'LineChart', schema: z.object(chartBase).strict() }
const AreaChartApi = { name: 'AreaChart', schema: z.object(chartBase).strict() }
const ScatterChartApi = { name: 'ScatterChart', schema: z.object(chartBase).strict() }
const PieChartApi = { name: 'PieChart', schema: z.object(chartFrame).strict() }
const DonutChartApi = { name: 'DonutChart', schema: z.object(chartFrame).strict() }

const BarChart = createComponentImplementation(BarChartApi, ({ props }) => (
  <ChartBody kind="bar" {...props} />
))

const LineChart = createComponentImplementation(LineChartApi, ({ props }) => (
  <ChartBody kind="line" {...props} />
))

const AreaChart = createComponentImplementation(AreaChartApi, ({ props }) => (
  <ChartBody kind="area" {...props} />
))

const ScatterChart = createComponentImplementation(ScatterChartApi, ({ props }) => (
  <ScatterBody {...props} />
))

const PieChart = createComponentImplementation(PieChartApi, ({ props }) => (
  <PieBody {...props} donut={false} />
))

const DonutChart = createComponentImplementation(DonutChartApi, ({ props }) => (
  <PieBody {...props} donut />
))

/** Chart entries of the app A2UI catalog, drawn with TanStack Charts. */
export const chartComponents = [BarChart, LineChart, AreaChart, PieChart, DonutChart, ScatterChart]
