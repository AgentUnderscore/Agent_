/** When to use: format a timestamp as the viewer's local wall-clock time. */
export function localTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

/** When to use: render an arbitrary data part as readable text inside an output block. */
export function formatDataPart(data: unknown): string {
  if (typeof data === 'string') return data
  try {
    return JSON.stringify(data, null, 2) ?? String(data)
  } catch {
    return String(data)
  }
}
