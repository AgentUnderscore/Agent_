import { join } from 'node:path'

/**
 * When to use: resolving a user-configured path or command that may start with
 * `~`, before checking whether it is absolute or searching on PATH.
 */
export function expandHomePath(value: string, home: string): string {
  if (value === '~') return home
  if (value.startsWith('~/') || value.startsWith('~\\')) return join(home, value.slice(2))
  return value
}
