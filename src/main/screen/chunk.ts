/**
 * Overlapping text chunking for the Jev screen window.
 *
 * Jev's practical input budget is below its 64k limit and long text dilutes a
 * small payload, so long content is split into overlapping chunks and every
 * chunk is screened. The overlap keeps an instruction split across a boundary
 * detectable in at least one chunk.
 */

/** When to use: sizing one chunk window for a detector that accepts bounded text. */
export interface ChunkOptions {
  maxChars: number
  overlapChars: number
}

/** When to use: choosing the default Jev window (6k chars with a 300-char overlap). */
export const JEV_CHUNK: ChunkOptions = { maxChars: 6000, overlapChars: 300 }

const MIN_BOUNDARY_FRACTION = 0.55

function findBoundary(text: string, start: number, end: number): number {
  const floor = start + Math.floor((end - start) * MIN_BOUNDARY_FRACTION)
  for (let index = end - 1; index >= floor; index -= 1) {
    const char = text[index]
    if (char === '\n' || char === ' ' || char === '\t' || char === '.' || char === '!' || char === '?') {
      return index + 1
    }
  }
  return end
}

/** When to use: splitting long untrusted text into overlapping windows so every character is screened. */
export function chunkText(text: string, options: ChunkOptions): string[] {
  const maxChars = Math.max(1, Math.floor(options.maxChars))
  const overlapChars = Math.max(0, Math.min(Math.floor(options.overlapChars), maxChars - 1))
  if (text.length <= maxChars) return [text]

  const chunks: string[] = []
  let start = 0
  while (start < text.length) {
    const hardEnd = Math.min(start + maxChars, text.length)
    const end = hardEnd === text.length ? hardEnd : findBoundary(text, start, hardEnd)
    chunks.push(text.slice(start, end))
    if (end === text.length) break
    start = Math.max(end - overlapChars, start + 1)
  }
  return chunks
}
