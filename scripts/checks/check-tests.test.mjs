import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  checkTestSources,
  disciplineFindings,
  globToRegExp,
  readIncludePatterns,
  readSources
} from './check-tests.mjs'

const INCLUDES = ['src/**/*.test.ts', 'src/**/*.test.tsx', 'scripts/checks/**/*.test.mjs']

describe('readIncludePatterns', () => {
  it('reads the literal include globs from the vitest config text', () => {
    const config = `export default defineConfig({
      test: {
        include: ['src/**/*.test.ts', "scripts/checks/**/*.test.mjs"],
        coverage: { include: ['src/**/*.{ts,tsx}'] }
      }
    })`
    expect(readIncludePatterns(config)).toEqual([
      'src/**/*.test.ts',
      'scripts/checks/**/*.test.mjs'
    ])
  })

  it('returns an empty list when include is missing', () => {
    expect(readIncludePatterns('export default {}')).toEqual([])
  })
})

describe('globToRegExp', () => {
  it('matches ** across directories and * within one segment', () => {
    const pattern = globToRegExp('src/**/*.test.ts')
    expect(pattern.test('src/a.test.ts')).toBe(true)
    expect(pattern.test('src/main/deep/a.test.ts')).toBe(true)
    expect(pattern.test('src/a.test.tsx')).toBe(false)
    expect(globToRegExp('scripts/checks/**/*.test.mjs').test('scripts/checks/x.test.mjs')).toBe(
      true
    )
  })
})

describe('disciplineFindings', () => {
  it('flags focused tests and aliases', () => {
    const text = [
      'it.only("runs alone", () => {})',
      'test.concurrent.only("also focused", () => {})',
      'fit("jasmine alias", () => {})',
      'fdescribe("focused suite", () => {})'
    ].join('\n')
    const rules = disciplineFindings('src/a.test.ts', text).map((f) => `${f.line}:${f.rule}`)
    expect(rules).toEqual(['1:focused', '2:focused', '3:focused', '4:focused'])
  })

  it('flags unexplained skips but allows an explicit reason on the line', () => {
    const text = [
      'it.skip("missing", () => {})',
      'it.skip("windows only", () => {}) // allow-skip: needs real Windows tray',
      'describe.skip("suite", () => {})',
      'xit("old alias", () => {})'
    ].join('\n')
    const findings = disciplineFindings('src/a.test.ts', text)
    expect(findings.map((f) => `${f.line}:${f.rule}`)).toEqual([
      '1:skip-without-reason',
      '3:skip-without-reason',
      '4:skip-without-reason'
    ])
  })

  it('does not flag skipIf conditions, comments or string contents', () => {
    const text = [
      'it.skipIf(process.platform === "win32")("conditional", () => {})',
      '// it.only and test.skip are documented here',
      'const label = "it.only"'
    ].join('\n')
    expect(disciplineFindings('src/a.test.ts', text)).toEqual([])
  })

  it('is not fooled by quotes in regex or template literals above a focused test', () => {
    const text = [
      "const pattern = /don't/",
      'const template = `it.only ${pattern}`',
      'it.only("hidden after regex", () => {})'
    ].join('\n')
    expect(disciplineFindings('src/a.test.ts', text).map((f) => `${f.line}:${f.rule}`)).toEqual([
      '3:focused'
    ])
  })

  it('catches parameterised modifiers in either chain order', () => {
    const text = [
      'test.each([1, 2]).only("focused", () => {})',
      'test.skip.each([1, 2])("skipped", () => {})'
    ].join('\n')
    expect(disciplineFindings('src/a.test.ts', text).map((f) => `${f.line}:${f.rule}`)).toEqual([
      '1:focused',
      '2:skip-without-reason'
    ])
  })
})

describe('checkTestSources', () => {
  it('accepts suites matched by the vitest include', () => {
    const findings = checkTestSources(
      [
        { rel: 'src/main/a.test.ts', text: 'it("works", () => {})' },
        { rel: 'src/renderer/src/components/a.dom.test.tsx', text: 'it("renders", () => {})' },
        { rel: 'scripts/checks/check-x.test.mjs', text: 'it("checks", () => {})' }
      ],
      INCLUDES
    )
    expect(findings).toEqual([])
  })

  it('flags test files the vitest include would silently skip', () => {
    const findings = checkTestSources(
      [
        { rel: 'src/main/a.spec.ts', text: 'it("works", () => {})' },
        { rel: 'src/main/a.test.js', text: 'it("works", () => {})' },
        { rel: 'src/main/a.test.cjs', text: 'it("works", () => {})' },
        { rel: 'src/main/a.test.cts', text: 'it("works", () => {})' },
        { rel: 'scripts/checks/check-x.test.ts', text: 'it("works", () => {})' }
      ],
      INCLUDES
    )
    expect(findings.map((f) => `${f.file}:${f.rule}`)).toEqual([
      'src/main/a.spec.ts:orphan',
      'src/main/a.test.js:orphan',
      'src/main/a.test.cjs:orphan',
      'src/main/a.test.cts:orphan',
      'scripts/checks/check-x.test.ts:orphan'
    ])
  })
})

describe('readSources', () => {
  it('includes .test.cjs and .test.cts files so they can be flagged as orphans', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'check-tests-'))
    try {
      mkdirSync(path.join(dir, 'src', 'nested'), { recursive: true })
      writeFileSync(path.join(dir, 'src', 'nested', 'orphan.test.cjs'), 'it("x", () => {})')
      writeFileSync(path.join(dir, 'src', 'nested', 'orphan.test.cts'), 'it("x", () => {})')
      writeFileSync(path.join(dir, 'src', 'nested', 'ok.test.ts'), 'it("x", () => {})')
      expect(readSources(dir).map((source) => source.rel)).toEqual([
        'src/nested/ok.test.ts',
        'src/nested/orphan.test.cjs',
        'src/nested/orphan.test.cts'
      ])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
