#!/usr/bin/env node
/**
 * run-tests.mjs -- run `pnpm test` as one batched anti-slop gate.
 *
 * The full suite used to run only in git hooks and by habit; `pnpm run gates`
 * could pass without a single test running. This wrapper plugs `pnpm test`
 * (IPC contract check, surface check, then Vitest) into the same batch, keeps
 * the output short on success, and prints the arming line the batch reads.
 *
 * Configured as gates.extra `tests` with hook: false: full `pnpm run gates`
 * includes it, while the pre-push hook keeps running the project checks itself
 * (scripts/anti-slop/run-project-checks.mjs) instead of running tests twice.
 */

import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

/** Read the vitest file and test counts from its summary block. */
export function parseTestSummary(output) {
  const files = /Test Files\s+.*?(\d+) passed/.exec(output)
  const tests = /Tests\s+.*?(\d+) passed/.exec(output)
  return {
    files: files ? Number(files[1]) : null,
    tests: tests ? Number(tests[1]) : null
  }
}

function main() {
  const options = {
    cwd: process.cwd(),
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' }
  }
  // A single-string command with shell avoids Node's DEP0190 warning on Windows.
  const result =
    process.platform === 'win32'
      ? spawnSync('pnpm test', { ...options, shell: true })
      : spawnSync('pnpm', ['test'], options)
  const stdout = result.stdout ?? ''
  const stderr = result.stderr ?? ''
  if (result.error || result.status !== 0) {
    process.stdout.write(stdout)
    process.stderr.write(stderr)
    if (result.error) console.error(`[x] tests: could not run pnpm test: ${result.error.message}`)
    process.exit(result.status || 1)
  }

  const summary = parseTestSummary(stdout)
  if (summary.files === null || summary.tests === null) {
    process.stdout.write(stdout)
    process.stderr.write(stderr)
    console.error('[x] tests: pnpm test passed but the vitest summary could not be read.')
    process.exit(1)
  }
  console.log(`[ok] tests: ${summary.files} file(s), ${summary.tests} test(s) passed.`)
  console.log(`[arming] ${JSON.stringify({ state: 'armed', scanned: summary.tests })}`)
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
if (isMain) main()
