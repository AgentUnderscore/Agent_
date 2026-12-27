import { describe, expect, it } from 'vitest'
import { aggregateA2uiRows, filterA2uiRows, sortA2uiRows, type A2uiRow } from './a2ui-transform'

const rows: A2uiRow[] = [
  { region: 'EMEA', owner: 'Maya', revenue: 120, active: true },
  { region: 'APAC', owner: 'Ravi', revenue: 80, active: false },
  { region: 'EMEA', owner: 'Sofia', revenue: 200, active: true }
]

describe('A2UI data transforms', () => {
  it('filters by equality, text operators and numeric comparisons', () => {
    expect(filterA2uiRows(rows, [{ column: 'region', op: 'equals', value: 'emea' }])).toHaveLength(
      2
    )
    expect(filterA2uiRows(rows, [{ column: 'owner', op: 'startsWith', value: 'r' }])).toHaveLength(
      1
    )
    expect(filterA2uiRows(rows, [{ column: 'owner', op: 'contains', value: 'fi' }])).toHaveLength(1)
    expect(
      filterA2uiRows(rows, [{ column: 'revenue', op: 'greaterThan', value: 100 }])
    ).toHaveLength(2)
    expect(
      filterA2uiRows(rows, [{ column: 'revenue', op: 'lessOrEqual', value: 80 }])
    ).toHaveLength(1)
    expect(
      filterA2uiRows(rows, [
        { column: 'region', op: 'equals', value: 'EMEA' },
        { column: 'revenue', op: 'greaterThan', value: 150 }
      ])
    ).toEqual([rows[2]])
  })

  it('sorts numerically or naturally and keeps tie order', () => {
    expect(
      sortA2uiRows(rows, { column: 'revenue', direction: 'desc' }).map((r) => r.revenue)
    ).toEqual([200, 120, 80])
    expect(sortA2uiRows(rows, { column: 'region', direction: 'asc' }).map((r) => r.region)).toEqual(
      ['APAC', 'EMEA', 'EMEA']
    )
  })

  it('aggregates without evaluating expressions', () => {
    expect(
      aggregateA2uiRows(rows, [
        { column: 'revenue', op: 'sum', label: 'Total' },
        { column: 'revenue', op: 'avg', label: 'Average' },
        { column: 'revenue', op: 'min', label: 'Min' },
        { column: 'revenue', op: 'max', label: 'Max' },
        { column: 'owner', op: 'count', label: 'Rows' }
      ])
    ).toEqual([
      { label: 'Total', value: 400 },
      { label: 'Average', value: 133.33 },
      { label: 'Min', value: 80 },
      { label: 'Max', value: 200 },
      { label: 'Rows', value: 3 }
    ])
  })

  it('handles empty and malformed rows safely', () => {
    expect(aggregateA2uiRows([], [{ column: 'revenue', op: 'avg', label: 'Average' }])).toEqual([
      { label: 'Average', value: 0 }
    ])
    expect(filterA2uiRows(rows, [{ column: 'missing', op: 'equals', value: 'x' }])).toEqual([])
  })
})
