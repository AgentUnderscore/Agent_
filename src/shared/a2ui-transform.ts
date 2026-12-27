/** Filter operators an A2UI data table may ask for; no expressions or code. */
export type A2uiFilterOp =
  | 'equals'
  | 'notEquals'
  | 'contains'
  | 'startsWith'
  | 'greaterThan'
  | 'lessThan'
  | 'greaterOrEqual'
  | 'lessOrEqual'

/** Aggregate operators an A2UI data table may show above its rows. */
export type A2uiAggregateOp = 'sum' | 'avg' | 'min' | 'max' | 'count'

/** One declarative filter on a table column. */
export interface A2uiFilter {
  column: string
  op: A2uiFilterOp
  value?: string | number | boolean
}

/** One declarative sort on a table column. */
export interface A2uiSort {
  column: string
  direction: 'asc' | 'desc'
}

/** One declared aggregate to compute over the filtered rows. */
export interface A2uiAggregate {
  column: string
  op: A2uiAggregateOp
  label: string
}

/** One computed aggregate to display above a table. */
export interface A2uiAggregateValue {
  label: string
  value: number
}

/** A table row: a plain record of cell values. */
export type A2uiRow = Record<string, unknown>

function finiteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function comparable(left: unknown, right: unknown): number {
  const leftNumber = finiteNumber(left)
  const rightNumber = finiteNumber(right)
  if (leftNumber !== null && rightNumber !== null) return leftNumber - rightNumber
  if (typeof left === 'boolean' && typeof right === 'boolean') {
    return Number(left) - Number(right)
  }
  return String(left ?? '').localeCompare(String(right ?? ''), undefined, {
    numeric: true,
    sensitivity: 'base'
  })
}

function matches(row: A2uiRow, filter: A2uiFilter): boolean {
  const cell = row[filter.column]
  const target = filter.value
  switch (filter.op) {
    case 'equals':
      return comparable(cell, target) === 0
    case 'notEquals':
      return comparable(cell, target) !== 0
    case 'contains':
      return String(cell ?? '')
        .toLowerCase()
        .includes(String(target ?? '').toLowerCase())
    case 'startsWith':
      return String(cell ?? '')
        .toLowerCase()
        .startsWith(String(target ?? '').toLowerCase())
    case 'greaterThan':
      return comparable(cell, target) > 0
    case 'lessThan':
      return comparable(cell, target) < 0
    case 'greaterOrEqual':
      return comparable(cell, target) >= 0
    case 'lessOrEqual':
      return comparable(cell, target) <= 0
  }
}

/**
 * When to use: apply the declarative filters of an A2UI DataTable to its rows.
 * Every filter must match (AND); unknown columns compare against undefined.
 */
export function filterA2uiRows(
  rows: readonly A2uiRow[],
  filters: readonly A2uiFilter[]
): A2uiRow[] {
  if (filters.length === 0) return [...rows]
  return rows.filter((row) => filters.every((filter) => matches(row, filter)))
}

/**
 * When to use: sort A2UI DataTable rows by one declared column, keeping the
 * original order for ties. Numbers compare numerically and text naturally.
 */
export function sortA2uiRows(rows: readonly A2uiRow[], sort: A2uiSort | undefined): A2uiRow[] {
  if (!sort) return [...rows]
  const direction = sort.direction === 'desc' ? -1 : 1
  return rows
    .map((row, index) => ({ row, index }))
    .sort((left, right) => {
      const order = comparable(left.row[sort.column], right.row[sort.column]) * direction
      return order !== 0 ? order : left.index - right.index
    })
    .map((entry) => entry.row)
}

/**
 * When to use: compute the declared sum, average, min, max or count aggregates
 * over A2UI DataTable rows without evaluating any agent-provided expression.
 */
export function aggregateA2uiRows(
  rows: readonly A2uiRow[],
  aggregates: readonly A2uiAggregate[]
): A2uiAggregateValue[] {
  return aggregates.map((aggregate) => {
    if (aggregate.op === 'count') return { label: aggregate.label, value: rows.length }
    const values = rows
      .map((row) => finiteNumber(row[aggregate.column]))
      .filter((value): value is number => value !== null)
    if (values.length === 0) return { label: aggregate.label, value: 0 }
    const total = values.reduce((sum, value) => sum + value, 0)
    if (aggregate.op === 'sum') return { label: aggregate.label, value: total }
    if (aggregate.op === 'avg') {
      return { label: aggregate.label, value: Math.round((total / values.length) * 100) / 100 }
    }
    if (aggregate.op === 'min') return { label: aggregate.label, value: Math.min(...values) }
    return { label: aggregate.label, value: Math.max(...values) }
  })
}
