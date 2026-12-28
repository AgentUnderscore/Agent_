import type { DecisionFailureCode } from './types'

/**
 * When to use: a request or transport failure that carries a typed decision
 * failure code from the provider adapter up to DecisionService.
 */
export class DecisionCallError extends Error {
  constructor(
    /** The typed failure code the caller receives. */
    public readonly code: DecisionFailureCode,
    message: string,
    /** Optional actionable hint shown next to the message. */
    public readonly hint?: string
  ) {
    super(message)
    this.name = 'DecisionCallError'
  }
}
