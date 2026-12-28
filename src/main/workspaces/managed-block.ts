import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'

/**
 * When to use: keep an app-managed block in an existing markdown file current
 * without touching the user's own text — replace it in place, or append it.
 */
export async function upsertManagedBlock(
  file: string,
  begin: string,
  end: string,
  block: string
): Promise<void> {
  if (!existsSync(file)) return
  const existing = await readFile(file, 'utf8')
  const start = existing.indexOf(begin)
  const stop = existing.indexOf(end)
  if (start !== -1 && stop > start) {
    const next = `${existing.slice(0, start)}${block}${existing.slice(stop + end.length)}`
    if (next !== existing) await writeFile(file, next, 'utf8')
    return
  }
  const separator = existing.trimEnd() ? '\n\n' : ''
  await writeFile(file, `${existing.trimEnd()}${separator}${block}\n`, 'utf8')
}
