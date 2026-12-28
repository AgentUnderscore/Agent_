import {
  ComponentContext,
  GenericBinder,
  MessageProcessor,
  STRICT_VALIDATION,
  type ActionPayload
} from '@a2ui/web_core'
import { describe, expect, it } from 'vitest'
import { A2UI_CATALOG_ID, A2UI_COMPONENT_NAMES } from '../../../../../shared/a2ui'
import { appCatalog } from './catalog'
import demo from './demo.json'

const demoMessages = demo.messages as Array<Record<string, unknown>>

function surfaceFrom(
  messages: Array<Record<string, unknown>>,
  actions: ActionPayload[] = []
): {
  processor: MessageProcessor
  feedback: ReturnType<MessageProcessor['processMessagesWithErrors']>
  actions: ActionPayload[]
} {
  const processor = new MessageProcessor(
    [appCatalog],
    (action) => {
      actions.push(action)
    },
    { version: '1.0', validationConfig: STRICT_VALIDATION }
  )
  const feedback = processor.processMessagesWithErrors(messages)
  return { processor, feedback, actions }
}

describe('appCatalog', () => {
  it('registers exactly the allowlisted component names', () => {
    expect([...appCatalog.components.keys()].sort()).toEqual([...A2UI_COMPONENT_NAMES].sort())
  })

  it('accepts and reduces the full demo surface without validation errors', () => {
    const { processor, feedback } = surfaceFrom(demoMessages)

    expect(feedback).toEqual([])
    const surface = processor.getSurface('demo')
    expect(surface).toBeDefined()
    expect(surface?.componentsModel.get('root')?.type).toBe('Column')
    expect(surface?.componentsModel.size).toBe(58)
  })

  it('accepts temporal inputs, containers, richer charts and table transforms', () => {
    const { feedback } = surfaceFrom([
      { version: '1.0', createSurface: { surfaceId: 'extra', catalogId: A2UI_CATALOG_ID } },
      {
        version: '1.0',
        updateComponents: {
          surfaceId: 'extra',
          components: [
            {
              id: 'root',
              component: 'Column',
              children: [
                'date',
                'time',
                'tabs',
                'dialog',
                'area',
                'pie',
                'donut',
                'scatter',
                'table'
              ]
            },
            {
              id: 'date',
              component: 'DatePicker',
              label: 'Day',
              value: '2026-12-27',
              min: '2026-01-01'
            },
            { id: 'time', component: 'TimeField', label: 'Time', value: '09:30' },
            {
              id: 'tabs',
              component: 'Tabs',
              tabs: [
                { value: 'a', label: 'A' },
                { value: 'b', label: 'B' }
              ],
              panels: ['panelA', 'panelB']
            },
            { id: 'panelA', component: 'Text', text: 'A' },
            { id: 'panelB', component: 'Text', text: 'B' },
            {
              id: 'dialog',
              component: 'Dialog',
              triggerLabel: 'Open',
              title: 'Details',
              children: ['dialogText']
            },
            { id: 'dialogText', component: 'Text', text: 'Inside' },
            { id: 'area', component: 'AreaChart', data: [{ label: 'Jan', value: 1 }] },
            { id: 'pie', component: 'PieChart', data: [{ label: 'A', value: 2 }] },
            { id: 'donut', component: 'DonutChart', data: [{ label: 'A', value: 2 }] },
            { id: 'scatter', component: 'ScatterChart', data: [{ x: 1, y: 2 }] },
            {
              id: 'table',
              component: 'DataTable',
              columns: [
                { key: 'name', label: 'Name' },
                { key: 'score', label: 'Score' }
              ],
              rows: [{ name: 'a', score: 1 }],
              sort: { column: 'score', direction: 'desc' },
              filters: [{ column: 'score', op: 'greaterOrEqual', value: 0 }],
              aggregates: [{ column: 'score', op: 'sum', label: 'Total' }]
            }
          ]
        }
      }
    ])

    expect(feedback).toEqual([])
  })

  it.each(['10', '11'])('validates chart color %s against the ten-color palette', (color) => {
    const { processor, feedback } = surfaceFrom([
      { version: '1.0', createSurface: { surfaceId: 'colors', catalogId: A2UI_CATALOG_ID } },
      {
        version: '1.0',
        updateComponents: {
          surfaceId: 'colors',
          components: [
            { id: 'root', component: 'LineChart', color, data: [{ label: 'Jan', value: 1 }] }
          ]
        }
      }
    ])

    if (color === '10') {
      expect(feedback).toEqual([])
      expect(processor.getSurface('colors')?.componentsModel.get('root')?.type).toBe('LineChart')
    } else {
      expect(feedback.length).toBeGreaterThan(0)
      expect(processor.getSurface('colors')?.componentsModel.get('root')).toBeUndefined()
    }
  })

  it('rejects unknown props and unsafe transform shapes on the new entries', () => {
    const bad = surfaceFrom([
      { version: '1.0', createSurface: { surfaceId: 'bad', catalogId: A2UI_CATALOG_ID } },
      {
        version: '1.0',
        updateComponents: {
          surfaceId: 'bad',
          components: [
            { id: 'root', component: 'Column', children: ['date', 'table'] },
            { id: 'date', component: 'DatePicker', value: '2026-12-27', format: 'raw' },
            {
              id: 'table',
              component: 'DataTable',
              columns: [{ key: 'a', label: 'A' }],
              rows: [{ a: 1 }],
              filters: [{ column: 'a', op: 'eval', value: 'process.exit()' }]
            }
          ]
        }
      }
    ])
    expect(bad.feedback.length).toBeGreaterThan(0)
  })

  it('binds text inputs, pickers and chips to the surface data model', () => {
    const processor = new MessageProcessor([appCatalog], undefined, {
      version: '1.0',
      validationConfig: STRICT_VALIDATION
    })
    expect(processor.processMessagesWithErrors(demoMessages)).toEqual([])
    const surface = processor.getSurface('demo')
    expect(surface).toBeDefined()
    if (!surface) return

    const textModel = surface.componentsModel.get('questionNote')
    const textBinder = new GenericBinder(
      new ComponentContext(surface as never, 'questionNote'),
      textModel?.type
        ? (appCatalog.components.get(textModel.type)?.schema as never)
        : (undefined as never)
    )
    const textProps = textBinder.snapshot as { value?: string; setValue?: (value: string) => void }
    expect(textProps.value).toBe('')
    textProps.setValue?.('Ship it')
    expect(surface.dataModel.get('/question/note')).toBe('Ship it')

    const chipModel = surface.componentsModel.get('filterChannels')
    const chipBinder = new GenericBinder(
      new ComponentContext(surface as never, 'filterChannels'),
      appCatalog.components.get(chipModel?.type ?? '')?.schema as never
    )
    const chipProps = chipBinder.snapshot as {
      value?: string[]
      setValue?: (value: string[]) => void
    }
    expect(chipProps.value).toEqual(['email', 'in-app'])
    chipProps.setValue?.(['email', 'push', 'sms'])
    expect(surface.dataModel.get('/filters/channels')).toEqual(['email', 'push', 'sms'])
  })

  it('resolves a button action context from the live data model', async () => {
    const actions: ActionPayload[] = []
    const { processor, actions: recorded } = surfaceFrom(demoMessages, actions)
    const surface = processor.getSurface('demo')
    expect(surface).toBeDefined()
    if (!surface) return

    surface.dataModel.set('/question/choice', 'dense')
    surface.dataModel.set('/question/note', 'More charts please')
    const button = new GenericBinder(
      new ComponentContext(surface as never, 'questionSend'),
      appCatalog.components.get('Button')?.schema as never
    )
    const props = button.snapshot as { onClick?: () => Promise<void> }
    expect(typeof props.onClick).toBe('function')
    await props.onClick?.()

    expect(recorded).toHaveLength(1)
    expect(recorded[0]).toMatchObject({
      name: 'answer',
      surfaceId: 'demo',
      sourceComponentId: 'questionSend',
      context: { choice: 'dense', note: 'More charts please' }
    })
  })

  it('updates a variant selection and reports the chosen direction', async () => {
    const actions: ActionPayload[] = []
    const { processor, actions: recorded } = surfaceFrom(demoMessages, actions)
    const surface = processor.getSurface('demo')
    expect(surface).toBeDefined()
    if (!surface) return

    const choice = new GenericBinder(
      new ComponentContext(surface as never, 'choiceB'),
      appCatalog.components.get('VariantChoice')?.schema as never
    )
    const props = choice.snapshot as {
      selected?: string
      setSelected?: (value: string) => void
      onChoose?: () => Promise<void>
    }
    expect(props.selected).toBe('')
    props.setSelected?.('B')
    await props.onChoose?.()

    expect(surface.dataModel.get('/variant/selected')).toBe('B')
    expect(recorded.at(-1)).toMatchObject({
      name: 'choose_variant',
      context: { choice: 'B', label: 'Table first' }
    })
  })

  it('reports the newly selected image after the grid writes its binding', async () => {
    const actions: ActionPayload[] = []
    const { processor, actions: recorded } = surfaceFrom(demoMessages, actions)
    const surface = processor.getSurface('demo')
    expect(surface).toBeDefined()
    if (!surface) return

    const grid = new GenericBinder(
      new ComponentContext(surface as never, 'imageGrid'),
      appCatalog.components.get('ImageGrid')?.schema as never
    )
    const props = grid.snapshot as {
      selected?: string
      setSelected?: (value: string) => void
      onSelect?: () => Promise<void>
    }
    expect(props.selected).toBe('')
    props.setSelected?.('bold')
    await props.onSelect?.()

    expect(surface.dataModel.get('/image/selected')).toBe('bold')
    expect(recorded.at(-1)).toMatchObject({
      name: 'choose_image',
      context: { imageId: 'bold' }
    })
  })

  it('rejects a component outside the allowlist', () => {
    const { processor, feedback } = surfaceFrom([
      { version: '1.0', createSurface: { surfaceId: 'bad', catalogId: A2UI_CATALOG_ID } },
      {
        version: '1.0',
        updateComponents: {
          surfaceId: 'bad',
          components: [{ id: 'root', component: 'RawHtml', html: '<script>alert(1)</script>' }]
        }
      }
    ])

    expect(feedback.length).toBeGreaterThan(0)
    expect(processor.getSurface('bad')?.componentsModel.get('root')).toBeUndefined()
  })

  it('rejects unknown props on a known component', () => {
    const { feedback } = surfaceFrom([
      { version: '1.0', createSurface: { surfaceId: 'bad', catalogId: A2UI_CATALOG_ID } },
      {
        version: '1.0',
        updateComponents: {
          surfaceId: 'bad',
          components: [{ id: 'root', component: 'Text', text: 'Hello', html: '<b>raw</b>' }]
        }
      }
    ])

    expect(feedback.length).toBeGreaterThan(0)
  })

  it('rejects a surface that asks for an unknown catalog', () => {
    const { feedback } = surfaceFrom([
      {
        version: '1.0',
        createSurface: { surfaceId: 'bad', catalogId: 'https://example.com/other.json' }
      }
    ])

    expect(feedback.length).toBeGreaterThan(0)
  })

  it('rejects a non-1.0 protocol version', () => {
    const { feedback } = surfaceFrom([
      { version: '0.9', createSurface: { surfaceId: 'bad', catalogId: A2UI_CATALOG_ID } }
    ])

    expect(feedback.length).toBeGreaterThan(0)
  })
})
