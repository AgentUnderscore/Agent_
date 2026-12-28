import { describe, expect, it } from 'vitest'
import {
  A2UI_COMPONENT_GROUPS,
  A2UI_COMPONENT_NAMES,
  A2UI_MAX_COMPONENTS,
  A2UI_MAX_SURFACES
} from './a2ui'
import {
  A2UI_REFERENCE,
  A2UI_REFERENCE_GROUPS,
  a2uiGroupReferenceText,
  a2uiReference,
  a2uiReferenceIndex,
  a2uiReferenceText
} from './a2ui-reference'

describe('A2UI reference catalog', () => {
  it('covers every allowlisted component once, in its declared group', () => {
    expect(A2UI_REFERENCE.map((entry) => entry.name)).toEqual([...A2UI_COMPONENT_NAMES])
    expect(new Set(A2UI_REFERENCE.map((entry) => entry.name)).size).toBe(
      A2UI_COMPONENT_NAMES.length
    )
    expect([...A2UI_REFERENCE_GROUPS]).toEqual(Object.keys(A2UI_COMPONENT_GROUPS))
    for (const entry of A2UI_REFERENCE) {
      expect(A2UI_COMPONENT_GROUPS[entry.group]).toContain(entry.name)
      expect(entry.summary.length).toBeGreaterThan(0)
      expect(entry.props.length).toBeGreaterThan(0)
      expect(entry.example).toContain('"component"')
    }
  })

  it('looks up components case-insensitively and formats exact props with an example', () => {
    expect(a2uiReference('barchart')?.name).toBe('BarChart')
    expect(a2uiReference('nope')).toBeUndefined()
    const text = a2uiReferenceText('DataTable')
    expect(text).toContain('DataTable (data)')
    expect(text).toContain('filters?')
    expect(text).toContain('Example: {')
    expect(text).toContain('UAX #31')
    expect(text).toContain('Each render call is self-contained')
    expect(a2uiReferenceText('nope')).toBeUndefined()
  })

  it('prints a compact index with all names and chart/limits reminders', () => {
    const index = a2uiReferenceIndex()
    for (const name of A2UI_COMPONENT_NAMES) expect(index).toContain(name)
    expect(index).toContain('@path')
    expect(index).toContain('UAX #31')
    expect(index).toContain('Each render call is self-contained')
    expect(index).toContain('color "1"-"10"')
    expect(index).toContain(`up to ${A2UI_MAX_SURFACES} surfaces`)
    expect(index).toContain(`${A2UI_MAX_COMPONENTS} components`)
    expect(index).toContain('Charts:')
  })

  it('lists a whole group with props and examples', () => {
    const charts = a2uiGroupReferenceText('charts')
    expect(charts).toContain('BarChart')
    expect(charts).toContain('DonutChart')
    expect(charts).toContain('ScatterChart')
    expect(charts).toContain('Props:')
    expect(charts).toContain('UAX #31')
    expect(charts).toContain('Column')
    expect(charts).toContain('"1"-"10"')
    expect(charts).not.toContain('DataTable')
  })
})
