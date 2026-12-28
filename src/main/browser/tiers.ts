/** When to use: the description prefix for each Hypagon browser tool tier. */
export const TIER_PREFIX = {
  1: '[TIER 1 · prefer] ',
  2: '[TIER 2 · fallback] ',
  3: '[TIER 3 · use deliberately] '
} as const

/** When to use: attach a browser tool's tier so tools/list carries the preference order. */
export function tiered(tier: 1 | 2 | 3, description: string): string {
  return `${TIER_PREFIX[tier]}${description}`
}
