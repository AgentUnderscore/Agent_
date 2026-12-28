import { describe, expect, it, vi } from 'vitest'
import type { Settings } from '../../shared/settings'
import type { DecisionRequest, DecisionResult } from '../decisions/types'
import { createA2uiChooser } from './choose'

type SettingsPatch = { a2uiChooser?: boolean; a2uiChooserThreshold?: 0.4 | 0.55 | 0.7 | 0.85 }

function settings(patch: SettingsPatch = {}): { read: () => Promise<Settings> } {
  return {
    read: async () =>
      ({ a2uiChooser: true, a2uiChooserThreshold: 0.55, ...patch }) as unknown as Settings
  }
}

function decision(overrides: Partial<DecisionResult> = {}): DecisionResult {
  return {
    ok: true,
    protocol: 'opencode',
    model: { providerID: 'opencode', id: 'jev-1.16' },
    latencyMs: 12,
    answers: {
      visual: { type: 'predicate', name: 'visual', probability: 0.91, answer: true },
      widget: {
        type: 'choice',
        name: 'widget',
        choice: 'BarChart',
        probabilities: [{ value: 'BarChart', probability: 0.88 }],
        confidence: 0.88
      }
    },
    ...overrides
  }
}

describe('A2UI widget chooser', () => {
  it('accepts a confident visual component and returns its group', async () => {
    const decide = vi.fn<(request: DecisionRequest) => Promise<DecisionResult>>(async () =>
      decision()
    )
    const chooser = createA2uiChooser({ decide }, settings())
    const result = await chooser.choose({ content: 'Monthly revenue by region', title: 'Revenue' })

    expect(result).toMatchObject({
      ok: true,
      useA2ui: true,
      component: 'BarChart',
      group: 'charts',
      confidence: 0.88,
      threshold: 0.55,
      reason: 'visual'
    })
    expect(result.model).toEqual({ providerID: 'opencode', id: 'jev-1.16' })
    const request = decide.mock.calls[0]?.[0]
    expect(request?.purpose).toBe('a2ui.choose')
    expect(request?.state).toEqual({ content: 'Monthly revenue by region', title: 'Revenue' })
    const widget = request?.questions.widget
    expect(widget?.type).toBe('choice')
    if (widget?.type === 'choice') {
      expect(Object.keys(widget.criteria ?? {})).toHaveLength(38)
    }
    expect(request?.instructions).toContain('Prefer A2UI')
  })

  it('declines prose-only replies and keeps any widget suggestion visible', async () => {
    const chooser = createA2uiChooser(
      {
        decide: async () =>
          decision({
            answers: {
              visual: { type: 'predicate', name: 'visual', probability: 0.18, answer: false },
              widget: {
                type: 'choice',
                name: 'widget',
                choice: 'Card',
                probabilities: [],
                confidence: 0.7
              }
            }
          })
      },
      settings()
    )
    const result = await chooser.choose({ content: 'Explain a closure in two sentences' })
    expect(result).toMatchObject({
      ok: true,
      useA2ui: false,
      component: 'Card',
      reason: 'not_visual'
    })
  })

  it('rejects low-confidence suggestions using the configured threshold', async () => {
    const moderate = decision({
      answers: {
        visual: { type: 'predicate', name: 'visual', probability: 0.9, answer: true },
        widget: {
          type: 'choice',
          name: 'widget',
          choice: 'LineChart',
          probabilities: [],
          confidence: 0.7
        }
      }
    })
    const balanced = createA2uiChooser({ decide: async () => moderate }, settings())
    expect(await balanced.choose({ content: 'Maybe a chart' })).toMatchObject({
      ok: true,
      useA2ui: true,
      component: 'LineChart',
      confidence: 0.7,
      threshold: 0.55
    })
    const strict = createA2uiChooser(
      { decide: async () => moderate },
      settings({ a2uiChooserThreshold: 0.85 })
    )
    expect(await strict.choose({ content: 'Maybe a chart' })).toMatchObject({
      ok: true,
      useA2ui: false,
      component: 'LineChart',
      confidence: 0.7,
      threshold: 0.85,
      reason: 'below_threshold'
    })
  })

  it('handles an unknown widget choice without accepting it', async () => {
    const chooser = createA2uiChooser(
      {
        decide: async () =>
          decision({
            answers: {
              visual: { type: 'predicate', name: 'visual', probability: 0.9, answer: true },
              widget: {
                type: 'choice',
                name: 'widget',
                choice: 'RawHtml',
                probabilities: [],
                confidence: 0.99
              }
            }
          })
      },
      settings()
    )
    const result = await chooser.choose({ content: 'Show something' })
    expect(result).toMatchObject({ ok: true, useA2ui: false, reason: 'invalid_component' })
    expect(result.component).toBeUndefined()
  })

  it('returns a disabled result without calling the decision model', async () => {
    const decide = vi.fn(async () => decision())
    const chooser = createA2uiChooser({ decide }, settings({ a2uiChooser: false }))
    const result = await chooser.choose({ content: 'A chart' })
    expect(result).toMatchObject({
      ok: false,
      useA2ui: false,
      reason: 'disabled',
      error: { code: 'DISABLED' }
    })
    expect(decide).not.toHaveBeenCalled()
  })

  it('falls back to the agent when the decision service fails or settings fail to read', async () => {
    const failure: DecisionResult = {
      ok: false,
      protocol: 'opencode',
      latencyMs: 3,
      error: { code: 'NOT_CONFIGURED', message: 'No decision model is configured.' }
    }
    const chooser = createA2uiChooser({ decide: async () => failure }, settings())
    expect(await chooser.choose({ content: 'A chart' })).toMatchObject({
      ok: false,
      useA2ui: false,
      reason: 'unavailable',
      error: { code: 'NOT_CONFIGURED', message: 'No decision model is configured.' }
    })

    const decide = vi.fn(async () => decision())
    const brokenSettings = createA2uiChooser(
      { decide },
      {
        read: async () => {
          throw new Error('disk full')
        }
      }
    )
    expect(await brokenSettings.choose({ content: 'A chart' })).toMatchObject({
      ok: true,
      useA2ui: true,
      threshold: 0.55
    })
    expect(decide).toHaveBeenCalled()
  })
})
