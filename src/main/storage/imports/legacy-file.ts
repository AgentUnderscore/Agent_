import { readFileSync } from 'node:fs'
import type { DatabaseSync } from 'node:sqlite'
import { hasLegacyImport, recordLegacyImport } from '../legacy-imports'
import { inTransaction } from '../sqlite/sql'

/** Inputs shared by one-time domain JSON import functions. */
export interface LegacyFileImportDeps {
  db: DatabaseSync
  file: string
  now?: () => number
}

/** Result of reading a legacy domain JSON file before parsing. */
export type LegacyFileRead =
  | { kind: 'value'; value: unknown }
  | { kind: 'absent' }
  | { kind: 'malformed' }
  | { kind: 'io-error' }

/** What happened when one legacy domain import ran. */
export type LegacyImportOutcome =
  | 'already-imported'
  | 'imported'
  | 'empty'
  | 'malformed'
  | 'invalid-rows'
  | 'io-error'
  | 'write-error'

/** Result of one legacy domain import attempt. */
export interface LegacyImportResult {
  /** True when the marker exists after the attempt and SQLite is authoritative. */
  authoritative: boolean
  outcome: LegacyImportOutcome
  /** Payload rows written, or zero for empty/malformed/failed imports. */
  rows: number
}

/**
 * When to use: a one-time import reads a legacy JSON domain file and must tell
 * an absent file, malformed JSON and a non-parse I/O error apart.
 */
export function readLegacyJsonFile(file: string): LegacyFileRead {
  let text: string
  try {
    text = readFileSync(file, 'utf8')
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT') return { kind: 'absent' }
    return { kind: 'io-error' }
  }
  try {
    return { kind: 'value', value: JSON.parse(text) }
  } catch {
    return { kind: 'malformed' }
  }
}

/**
 * When to use: importing one domain's legacy JSON file once. Absent and
 * malformed files mark the domain imported with zero rows (malformed warns);
 * non-parse I/O or write errors leave no marker so the legacy JSON reader and
 * writer stay authoritative and the import retries next startup.
 */
export function runLegacyJsonImport<T>(deps: {
  db: DatabaseSync
  source: string
  file: string
  label: string
  parse: (value: unknown) => T | null
  write: (value: T) => void
  count?: (value: T) => number
  now?: () => number
}): LegacyImportResult {
  if (hasLegacyImport(deps.db, deps.source)) {
    return { authoritative: true, outcome: 'already-imported', rows: 0 }
  }
  const at = deps.now ?? Date.now
  const read = readLegacyJsonFile(deps.file)
  if (read.kind === 'io-error') {
    console.warn(`[storage] ${deps.label}: cannot read ${deps.file}; keeping legacy JSON for this run`)
    return { authoritative: false, outcome: 'io-error', rows: 0 }
  }
  if (read.kind === 'absent') {
    inTransaction(deps.db, () => recordLegacyImport(deps.db, deps.source, at()))
    return { authoritative: true, outcome: 'empty', rows: 0 }
  }
  let payload: T | null
  try {
    payload = read.kind === 'malformed' ? null : deps.parse(read.value)
  } catch (error) {
    console.warn(
      `[storage] ${deps.label}: ${deps.file} has invalid rows (${error instanceof Error ? error.message : String(error)}); keeping legacy JSON for this run`
    )
    return { authoritative: false, outcome: 'invalid-rows', rows: 0 }
  }
  if (payload === null) {
    console.warn(`[storage] ${deps.label}: ${deps.file} is malformed; imported zero rows`)
    inTransaction(deps.db, () => recordLegacyImport(deps.db, deps.source, at()))
    return { authoritative: true, outcome: 'malformed', rows: 0 }
  }
  const rows = deps.count ? deps.count(payload) : Array.isArray(payload) ? payload.length : 1
  try {
    inTransaction(deps.db, () => {
      deps.write(payload)
      recordLegacyImport(deps.db, deps.source, at())
    })
  } catch (error) {
    console.warn(
      `[storage] ${deps.label}: import failed (${error instanceof Error ? error.message : String(error)}); keeping legacy JSON for this run`
    )
    return { authoritative: false, outcome: 'write-error', rows: 0 }
  }
  return { authoritative: true, outcome: 'imported', rows }
}
