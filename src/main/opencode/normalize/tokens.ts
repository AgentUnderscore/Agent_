import type { TokenCounts } from '../../../shared/context-types'
import type { RawTokenUsage } from './types'

/** When to use: flatten OpenCode's nested token counts into the shared shape. */
export function toTokenCounts(tokens: unknown): TokenCounts | undefined {
  if (!tokens || typeof tokens !== 'object') return undefined
  const raw = tokens as Partial<RawTokenUsage>
  const cache = raw.cache && typeof raw.cache === 'object' ? raw.cache : undefined
  const count = (value: unknown): number =>
    typeof value === 'number' && Number.isFinite(value) ? value : 0
  return {
    input: count(raw.input),
    output: count(raw.output),
    reasoning: count(raw.reasoning),
    cacheRead: count(cache?.read),
    cacheWrite: count(cache?.write)
  }
}

/** When to use: the model reference an OpenCode payload carries, when complete. */
export function toModelRef(value: unknown): { providerID: string; id: string; variant?: string } | undefined {
  if (!value || typeof value !== 'object') return undefined
  const raw = value as { providerID?: unknown; id?: unknown; variant?: unknown }
  if (typeof raw.providerID !== 'string' || typeof raw.id !== 'string') return undefined
  return {
    providerID: raw.providerID,
    id: raw.id,
    ...(typeof raw.variant === 'string' ? { variant: raw.variant } : {})
  }
}
