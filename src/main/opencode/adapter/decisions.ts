import type { ExperimentalGenerateDecisionsInput } from '@opencode/client'
import type { ModelOption, ModelRef } from '../../../shared/types'
import { DecisionCallError } from '../../decisions/errors'
import type {
  DecisionTransport,
  DecisionTransportCall,
  DecisionTransportResult
} from '../../decisions/port'
import { normalizeDecisionAnswers, toWireQuestions } from '../../decisions/questions'
import { toModelOption } from '../normalize'
import type { Client, OpenCodeConnection } from './connection'

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function wireModel(model: ModelRef): ExperimentalGenerateDecisionsInput['model'] {
  return {
    providerID: model.providerID,
    id: model.id,
    ...(model.variant ? { variant: model.variant } : {})
  }
}

/**
 * When to use: the OpenCode-backed DecisionTransport. The local OpenCode
 * service carries the sign-in, so decision models need no separate API key.
 */
export class OpenCodeDecisionTransport implements DecisionTransport {
  constructor(private readonly connection: OpenCodeConnection) {}

  /** Decision-capable models the local service currently offers. */
  async listModels(): Promise<ModelOption[]> {
    const client = await this.connect()
    const result = await client.model.list({ types: ['decision'] })
    return result.data
      .filter((model) => model.type === 'decision' && model.enabled !== false)
      .map(toModelOption)
  }

  /** Forward one canonical decision call to OpenCode's decisions endpoint. */
  async ask(call: DecisionTransportCall): Promise<DecisionTransportResult> {
    const client = await this.connect()
    const input = call.input as ExperimentalGenerateDecisionsInput['input']
    const questions = toWireQuestions(call.questions) as ExperimentalGenerateDecisionsInput['questions']
    try {
      const raw = await client.experimental.generate.decisions(
        { model: wireModel(call.model), input, questions },
        { signal: call.signal }
      )
      return normalizeDecisionAnswers(raw)
    } catch (error) {
      if (error instanceof DecisionCallError) throw error
      if (call.signal?.aborted) {
        throw new DecisionCallError('TIMEOUT', 'Decision model call timed out.')
      }
      throw new DecisionCallError('UPSTREAM_ERROR', messageOf(error))
    }
  }

  private async connect(): Promise<Client> {
    try {
      return await this.connection.connect()
    } catch (error) {
      throw new DecisionCallError(
        'NOT_CONFIGURED',
        'Could not connect to the OpenCode service.',
        messageOf(error)
      )
    }
  }
}
