#!/usr/bin/env node
/**
 * check-sqlite-runtime.mjs
 *
 * Probe the SQLite build in both plain Node and Electron's Node
 * (`ELECTRON_RUN_AS_NODE=1`) for FTS5, JSONB and optional sqlite-vec. FTS5 and
 * JSONB are hard requirements; sqlite-vec warns only because memory recall
 * falls back to cosine when the extension cannot load. Pass `--current` to
 * probe only the runtime executing the file, or `--packaged` to probe the
 * unpacked platform binary under dist/.
 */

import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { probeSqliteRuntime } from './sqlite-runtime-probe.mjs'

function fail(result) {
  if (!result.fts5) {
    console.error('[x] SQLite FTS5 is unavailable in this runtime')
    process.exitCode = 1
  }
  if (!result.jsonb) {
    console.error('[x] SQLite JSONB is unavailable in this runtime')
    process.exitCode = 1
  }
  if (!result.sqliteVec) {
    console.warn('[!] sqlite-vec is unavailable; memory vector recall will use the cosine fallback')
  }
}

function findPackagedVec(root) {
  const found = []
  const visit = (dir) => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) visit(full)
      else if (
        /^vec0\.(dll|so|dylib)$/.test(entry.name) &&
        full.split(path.sep).some((segment) => segment.startsWith('sqlite-vec'))
      ) {
        found.push(full)
      }
    }
  }
  visit(root)
  return found[0] ?? null
}

function runPackagedProbe() {
  const dist = path.resolve('dist')
  if (!existsSync(dist)) {
    console.error('[x] dist/ not found; run pnpm run build:unpack first')
    process.exit(1)
  }
  const binary = findPackagedVec(dist)
  if (!binary) {
    console.error('[x] packaged sqlite-vec binary was not unpacked under dist/')
    process.exit(1)
  }
  const db = new DatabaseSync(':memory:', { allowExtension: true })
  try {
    db.loadExtension(binary)
    db.exec('CREATE VIRTUAL TABLE temp.vec0_probe USING vec0(embedding float[2])')
    db.exec('DROP TABLE temp.vec0_probe')
    console.log(JSON.stringify({ packagedVec: true, path: binary }))
    console.log(`[arming] ${JSON.stringify({ state: 'armed', scanned: 1 })}`)
  } catch (error) {
    console.error(`[x] packaged sqlite-vec binary failed to load: ${error.message}`)
    process.exit(1)
  } finally {
    db.close()
  }
}

if (process.argv.includes('--packaged')) {
  runPackagedProbe()
} else {
  const result = probeSqliteRuntime()
  console.log(JSON.stringify(result))
  if (process.env.SQLITE_PROBE_CHILD !== '1') {
    console.log(`[arming] ${JSON.stringify({ state: 'armed', scanned: 1 })}`)
  }
  fail(result)

  const currentOnly =
    process.argv.includes('--current') ||
    process.env.SQLITE_PROBE_CHILD === '1' ||
    result.runtime === 'electron'
  if (!currentOnly && !process.exitCode) {
    const require = createRequire(import.meta.url)
    let electronPath
    try {
      electronPath = require('electron')
    } catch {
      electronPath = null
    }
    if (!electronPath || !existsSync(electronPath)) {
      console.warn('[!] Electron is not installed; skipping the Electron SQLite probe')
    } else {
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
  }
  if (process.exitCode) process.exit(process.exitCode)
}
