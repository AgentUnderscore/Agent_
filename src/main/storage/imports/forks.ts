import type { SessionFork } from '../../../shared/fork-types'
import { readForks } from '../fork-file'
import { SqliteForkRepository } from '../sqlite/forks'
import { isRecord } from './rows'
import {
  runLegacyJsonImport,
  type LegacyFileImportDeps,
  type LegacyImportResult
} from './legacy-file'

/** Marker stored in `legacy_imports` after the one-time fork-link JSON import. */
export const FORKS_IMPORT_SOURCE = 'json:session-forks'

function parseForks(value: unknown): SessionFork[] | null {
  if (!isRecord(value) || !Array.isArray(value.forks)) return null
  return readForks(value)
}

/**
 * When to use: startup after opening the app database; imports
 * `session-forks.json` once, keeping `readForks` row filtering, and records the
 * marker (absent/malformed mark imported with zero rows, malformed warns).
 */
export function importLegacyForks(deps: LegacyFileImportDeps): LegacyImportResult {
  const repository = new SqliteForkRepository(deps.db)
  return runLegacyJsonImport({
    db: deps.db,
    source: FORKS_IMPORT_SOURCE,
    file: deps.file,
    label: 'session forks import',
    parse: parseForks,
    write: (rows) => repository.importRows(rows),
    ...(deps.now ? { now: deps.now } : {})
  })
}
