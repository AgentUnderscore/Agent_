import { describe, expect, it } from 'vitest'
import {
  A2UI_CATALOG_ID,
  A2UI_COMPONENT_NAMES,
  A2UI_MAX_COMPONENTS,
  A2UI_MAX_SURFACES,
  checkA2uiRenderBudget,
  isA2uiIdentifier,
  isA2uiRenderTool,
  parseA2uiRenderInput,
  type A2uiRenderInput
} from './a2ui'

function renderInput(overrides: Partial<A2uiRenderInput> = {}): A2uiRenderInput {
  return {
    title: 'Demo',
    messages: [
      { version: '1.0', createSurface: { surfaceId: 'demo', catalogId: A2UI_CATALOG_ID } },
      {
        version: '1.0',
        updateComponents: {
          surfaceId: 'demo',
          components: [
            { id: 'root', component: 'Column', children: ['hello'] },
            { id: 'hello', component: 'Text', text: 'Hello' }
          ]
        }
      }
    ],
    ...overrides
  }
}

describe('A2UI tool contract', () => {
  it('recognizes the render tool however OpenCode prefixes it', () => {
    expect(isA2uiRenderTool('a2ui_render')).toBe(true)
    expect(isA2uiRenderTool('mcp__a2ui__render')).toBe(true)
    expect(isA2uiRenderTool('a2ui-render')).toBe(true)
    expect(isA2uiRenderTool('question')).toBe(false)
    expect(isA2uiRenderTool('a2ui_search')).toBe(false)
  })

  it('parses a valid v1.0 call and reports its surface ids', () => {
    const parsed = parseA2uiRenderInput(renderInput())
    expect(parsed).not.toBeNull()
    expect(checkA2uiRenderBudget(renderInput())).toEqual({
      ok: true,
      surfaceIds: ['demo'],
      componentCount: 2
    })
  })

  it('rejects wrong versions, multiple operations and non-object messages', () => {
    expect(
      parseA2uiRenderInput({ messages: [{ version: '0.9', createSurface: { surfaceId: 's' } }] })
    ).toBeNull()
    expect(
      parseA2uiRenderInput({
        messages: [
          {
            version: '1.0',
            createSurface: { surfaceId: 's' },
            deleteSurface: { surfaceId: 's' }
          }
        ]
      })
    ).toBeNull()
    expect(parseA2uiRenderInput({ messages: ['not-an-object'] })).toBeNull()
  })

  it('requires component ids to be valid UAX #31 identifiers', () => {
    for (const valid of ['s_cheapest', 'chartEarly', '_root', 'données']) {
      expect(isA2uiIdentifier(valid)).toBe(true)
    }
    for (const invalid of ['', '1chart', 's-cheapest', 'chart.early', 'chart early']) {
      expect(isA2uiIdentifier(invalid)).toBe(false)
    }
    const input = renderInput({
      messages: [
        { version: '1.0', createSurface: { surfaceId: 'demo', catalogId: A2UI_CATALOG_ID } },
        {
          version: '1.0',
          updateComponents: {
            surfaceId: 'demo',
            components: [
              { id: 'root', component: 'Column', children: ['s-cheapest'] },
              { id: 's-cheapest', component: 'Text', text: 'Cheapest' }
            ]
          }
        }
      ]
    })
    const result = checkA2uiRenderBudget(input)
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error).toContain('s-cheapest')
      expect(result.error).toContain('UAX #31')
    }
    expect(parseA2uiRenderInput(input)).toBeNull()
  })

  it('requires every update to target a surface created in the same call', () => {
    const orphanUpdate = renderInput({
      messages: [
        {
          version: '1.0',
          updateComponents: {
            surfaceId: 'flightPricesJan27',
            components: [{ id: 'root', component: 'Text', text: 'Hi' }]
          }
        }
      ]
    })
    const orphanResult = checkA2uiRenderBudget(orphanUpdate)
    expect(orphanResult.ok).toBe(false)
    if (!orphanResult.ok) {
      expect(orphanResult.error).toContain('flightPricesJan27')
      expect(orphanResult.error).toContain('createSurface')
    }
    expect(parseA2uiRenderInput(orphanUpdate)).toBeNull()

    const wrongSurface = renderInput({
      messages: [
        { version: '1.0', createSurface: { surfaceId: 'a', catalogId: A2UI_CATALOG_ID } },
        {
          version: '1.0',
          updateComponents: {
            surfaceId: 'b',
            components: [{ id: 'root', component: 'Text', text: 'Hi' }]
          }
        }
      ]
    })
    const wrongResult = checkA2uiRenderBudget(wrongSurface)
    expect(wrongResult.ok).toBe(false)
    if (!wrongResult.ok) expect(wrongResult.error).toContain('"b"')

    const orphanData = renderInput({
      messages: [{ version: '1.0', updateDataModel: { surfaceId: 'ghost', path: '/x', value: 1 } }]
    })
    expect(checkA2uiRenderBudget(orphanData).ok).toBe(false)

    const wrongOrder = renderInput({
      messages: [
        {
          version: '1.0',
          updateComponents: {
            surfaceId: 'demo',
            components: [{ id: 'root', component: 'Text', text: 'Hi' }]
          }
        },
        { version: '1.0', createSurface: { surfaceId: 'demo', catalogId: A2UI_CATALOG_ID } }
      ]
    })
    expect(checkA2uiRenderBudget(wrongOrder).ok).toBe(false)
  })

  it('rejects a component outside the allowlist', () => {
    const input = renderInput({
      messages: [
        { version: '1.0', createSurface: { surfaceId: 'demo', catalogId: A2UI_CATALOG_ID } },
        {
          version: '1.0',
          updateComponents: {
            surfaceId: 'demo',
            components: [{ id: 'root', component: 'RawHtml' }]
          }
        }
      ]
    })
    const result = checkA2uiRenderBudget(input)
    expect(result.ok).toBe(false)
    expect(parseA2uiRenderInput(input)).toBeNull()
  })

  it('excludes map, video, audio and embed entries until a security review', () => {
    const names = new Set<string>(A2UI_COMPONENT_NAMES)
    for (const excluded of ['Map', 'Video', 'Audio', 'Embed', 'Iframe', 'RawHtml']) {
      expect(names.has(excluded)).toBe(false)
    }
    expect(names.has('DatePicker')).toBe(true)
    expect(names.has('Tabs')).toBe(true)
    expect(names.has('Dialog')).toBe(true)
    expect(names.has('AreaChart')).toBe(true)
    expect(names.has('PieChart')).toBe(true)
    expect(names.has('DonutChart')).toBe(true)
    expect(names.has('ScatterChart')).toBe(true)
  })

  it('caps surfaces and components', () => {
    const surfaces: unknown[] = []
    for (let index = 0; index <= A2UI_MAX_SURFACES; index += 1) {
      surfaces.push({
        version: '1.0',
        createSurface: { surfaceId: `s${index}`, catalogId: A2UI_CATALOG_ID }
      })
    }
    expect(
      checkA2uiRenderBudget(renderInput({ messages: surfaces as A2uiRenderInput['messages'] })).ok
    ).toBe(false)

    const components = Array.from({ length: A2UI_MAX_COMPONENTS + 1 }, (_, index) => ({
      id: `c${index}`,
      component: 'Text',
      text: 'x'
    }))
    const input = renderInput({
      messages: [
        { version: '1.0', createSurface: { surfaceId: 'demo', catalogId: A2UI_CATALOG_ID } },
        { version: '1.0', updateComponents: { surfaceId: 'demo', components } }
      ] as A2uiRenderInput['messages']
    })
    expect(checkA2uiRenderBudget(input).ok).toBe(false)
  })
})
