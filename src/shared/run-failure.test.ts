import { describe, expect, it } from 'vitest'
import { isQuotaFailure } from './run-failure'

describe('isQuotaFailure', () => {
  it('treats rate-limit and payment statuses as quota failures', () => {
    expect(isQuotaFailure({ type: 'ProviderError', message: 'slow down', status: 429 })).toBe(true)
    expect(isQuotaFailure({ type: 'ProviderError', message: 'pay up', status: 402 })).toBe(true)
  })

  it('recognises quota wording even without a status', () => {
    expect(
      isQuotaFailure({ type: 'RateLimitError', message: 'Free tier limit reached' })
    ).toBe(true)
    expect(
      isQuotaFailure({ type: 'ProviderError', message: 'Insufficient credits on this account' })
    ).toBe(true)
    expect(
      isQuotaFailure({ type: 'ProviderError', message: 'Daily quota exceeded', status: 403 })
    ).toBe(true)
  })

  it('leaves auth, context and schema errors alone', () => {
    expect(
      isQuotaFailure({ type: 'ProviderAuthError', message: 'Invalid API key', status: 401 })
    ).toBe(false)
    expect(
      isQuotaFailure({ type: 'ProviderError', message: 'Input exceeds context limit', status: 400 })
    ).toBe(false)
    expect(isQuotaFailure({ type: 'ValidationError', message: 'Bad request' })).toBe(false)
  })
})
