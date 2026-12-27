/** The structured failure OpenCode reports when a session execution fails. */
export interface RunFailure {
  type: string
  message: string
  status?: number
  retryAfterMs?: number
}

const QUOTA_PATTERN =
  /(rate[\s_-]*limit|too many requests|quota|usage limit|limit (?:reached|exceeded)|exceeded .{0,24}(?:limit|quota)|insufficient (?:credits?|funds?|balance|quota)|out of credits?|credit balance|billing|free tier|budget.{0,24}(?:reached|exceeded))/i

/**
 * Whether a failure means a model's allowance ran out rather than the request
 * being malformed. HTTP rate-limit and payment statuses count on their own;
 * other statuses need quota wording so auth and validation errors stay out.
 */
export function isQuotaFailure(failure: RunFailure): boolean {
  if (failure.status === 429 || failure.status === 402) return true
  const text = `${failure.type} ${failure.message}`
  if (QUOTA_PATTERN.test(text)) return true
  return failure.status === 403 && /limit|quota|credit|billing/i.test(text)
}
