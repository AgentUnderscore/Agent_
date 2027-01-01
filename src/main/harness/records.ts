import type { OpenSessionRequest, RuntimeProbeResult } from '../../shared/harness/runtime'

/** A plain JSON-like object record with unknown field values. */
export type Rec = Record<string, unknown>

/** Narrow an unknown value to a non-array object record. */
export function asRecord(value: unknown): Rec | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : null
}

/** Return a non-empty string value unchanged, otherwise undefined. */
export function str(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined
}

/** Return a finite numeric value, otherwise undefined. */
export function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/** Return a trimmed non-empty string, otherwise undefined. */
export function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

/** Trim a CLI argument and return it only when it is safe to place on an argv. */
export function safeCliArg(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  if (!trimmed || trimmed.length > 200) return undefined
  return /^[A-Za-z0-9][A-Za-z0-9._:/@[\]-]*$/.test(trimmed) ? trimmed : undefined
}

/** Return a boolean value, otherwise undefined. */
export function asBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined
}

/** Render an unknown thrown value as a readable error message. */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Read one trimmed metadata string field from an open-session request. */
export function metadataString(request: OpenSessionRequest, key: string): string | undefined {
  return asString(request.metadata?.[key])
}

/** Use the stored harness session id when present, otherwise generate one. */
export function sessionIdOf(request: OpenSessionRequest, idFactory: () => string): string {
  return request.sessionId?.trim() || idFactory()
}

/** Read one boolean metadata field from an open-session request. */
export function metadataBoolean(request: OpenSessionRequest, key: string): boolean | undefined {
  return asBoolean(request.metadata?.[key])
}

/** Pick the first persisted native session reference from known metadata aliases. */
export function nativeRefFrom(request: OpenSessionRequest, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = metadataString(request, key)
    if (value) return value
  }
  return undefined
}

/** Return the option labels advertised by one clarifying question. */
export function questionOptionLabels(question: Rec): string[] {
  if (!Array.isArray(question.options)) return []
  return question.options
    .map((option) => str((asRecord(option) ?? {}).label))
    .filter((value): value is string => Boolean(value))
}

/** Convert a failed probe error into an unavailable runtime probe result. */
export function unavailableProbe(error: unknown): { available: false; reason: string } {
  return { available: false, reason: messageOf(error) }
}

/** Run an adapter probe and convert thrown errors into an unavailable result. */
export async function probeSafely(
  run: () => Promise<RuntimeProbeResult>
): Promise<RuntimeProbeResult> {
  try {
    return await run()
  } catch (error) {
    return unavailableProbe(error)
  }
}

/** Require an open-session workspace folder and return its trimmed path. */
export function requireWorkspace(request: OpenSessionRequest, label: string): string {
  const workspacePath = request.workspace?.path?.trim()
  if (!workspacePath) throw new Error(`${label} session requires a workspace directory`)
  return workspacePath
}

/** Build the shared model/effort/fast session options from resolved request settings. */
export function sessionTuningOptions(input: {
  model?: string
  reasoningEffort?: string
  fastMode?: boolean
}): { model?: string; reasoningEffort?: string; fastMode?: boolean } {
  return {
    ...(input.model ? { model: input.model } : {}),
    ...(input.reasoningEffort ? { reasoningEffort: input.reasoningEffort } : {}),
    ...(input.fastMode !== undefined ? { fastMode: input.fastMode } : {})
  }
}
