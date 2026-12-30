#!/usr/bin/env node
/**
 * check-tests.mjs -- test discipline gate.
 *
 * Guards three things the test runner cannot judge for itself:
 *   - an orphaned test file (on disk but not matched by the vitest include)
 *     silently never runs;
 *   - a focused test (`it.only`, `describe.only`, `fit`, ...) can skip the rest
 *     of the suite locally and hides that in a green run;
 *   - a skipped test is a hole in the regression net unless the line says why
 *     (`// allow-skip: <reason>`).
 *
 * Detection parses each file with the TypeScript parser rather than regexing
 * text, so comments, strings and regex literals containing quotes cannot hide
 * a modifier. Scan scope is the repo-owned test roots (`src/`,
 * `scripts/checks/`); the vendored kit tests under `scripts/anti-slop/` are not
 * part of vitest and are left to the kit's own verification.
 *
 * Usage: node scripts/checks/check-tests.mjs
 */

import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'

import { walk } from '../anti-slop/lib.mjs'

const TEST_ROOTS = ['src', 'scripts/checks']
const TEST_LIKE = /(\.test|\.spec)\.[mc]?[jt]sx?$/
const SCAN_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts', '.cts', '.cjs']
const TEST_API = new Set(['it', 'test', 'describe', 'suite', 'bench'])
const FOCUSED_ALIASES = new Set(['fit', 'fdescribe'])
const SKIPPED_ALIASES = new Set(['xit', 'xdescribe'])
const ALLOW_SKIP = /\/\/\s*allow-skip:\s*\S+/
const CONFIG_FILE = 'vitest.config.mts'

function arm(state, reason, scanned) {
  console.log(`[arming] ${JSON.stringify({ state, reason, scanned })}`)
}

/** Extract the literal include globs from the vitest config text. */
export function readIncludePatterns(configText) {
  const block = /\binclude:\s*\[([\s\S]*?)\]/.exec(configText)
  if (!block) return []
  const patterns = []
  for (const match of block[1].matchAll(/'([^']+)'|"([^"]+)"/g)) {
    patterns.push(match[1] ?? match[2])
  }
  return patterns
}

/** Turn a vitest include glob into a RegExp matched against POSIX relative paths. */
export function globToRegExp(glob) {
  let out = '^'
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index]
    if (char === '*') {
      if (glob[index + 1] === '*') {
        if (glob[index + 2] === '/') {
          out += '(?:.*/)?'
          index += 2
        } else {
          out += '.*'
          index += 1
        }
      } else {
        out += '[^/]*'
      }
    } else if (char === '?') {
      out += '[^/]'
    } else if ('\\^$.|+()[]{}'.includes(char)) {
      out += `\\${char}`
    } else {
      out += char
    }
  }
  return new RegExp(`${out}$`)
}

function scriptKind(rel) {
  if (rel.endsWith('.tsx')) return ts.ScriptKind.TSX
  if (rel.endsWith('.jsx')) return ts.ScriptKind.JSX
  if (/\.(?:js|mjs|cjs)$/.test(rel)) return ts.ScriptKind.JS
  return ts.ScriptKind.TS
}

/** Walk a property-access / call chain down to the identifier it starts from. */
function testApiRoot(node) {
  let current = node
  while (ts.isPropertyAccessExpression(current) || ts.isCallExpression(current)) {
    current = current.expression
  }
  return ts.isIdentifier(current) && TEST_API.has(current.text) ? current : null
}

/** Find focused tests and unexplained skips in one test file. */
export function disciplineFindings(rel, text) {
  const sourceFile = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true, scriptKind(rel))
  const lines = text.split('\n')
  const findings = []
  const lineOf = (node) =>
    sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1
  const add = (line, rule) => {
    const raw = lines[line - 1] ?? ''
    if (rule === 'skip-without-reason' && ALLOW_SKIP.test(raw)) return
    findings.push({
      file: rel,
      line,
      rule,
      detail:
        rule === 'focused'
          ? `focused test: ${raw.trim()}`
          : `skipped test needs // allow-skip: <reason>: ${raw.trim()}`
    })
  }

  const visit = (node) => {
    if (ts.isPropertyAccessExpression(node)) {
      const name = node.name.text
      if ((name === 'only' || name === 'skip') && testApiRoot(node.expression)) {
        add(lineOf(node), name === 'only' ? 'focused' : 'skip-without-reason')
      }
    } else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const name = node.expression.text
      if (FOCUSED_ALIASES.has(name)) add(lineOf(node), 'focused')
      else if (SKIPPED_ALIASES.has(name)) add(lineOf(node), 'skip-without-reason')
    }
    node.forEachChild(visit)
  }
  visit(sourceFile)
  return findings
}

/** Judge the test files against vitest's include globs plus the hygiene rules. */
export function checkTestSources(sources, includeGlobs) {
  const patterns = includeGlobs.map(globToRegExp)
  const findings = []
  for (const { rel, text } of sources) {
    if (!patterns.some((pattern) => pattern.test(rel))) {
      findings.push({
        file: rel,
        line: 0,
        rule: 'orphan',
        detail: 'test file is not matched by the vitest include, so it never runs'
      })
    }
    findings.push(...disciplineFindings(rel, text))
  }
  return findings
}

/** Read every repo-owned test-like file (including orphan extensions) under the test roots. */
export function readSources(root) {
  const sources = []
  for (const dir of TEST_ROOTS) {
    const abs = path.join(root, dir)
    if (!existsSync(abs)) continue
    for (const file of walk(abs, root, { includeTests: true, extensions: SCAN_EXTENSIONS })) {
      if (!TEST_LIKE.test(file.rel)) continue
      sources.push({ rel: file.rel, text: readFileSync(file.full, 'utf8') })
    }
  }
  return sources.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0))
}

function main() {
  const root = process.cwd()
  const configPath = path.join(root, CONFIG_FILE)
  if (!existsSync(configPath)) {
    console.error(`[x] test discipline: ${CONFIG_FILE} not found.`)
    process.exit(1)
  }
  const includes = readIncludePatterns(readFileSync(configPath, 'utf8'))
  if (includes.length === 0) {
    console.error(`[x] test discipline: no include globs found in ${CONFIG_FILE}.`)
    process.exit(1)
  }

  const sources = readSources(root)
  if (sources.length === 0) {
    arm('inert', 'no-tests', 0)
    console.log('[ok] test discipline: no test files to judge.')
    process.exit(0)
  }

  arm('armed', 'test discipline', sources.length)
  const findings = checkTestSources(sources, includes)
  if (findings.length === 0) {
    console.log(
      `[ok] test discipline: ${sources.length} test file(s) wired into vitest, no focused tests, no unexplained skips.`
    )
    process.exit(0)
  }

  console.error(
    `[x] test discipline: ${findings.length} finding(s) in ${new Set(findings.map((f) => f.file)).size} file(s):\n`
  )
  for (const finding of findings.slice(0, 40)) {
    const at = finding.line > 0 ? `${finding.file}:${finding.line}` : finding.file
    console.error(`  ${at}  ${finding.rule}  ${finding.detail}`)
  }
  if (findings.length > 40) console.error(`  ... ${findings.length - 40} more`)
  console.error(
    '\n  Fix: rename the test so vitest includes it, replace .only with a focused run command,\n' +
      '  and either re-enable a skipped test or add // allow-skip: <reason> on its line.'
  )
  process.exit(1)
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
if (isMain) main()
