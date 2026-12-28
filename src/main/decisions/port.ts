import type { ModelOption, ModelRef } from '../../shared/types'
import type { DecisionAnswer, DecisionUsage } from './answers'
import type { DecisionInput, DecisionQuestions } from './types'

/** When to use: one provider call DecisionService makes for a specific model. */
export interface DecisionTransportCall {
  model: ModelRef
  input: DecisionInput[]
  questions: DecisionQuestions
  signal?: AbortSignal
}

/** When to use: the normalized answers and usage a provider transport returns. */
export interface DecisionTransportResult {
  answers: Record<string, DecisionAnswer>
  usage?: DecisionUsage
}

/**
 * When to use: the provider seam DecisionService depends on. OpenCode's local
 * service implements it; tests fake it without Electron or network access.
 */
export interface DecisionTransport {
  /** Decision-capable models the signed-in provider currently offers. */
  listModels(): Promise<ModelOption[]>
  /** One decision call; throws DecisionCallError with a typed code on failure. */
  ask(call: DecisionTransportCall): Promise<DecisionTransportResult>
}
