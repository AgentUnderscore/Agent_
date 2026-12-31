/** Optional usage fields shared by runtime usage events. */
export interface UsageFieldsInput {
  inputTokens?: number
  outputTokens?: number
  cachedTokens?: number
  cost?: number
}

/** Build a usage spread containing only the defined numeric fields. */
export function usageFields(input: UsageFieldsInput): UsageFieldsInput {
  const { inputTokens, outputTokens, cachedTokens, cost } = input
  return {
    ...(inputTokens !== undefined ? { inputTokens } : {}),
    ...(outputTokens !== undefined ? { outputTokens } : {}),
    ...(cachedTokens !== undefined ? { cachedTokens } : {}),
    ...(cost !== undefined ? { cost } : {})
  }
}
