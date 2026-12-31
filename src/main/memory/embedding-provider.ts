import { createHash } from 'node:crypto'

/** Vector-space identity for one endpoint/model/dimension triple. */
export interface EmbeddingIdentity {
  endpoint: string
  model: string
  dimensions: number
}

/** Minimal embedding provider port; tests inject deterministic fakes. */
export interface EmbeddingProvider {
  embed(texts: string[]): Promise<number[][]>
}

/** Configuration for the OpenAI-compatible HTTP embedding provider. */
export interface OpenAiEmbeddingOptions extends EmbeddingIdentity {
  apiKey: string
  batchSize: number
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

/**
 * When to use: deciding whether stored vectors are comparable with a new
 * provider configuration; API key rotation alone never changes this value.
 */
export function embeddingFingerprint(identity: EmbeddingIdentity): string {
  return createHash('sha256')
    .update(`${identity.endpoint}\n${identity.model}\n${identity.dimensions}`, 'utf8')
    .digest('hex')
}

function validateVector(vector: unknown, dimensions: number): number[] {
  if (!Array.isArray(vector) || vector.length !== dimensions) {
    const received = Array.isArray(vector) ? vector.length : 'non-array'
    throw new Error(
      `Embedding dimension mismatch: expected ${dimensions}, received ${received}; set the provider's native dimension in Settings`
    )
  }
  for (const value of vector) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new Error('Embedding provider returned a non-finite vector value')
    }
  }
  return vector
}

/**
 * When to use: the embedding worker or query recall needs vectors from any
 * OpenAI-compatible `/embeddings` endpoint; batches, validates dimensions and
 * never includes the API key in errors.
 */
export class OpenAiEmbeddingProvider implements EmbeddingProvider {
  private readonly fetchImpl: typeof fetch
  private readonly timeoutMs: number

  constructor(private readonly options: OpenAiEmbeddingOptions) {
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch
    this.timeoutMs = options.timeoutMs ?? 15_000
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return []
    const size = Math.max(1, this.options.batchSize)
    const dimensions = this.options.dimensions
    const vectors: number[][] = []
    for (let offset = 0; offset < texts.length; offset += size) {
      const input = texts.slice(offset, offset + size)
      const response = await this.fetchImpl(this.options.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.options.apiKey}`
        },
        body: JSON.stringify({ model: this.options.model, input, dimensions }),
        signal: AbortSignal.timeout(this.timeoutMs)
      })
      if (!response.ok) {
        throw new Error(`Embedding request failed with HTTP ${response.status}`)
      }
      let raw: unknown
      try {
        raw = await response.json()
      } catch {
        throw new Error('Embedding provider returned an invalid JSON response')
      }
      const payload =
        raw && typeof raw === 'object' ? (raw as { data?: Array<{ index?: number; embedding?: unknown }> }) : {}
      const rows = [...(payload.data ?? [])].sort(
        (left, right) => (left.index ?? 0) - (right.index ?? 0)
      )
      if (rows.length !== input.length) {
        throw new Error(
          `Embedding response returned ${rows.length} vectors for ${input.length} inputs`
        )
      }
      for (const row of rows) vectors.push(validateVector(row.embedding, dimensions))
    }
    return vectors
  }
}
