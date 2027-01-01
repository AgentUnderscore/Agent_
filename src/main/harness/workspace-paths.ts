import { mkdir, realpath } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { insideRoot as containedInsideRoot } from '../computer/contained'

/** Validate one room id or handle used as a workspace path and branch segment. */
export function safePathSegment(value: string, label: string): string {
  const trimmed = value.trim()
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/.test(trimmed)) {
    throw new Error(`Invalid workspace ${label}: ${value}`)
  }
  return trimmed
}

async function realPathFor(path: string): Promise<string> {
  const absolute = resolve(path)
  try {
    return await realpath(absolute)
  } catch {
    const parent = dirname(absolute)
    if (parent === absolute) return absolute
    return join(await realPathFor(parent), basename(absolute))
  }
}

function comparablePath(path: string): string {
  return process.platform === 'win32' ? path.toLowerCase() : path
}

/** True when `candidate` resolves to `root` itself or a real path beneath it. */
export async function insideRoot(root: string, candidate: string): Promise<boolean> {
  const [realRoot, realCandidate] = await Promise.all([realPathFor(root), realPathFor(candidate)])
  return containedInsideRoot(comparablePath(realRoot), comparablePath(realCandidate))
}

/** Create a workspace directory tree when it does not exist yet. */
export async function ensureDirectory(path: string): Promise<void> {
  await mkdir(path, { recursive: true })
}
