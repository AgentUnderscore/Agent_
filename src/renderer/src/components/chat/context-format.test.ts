import { describe, expect, it } from 'vitest'
import type { ContextUsage, LiveCompaction } from '../../../../shared/context-types'
import { label } from '../../../../shared/labels'
import {
  compactionBudget,
  contextBudgetUsageText,
  contextLeftDetail,
  contextLeftPercent,
  contextLeftTokens,
  contextModel,
  contextPercent,
  contextThreshold,
  contextUsageText,
  exactCount,
  formatCost,
  leftPercentText,
  outstandingAdmission,
  percentText,
  validCount
} from './context-format'

function usage(
  estimatedTotal: number,
  limit: number,
  compactionTrigger?: number,
  reserve?: number
): ContextUsage {
  return { estimatedTotal, window: { limit, compactionTrigger, reserve } } as ContextUsage
}

describe('context diagnostics formatting', () => {
  it('keeps valid zeroes and rejects invalid measurements', () => {
    expect(exactCount(0)).toBe('0')
    for (const value of [-1, NaN, Infinity, undefined]) {
      expect(validCount(value)).toBe(false)
      expect(exactCount(value)).toBe(label('chat.context.unknown'))
    }
    expect(exactCount(12345)).toBe(new Intl.NumberFormat().format(12345))
    expect(formatCost(0)).toBe('$0.00')
  })

  it('reports small and over-limit percentages without clamping the text', () => {
    expect(percentText(contextPercent(1, 1000))).toBe(label('chat.context.percentSmall'))
    expect(percentText(contextPercent(120, 100))).toBe('120%')
    expect(percentText(contextPercent(0, 100))).toBe('0%')
    expect(contextPercent(10, 0)).toBeUndefined()
    expect(contextPercent(-1, 100)).toBeUndefined()
    expect(contextPercent(10, Infinity)).toBeUndefined()
    expect(contextPercent(10, undefined)).toBeUndefined()
  })

  it('prefers an explicit trigger, then derives limit minus reserve, then falls back to the window', () => {
    expect(compactionBudget(usage(10, 200, 100, 50))).toEqual({
      tokens: 100,
      source: 'trigger',
      compaction: true
    })
    expect(compactionBudget(usage(10, 200, undefined, 30))).toEqual({
      tokens: 170,
      source: 'derived',
      compaction: true
    })
    expect(compactionBudget(usage(10, 200, undefined, 0))).toEqual({
      tokens: 200,
      source: 'derived',
      compaction: true
    })
    for (const trigger of [undefined, 0, -10, NaN, Infinity]) {
      for (const reserve of [undefined, -1, NaN, Infinity, 200, 250]) {
        expect(compactionBudget(usage(10, 200, trigger, reserve))).toEqual({
          tokens: 200,
          source: 'window',
          compaction: false
        })
      }
    }
    for (const limit of [undefined, 0, -1, NaN, Infinity]) {
      expect(compactionBudget(usage(10, limit as number, undefined, 30))).toBeUndefined()
    }
    expect(compactionBudget(undefined)).toBeUndefined()
  })

  it('shows percentage and tokens left against the configured trigger', () => {
    const live = usage(67_865, 1_000_000, 449_000, 551_000)
    expect(contextLeftPercent(live)).toBeCloseTo(84.885, 2)
    expect(leftPercentText(contextLeftPercent(live))).toBe('85% left')
    expect(contextLeftTokens(live)).toBe(381_135)
    expect(contextLeftDetail(live)).toBe('85% left · 381,135 tokens')
    expect(contextBudgetUsageText(live)).toBe(
      '85% left before compaction; 67,865 used, 381,135 left of 449,000 tokens'
    )
    const fresh = usage(30_000, 200_000, undefined, 30_000)
    expect(leftPercentText(contextLeftPercent(fresh))).toBe('82% left')
    expect(contextLeftTokens(fresh)).toBe(140_000)
  })

  it('keeps zero and over-budget usage finite, visible and clamped where needed', () => {
    const empty = usage(0, 100, 200)
    expect(leftPercentText(contextLeftPercent(empty))).toBe('100% left')
    expect(contextLeftTokens(empty)).toBe(200)
    expect(contextThreshold(empty)).toBe('normal')

    const tiny = usage(996, 100, 1000)
    expect(leftPercentText(contextLeftPercent(tiny))).toBe('<1% left')
    expect(contextLeftTokens(tiny)).toBe(4)

    const exact = usage(1000, 100, 1000)
    expect(contextLeftPercent(exact)).toBe(0)
    expect(leftPercentText(contextLeftPercent(exact))).toBe('0% left')
    expect(contextLeftTokens(exact)).toBe(0)
    expect(contextThreshold(exact)).toBe('atTrigger')

    const over = usage(1200, 100, 1000)
    expect(contextLeftPercent(over)).toBeCloseTo(-20)
    expect(leftPercentText(contextLeftPercent(over))).toBe('0% left')
    expect(contextLeftTokens(over)).toBe(0)
    expect(contextThreshold(over)).toBe('atTrigger')
    expect(leftPercentText(undefined)).toBe(label('chat.context.unknown'))
  })

  it('leaves missing or invalid measurements unavailable', () => {
    for (const estimated of [undefined, -1, NaN, Infinity]) {
      const bad = usage(estimated as number, 100, 100)
      expect(contextLeftPercent(bad)).toBeUndefined()
      expect(contextLeftTokens(bad)).toBeUndefined()
      expect(contextLeftDetail(bad)).toBe(label('chat.context.unknown'))
      expect(contextThreshold(bad)).toBe('normal')
    }
    const noBudget = usage(10, 0, 0)
    expect(contextLeftPercent(noBudget)).toBeUndefined()
    expect(contextLeftTokens(noBudget)).toBeUndefined()
    expect(contextThreshold(noBudget)).toBe('normal')
    expect(contextBudgetUsageText(noBudget)).toBe(
      label('chat.context.usageUnknownLimit', { used: '10' })
    )
  })

  it('uses threshold wording that matches the budget mode', () => {
    for (const trigger of [undefined, 0, -10, NaN]) {
      expect(contextThreshold(usage(89, 100, trigger))).toBe('normal')
      expect(contextThreshold(usage(90, 100, trigger))).toBe('nearWindow')
      expect(contextThreshold(usage(100, 100, trigger))).toBe('atWindow')
    }
    expect(contextThreshold(usage(89, 200, 100))).toBe('normal')
    expect(contextThreshold(usage(90, 200, 100))).toBe('nearTrigger')
    expect(contextThreshold(usage(99.9, 200, 100))).toBe('nearTrigger')
    expect(contextThreshold(usage(100, 200, 100))).toBe('atTrigger')
    expect(contextThreshold(usage(170, 200, undefined, 30))).toBe('atTrigger')
    expect(contextThreshold(usage(153, 200, undefined, 30))).toBe('nearTrigger')
    expect(contextThreshold(usage(160, 200, undefined, 30))).toBe('nearTrigger')
    expect(contextThreshold(usage(90, 0))).toBe('normal')
    expect(contextThreshold(undefined)).toBe('normal')
  })

  it('describes budget occupancy for trigger and window fallbacks', () => {
    expect(contextBudgetUsageText(usage(8, 100, undefined, 20))).toBe(
      '90% left before compaction; 8 used, 72 left of 80 tokens'
    )
    expect(contextBudgetUsageText(usage(10, 100))).toBe(
      '90% left in window; 10 used, 90 left of 100 tokens'
    )
    expect(contextBudgetUsageText(undefined)).toBe(label('chat.context.usageUnknown'))
  })

  it('describes missing limits and model variants without fabricating counts', () => {
    expect(contextUsageText(usage(0, 0))).toBe(
      label('chat.context.usageUnknownLimit', { used: '0' })
    )
    expect(contextUsageText(undefined)).toBe(label('chat.context.usageUnknown'))
    expect(contextModel({ providerID: 'provider', id: 'model', variant: 'high' })).toBe(
      'provider / model · high'
    )
    expect(contextModel(undefined)).toBe(label('chat.context.unknown'))
  })
})

describe('admission correlation', () => {
  const baseline: LiveCompaction = { status: 'completed', reason: 'auto', text: '', startedAt: 1 }
  const queued = { status: 'queued' as const, id: 'accepted', baseline }

  it('waits for a new lifecycle rather than treating the old terminal state as admission', () => {
    expect(outstandingAdmission(queued, baseline, [])).toBe(queued)
    expect(
      outstandingAdmission(queued, { ...baseline, startedAt: 2, status: 'running' }, [])
    ).toBeUndefined()
    expect(outstandingAdmission(queued, undefined, ['accepted'])).toBeUndefined()
    expect(outstandingAdmission(queued, { ...baseline, id: 'accepted' }, [])).toBeUndefined()
  })

  it('keeps dismissal blocked until the admission promise settles', () => {
    const pending = { status: 'requesting' as const }
    expect(outstandingAdmission(pending, baseline, [])).toBe(pending)
  })
})
