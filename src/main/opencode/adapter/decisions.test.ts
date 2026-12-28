import { describe, expect, it, vi } from 'vitest'
import type { DecisionTransportCall } from '../../decisions/port'
import type { OpenCodeConnection } from './connection'
import { OpenCodeDecisionTransport } from './decisions'

function connectionFor(client: unknown): OpenCodeConnection {
  return { connect: async () => client } as unknown as OpenCodeConnection
}

function clientWith(overrides: { list?: unknown; decisions?: unknown } = {}): unknown {
  return {
    model: {
      list: overrides.list ?? vi.fn(async () => ({ data: [] }))
    },
    experimental: {
      generate: {
        decisions: overrides.decisions ?? vi.fn(async () => ({ answers: [] }))
      }
    }
  }
}

const CALL: DecisionTransportCall = {
  model: { providerID: 'opencode', id: 'jev-free', variant: 'fast' },
  input: [{ type: 'text', text: 'page' }],
  questions: {
    pick: { type: 'choice', instructions: 'Pick one', criteria: { a: 'A', b: 'B' } }
  }
}

describe('OpenCodeDecisionTransport', () => {
  it('lists enabled decision models only', async () => {
    const list = vi.fn(async () => ({
      data: [
        { id: 'jev-free', providerID: 'opencode', name: 'Jev Free', type: 'decision', enabled: true },
        { id: 'chat', providerID: 'opencode', name: 'Chat', type: 'chat', enabled: true },
        { id: 'off', providerID: 'opencode', name: 'Off', type: 'decision', enabled: false }
      ]
    }))
    const transport = new OpenCodeDecisionTransport(connectionFor(clientWith({ list })))
    const models = await transport.listModels()
    expect(list).toHaveBeenCalledWith({ types: ['decision'] })
    expect(models).toMatchObject([
      { providerID: 'opencode', id: 'jev-free', name: 'Jev Free', type: 'decision' }
    ])
  })

  it('forwards the model, input and wire questions and normalizes the answers', async () => {
    const decide = vi.fn(async () => ({
      answers: [
        {
          type: 'choice',
          name: 'pick',
          choice: 'b',
          probabilities: [
            { value: 'a', probability: 0.2 },
            { value: 'b', probability: 0.8 }
          ],
          confidence: 0.7
        }
      ],
      tokens: { input: 10, output: 2 }
    }))
    const transport = new OpenCodeDecisionTransport(connectionFor(clientWith({ decisions: decide })))
    const controller = new AbortController()
    const result = await transport.ask({ ...CALL, signal: controller.signal })
    expect(decide).toHaveBeenCalledWith(
      {
        model: { providerID: 'opencode', id: 'jev-free', variant: 'fast' },
        input: [{ type: 'text', text: 'page' }],
        questions: [
          {
            type: 'choice',
            name: 'pick',
            instructions: 'Pick one',
            choices: [
              { value: 'a', description: 'A' },
              { value: 'b', description: 'B' }
            ]
          }
        ]
      },
      { signal: controller.signal }
    )
    expect(result).toMatchObject({
      answers: { pick: { type: 'choice', name: 'pick', choice: 'b', confidence: 0.7 } },
      usage: { input: 10, output: 2 }
    })
  })

  it('maps connection, upstream and abort failures to typed decision errors', async () => {
    const unavailable = new OpenCodeDecisionTransport({
      connect: async () => {
        throw new Error('service down')
      }
    } as unknown as OpenCodeConnection)
    await expect(unavailable.ask(CALL)).rejects.toMatchObject({
      code: 'NOT_CONFIGURED',
      hint: 'service down'
    })

    const upstream = new OpenCodeDecisionTransport(
      connectionFor(
        clientWith({
          decisions: vi.fn(async () => {
            throw new Error('HTTP 500')
          })
        })
      )
    )
    await expect(upstream.ask(CALL)).rejects.toMatchObject({
      code: 'UPSTREAM_ERROR',
      message: 'HTTP 500'
    })

    const controller = new AbortController()
    controller.abort()
    const aborted = new OpenCodeDecisionTransport(
      connectionFor(
        clientWith({
          decisions: vi.fn(async () => {
            throw new Error('aborted')
          })
        })
      )
    )
    await expect(aborted.ask({ ...CALL, signal: controller.signal })).rejects.toMatchObject({
      code: 'TIMEOUT'
    })
  })
})
