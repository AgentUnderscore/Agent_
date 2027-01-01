/**
 * When to use: every memory lexical backend splits a free-text recall query
 * into the same lowercased, de-duplicated search terms.
 */
export function memoryQueryTerms(query: string): string[] {
  const terms = query.match(/[\p{L}\p{N}_]+/gu) ?? []
  return [...new Set(terms.map((term) => term.toLowerCase()))]
}
