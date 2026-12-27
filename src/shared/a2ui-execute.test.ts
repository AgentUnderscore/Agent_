import { describe, expect, it } from 'vitest'
import { A2UI_CATALOG_ID } from './a2ui'
import { a2uiRenderCalls, extractExecuteA2uiCalls } from './a2ui-execute'

const payload = {
  title: 'Live check',
  messages: [
    { version: '1.0', createSurface: { surfaceId: 'live', catalogId: A2UI_CATALOG_ID } },
    {
      version: '1.0',
      updateComponents: {
        surfaceId: 'live',
        components: [{ id: 'root', component: 'Text', text: 'Hello' }]
      }
    }
  ]
}

describe('extractExecuteA2uiCalls', () => {
  it('recovers an inline object literal from a code-mode execute call', () => {
    const code = `const res = await tools.a2ui.render(${JSON.stringify(payload)});\nreturn res;`
    expect(extractExecuteA2uiCalls(code)).toEqual([payload])
  })

  it('recovers a literal passed through a const variable and bracket notation', () => {
    const code = [
      `const input = ${JSON.stringify(payload)}`,
      `const res = await tools["a2ui"]["render"](input)`,
      'return res'
    ].join('\n')
    expect(extractExecuteA2uiCalls(code)).toEqual([payload])
  })

  it('recovers several calls in one execute body', () => {
    const second = { ...payload, title: 'Second' }
    const code =
      `await tools.a2ui.render(${JSON.stringify(payload)});\n` +
      `return await tools.a2ui["render"](${JSON.stringify(second)});`
    expect(extractExecuteA2uiCalls(code).map((call) => call.title)).toEqual([
      'Live check',
      'Second'
    ])
  })

  it('ignores code that does not carry a valid render payload', () => {
    expect(extractExecuteA2uiCalls('console.log("tools.a2ui.render(not json)")')).toEqual([])
    expect(extractExecuteA2uiCalls('const x = {}; await tools.a2ui.render(x)')).toEqual([])
    expect(extractExecuteA2uiCalls('await tools.a2ui.render({ messages: [] })')).toEqual([])
  })
})

describe('a2uiRenderCalls', () => {
  it('reads a direct render tool part and an execute part alike', () => {
    expect(a2uiRenderCalls({ name: 'a2ui_render', input: payload })).toEqual([payload])
    expect(
      a2uiRenderCalls({
        name: 'execute',
        input: { code: `return tools.a2ui.render(${JSON.stringify(payload)})` }
      })
    ).toEqual([payload])
  })

  it('returns nothing for another tool or a malformed execute input', () => {
    expect(a2uiRenderCalls({ name: 'shell', input: { command: 'echo hi' } })).toEqual([])
    expect(a2uiRenderCalls({ name: 'execute', input: { code: 42 } })).toEqual([])
    expect(a2uiRenderCalls({ name: 'execute', input: {} })).toEqual([])
    expect(a2uiRenderCalls({ name: 'a2ui_render', input: {} })).toEqual([])
  })
})
