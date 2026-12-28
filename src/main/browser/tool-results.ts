import { formatMark, type HostMark } from '@hyperbolictonic/hypagon-browser'
import type { SnapshotOptions } from './tool-inputs'

/** Longest text a single observe or find reply may carry back to the model. */
const MAX_OBSERVE_CHARS = 30_000
/** Longest rendered snapshot content returned to the model. */
const MAX_SNAPSHOT_CHARS = 60_000
/** Longest serialized JavaScript result returned to the model. */
const MAX_EVAL_CHARS = 30_000

/** One compact Set-of-Marks row suitable for JSON tool output. */
export interface BrowserMarkRow {
  id: number
  tag: string
  text: string
  role?: string
  type?: string
  value?: string
  state?: string
  actions?: string[]
  /** Native `<select>` choices, when the marked element is a select. */
  options?: NonNullable<HostMark['options']>
  region?: string
  frameId?: string
}

/** Cut text to a character budget and mark that it was shortened. */
export function trimText(value: string, max: number): { text: string; truncated: boolean } {
  if (value.length <= max) return { text: value, truncated: false }
  return { text: `${value.slice(0, max)}\n...[truncated]`, truncated: true }
}

function recordOf(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
}

/** Start a reply from an SDK read result: bounded text plus the truncation markers. */
function payloadBase(raw: unknown): {
  record: Record<string, unknown>
  payload: Record<string, unknown>
} {
  const record = recordOf(raw)
  const trimmed = trimText(typeof record.text === 'string' ? record.text : '', MAX_OBSERVE_CHARS)
  const payload: Record<string, unknown> = { text: trimmed.text }
  if (trimmed.truncated || record.truncated === true) payload.truncated = true
  return { record, payload }
}

/** When to use: browser_observe handler — project the SDK read into a bounded JSON payload. */
export function observePayload(as: string, raw: unknown): Record<string, unknown> {
  const { record, payload } = payloadBase(raw)
  payload.as = as
  if (typeof record.url === 'string') payload.url = record.url
  if (typeof record.title === 'string') payload.title = record.title
  if (typeof record.revision === 'number') payload.revision = record.revision
  if (typeof record.count === 'number') payload.count = record.count
  if (typeof record.note === 'string') payload.note = record.note
  return payload
}

/** When to use: browser_find handler — project the SDK find result into a bounded payload. */
export function findPayload(raw: unknown): Record<string, unknown> {
  const { record, payload } = payloadBase(raw)
  if (typeof record.count === 'number') payload.count = record.count
  if (typeof record.total === 'number') payload.total = record.total
  return payload
}

/** When to use: screenshot Set-of-Marks replies — drop geometry and keep act-relevant fields. */
export function markRows(marks: HostMark[]): BrowserMarkRow[] {
  return marks.map((mark) => {
    const row: BrowserMarkRow = { id: mark.id, tag: mark.tag, text: mark.text }
    if (mark.role) row.role = mark.role
    if (mark.type) row.type = mark.type
    if (mark.value) row.value = mark.value
    if (mark.state) row.state = mark.state
    if (mark.actions?.length) row.actions = mark.actions
    if (mark.options?.length) row.options = mark.options
    if (mark.region) row.region = mark.region
    if (mark.frameId) row.frameId = mark.frameId
    return row
  })
}

/** One mark line; select options follow the badge so act can choose a value. */
function markLine(mark: HostMark): string {
  const line = formatMark(mark)
  if (!mark.options?.length) return line
  const options = mark.options
    .map((option) => {
      const flags = [
        option.selected ? 'selected' : '',
        option.disabled ? 'disabled' : ''
      ].filter(Boolean)
      return `${option.index}:${option.label}${flags.length ? ` (${flags.join(', ')})` : ''}`
    })
    .join(', ')
  return `${line} options=[${options}]`
}

/** Format marks as the compact one-line-per-mark table shown to the model. */
export function marksText(marks: HostMark[]): string {
  return marks.map((mark) => markLine(mark)).join('\n')
}

/** When to use: browser_snapshot handler — bound the rendered content and name its format. */
export function snapshotPayload(
  format: SnapshotOptions['format'],
  url: string,
  title: string,
  content: string
): Record<string, unknown> {
  const trimmed = trimText(content, MAX_SNAPSHOT_CHARS)
  return {
    format,
    url,
    title,
    content: trimmed.text,
    ...(trimmed.truncated ? { truncated: true } : {})
  }
}

/** When to use: browser_evaluate_javascript handler — make any page value JSON-safe and bounded. */
export function evalPayload(value: unknown): Record<string, unknown> {
  const normalized = value === undefined ? null : value
  try {
    const json = JSON.stringify(normalized)
    if (json === undefined) return { result: null }
    if (json.length <= MAX_EVAL_CHARS) return { result: JSON.parse(json) }
    return { result: json.slice(0, MAX_EVAL_CHARS), truncated: true }
  } catch {
    return { result: String(normalized) }
  }
}
