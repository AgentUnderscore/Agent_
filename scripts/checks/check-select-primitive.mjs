#!/usr/bin/env node
/**
 * check-select-primitive.mjs — one app-level select, dark and searchable.
 *
 * The app once shipped two select implementations: a Base UI wrapper
 * (`components/common/enum-select.tsx`, dark popover) and a native `<select>`
 * wrapper (`components/shell/select-field.tsx`, white popup on Windows). The
 * duplicate gate missed them because its token window was too wide for two
 * small wrappers, and `components/ui/**` is ignored by several gates. This gate
 * closes the gap with the invariant we actually want:
 *
 *   - Every dropdown goes through `components/common/select-field.tsx`.
 *   - Raw `<select>` markup is only allowed inside that wrapper (and the
 *     vendored primitives directory if it ever needs it).
 *   - `components/ui/select`, `components/ui/combobox` and the Base UI select /
 *     combobox packages are imported only by that wrapper and `components/ui/**`.
 *
 * Usage:
 *   node scripts/checks/check-select-primitive.mjs [--src src/renderer/src]
 */

import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { gateArgs } from '../anti-slop/cli.mjs'
import { stripComments, walk } from '../anti-slop/lib.mjs'

/** Report what this gate scanned, so the batch never counts a blank run as coverage. */
function arm(state, reason, scanned) {
  console.log(`[arming] ${JSON.stringify({ state, reason, scanned })}`)
}

const DEFAULT_SRC = 'src/renderer/src'
const EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx']

const CANONICAL = 'src/renderer/src/components/common/select-field.tsx'
const PRIMITIVE_DIR = 'src/renderer/src/components/ui/'

const IMPORT_PATTERNS = [
  /\b(?:import|export)\s+(?:type\s+)?(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g,
  /\b(?:import|require)\s*\(\s*['"]([^'"]+)['"]\s*\)/g
]
const RAW_SELECT = /<select(?=[\s/>])/g
const PRIMITIVE_TARGET = /^src\/renderer\/src\/components\/ui\/(select|combobox)$/

/** Files allowed to touch the raw tag or the UI select/combobox primitives. */
export function isAllowedFile(file) {
  const normalized = file.replace(/\\/g, '/')
  return normalized === CANONICAL || normalized.startsWith(PRIMITIVE_DIR)
}

/** Repo-relative source path for an import specifier, or null for packages. */
function resolveSpecifier(spec, file) {
  if (spec.startsWith('@/')) {
    return path.posix.normalize(`src/renderer/src/${spec.slice(2)}`)
  }
  if (spec.startsWith('.')) {
    return path.posix.normalize(path.posix.join(path.posix.dirname(file), spec))
  }
  return null
}

/** True when an import specifier names the select or combobox primitive. */
export function isSelectPrimitiveImport(spec, file) {
  if (
    spec === '@base-ui/react/select' ||
    spec === '@base-ui/react/combobox' ||
    spec.startsWith('@base-ui/react/select/') ||
    spec.startsWith('@base-ui/react/combobox/')
  ) {
    return true
  }
  const target = resolveSpecifier(spec, file.replace(/\\/g, '/'))
  if (!target) return false
  return PRIMITIVE_TARGET.test(target.replace(/\.(tsx?|jsx?)$/, ''))
}

/** Line number of an index in a source string. */
const lineAt = (source, index) => source.slice(0, index).split('\n').length

/**
 * Violations in one file: `{ file, line, rule, message }`.
 * `rule` is `native-select` or `select-primitive-import`.
 */
export function findViolations(source, file) {
  if (isAllowedFile(file)) return []
  const text = stripComments(source)
  const violations = []

  for (const match of text.matchAll(RAW_SELECT)) {
    violations.push({
      file,
      line: lineAt(text, match.index),
      rule: 'native-select',
      message: 'raw <select>; use SelectField from @/components/common/select-field'
    })
  }

  const seen = new Set()
  for (const pattern of IMPORT_PATTERNS) {
    pattern.lastIndex = 0
    for (const match of text.matchAll(pattern)) {
      const spec = match[1]
      if (!isSelectPrimitiveImport(spec, file)) continue
      const line = lineAt(text, match.index)
      const key = `${line}:${spec}`
      if (seen.has(key)) continue
      seen.add(key)
      violations.push({
        file,
        line,
        rule: 'select-primitive-import',
        message: `imports ${spec} directly; use SelectField from @/components/common/select-field`
      })
    }
  }

  return violations.sort((a, b) => a.line - b.line || a.message.localeCompare(b.message))
}

/** All violations across `{ file, source }[]`. */
export function checkSelectPrimitive(files) {
  return files.flatMap(({ file, source }) => findViolations(source, file))
}

/** Format violations the way the gate prints them. */
export function formatViolations(violations) {
  return violations.map((v) => `${v.file}:${v.line}  ${v.message}`)
}

function main() {
  const { args } = gateArgs({
    argv: process.argv.slice(2),
    usage: 'Usage: node scripts/checks/check-select-primitive.mjs [--src src/renderer/src]',
    spec: { '--src': 'string' },
    defaults: { src: DEFAULT_SRC }
  })
  const srcAbs = path.resolve(args.src)
  if (!existsSync(srcAbs)) {
    console.error(`Source directory not found: ${srcAbs}`)
    process.exit(1)
  }
  const files = walk(srcAbs, srcAbs, { extensions: EXTENSIONS })
    .map((entry) => ({
      file: path.relative(process.cwd(), entry.full).replace(/\\/g, '/'),
      source: readFileSync(entry.full, 'utf8')
    }))
    .filter(({ file }) => file.startsWith('src/renderer/'))
  const violations = checkSelectPrimitive(files)
  arm('armed', '', files.length)
  if (violations.length === 0) {
    console.log(`[ok] select primitive: ${files.length} file(s), one app-level select.`)
    process.exit(0)
  }
  console.error(`[x] select primitive: ${violations.length} violation(s)`)
  for (const line of formatViolations(violations)) console.error(`  ${line}`)
  console.error('  Route every dropdown through SelectField in components/common/select-field.tsx.')
  process.exit(1)
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
if (isMain) main()
