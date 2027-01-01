import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { insideRoot as containedInsideRoot } from '../computer/contained'

/** Validate one room id or handle used as a workspace path and branch segment. */
export function safePathSegment(value: string, label: string): string {
  const trimmed = value.trim()
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/.test(trimmed)) {
    throw new Error(`Invalid workspace ${label}: ${value}`)
  }
  return trimmed
}

/** True when `candidate` resolves to `root` itself or a path beneath it. */
export function insideRoot(root: string, candidate: string): boolean {
  return containedInsideRoot(resolve(root), resolve(candidate))
}

/** Create a workspace directory tree when it does not exist yet. */
export async function ensureDirectory(path: string): Promise<void> {
  await mkdir(path, { recursive: true })
}
