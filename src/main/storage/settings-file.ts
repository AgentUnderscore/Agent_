import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

/** Result of reading settings.json as a raw object for a one-time migration. */
export type SettingsFileRead =
  | { kind: 'object'; value: Record<string, unknown> }
  | { kind: 'empty' }
  | { kind: 'unreadable' }

/**
 * When to use: a one-time migration reads settings.json raw and must tell a
 * missing or non-object file apart from a malformed one.
 */
export async function readSettingsFileObject(file: string): Promise<SettingsFileRead> {
  let raw: unknown
  try {
    raw = JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    return code === 'ENOENT' ? { kind: 'empty' } : { kind: 'unreadable' }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { kind: 'empty' }
  return { kind: 'object', value: raw as Record<string, unknown> }
}

/**
 * When to use: a startup migration rewrites settings.json after moving a
 * legacy secret out; replaces the target atomically through a sibling temp file.
 */
export async function writeSettingsFile(file: string, value: unknown): Promise<void> {
  await mkdir(dirname(file), { recursive: true })
  const temporary = `${file}.tmp`
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  await rename(temporary, file)
}
