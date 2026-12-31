#!/usr/bin/env node
/**
 * check-sqlite-runtime.mjs
 *
 * Probe the SQLite build in both plain Node and Electron's Node
 * (`ELECTRON_RUN_AS_NODE=1`), so Vitest and packaged builds cannot silently
 * diverge on FTS5, JSONB (and later sqlite-vec). Pass `--current` to probe only
 * the runtime executing the file.
 */

import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

function probeSqlite() {
  const db = new DatabaseSync(':memory:')
  let sqlite
  try {
    const row = db.prepare('select sqlite_version() as version').get()
    sqlite = row?.version ?? 'unknown'
  } catch {
    sqlite = 'unknown'
  }
  let fts5 = true
  try {
    db.exec('CREATE VIRTUAL TABLE temp.fts5_probe USING fts5(text)')
    db.exec('DROP TABLE temp.fts5_probe')
  } catch {
    fts5 = false
  }
  let jsonb
  try {
    jsonb = db.prepare("SELECT typeof(jsonb('{}')) AS kind").get()?.kind === 'blob'
  } catch {
    jsonb = false
  }
  db.close()
  return {
    runtime: process.versions.electron ? 'electron' : 'node',
    node: process.versions.node,
    electron: process.versions.electron ?? null,
    sqlite,
    fts5,
    jsonb
  }
}

const result = probeSqlite()
console.log(JSON.stringify(result))
if (!result.fts5) {
  console.error('[x] SQLite FTS5 is unavailable in this runtime')
  process.exit(1)
}
if (!result.jsonb) {
  console.error('[x] SQLite JSONB is unavailable in this runtime')
  process.exit(1)
}

const currentOnly =
  process.argv.includes('--current') || process.env.SQLITE_PROBE_CHILD === '1' || result.runtime === 'electron'
if (!currentOnly) {
  const require = createRequire(import.meta.url)
  let electronPath
  try {
    electronPath = require('electron')
  } catch {
    console.error('[x] Electron is not installed; cannot probe the packaged runtime')
    process.exit(1)
  }
  const child = spawnSync(electronPath, [fileURLToPath(import.meta.url)], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', SQLITE_PROBE_CHILD: '1' },
    encoding: 'utf8'
  })
  if (child.stdout) process.stdout.write(child.stdout)
  if (child.stderr) process.stderr.write(child.stderr)
  if (child.status !== 0) {
    console.error('[x] SQLite runtime probe failed under Electron')
    process.exit(child.status ?? 1)
  }
}
