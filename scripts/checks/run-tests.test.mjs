import { describe, expect, it } from 'vitest'
import { parseTestSummary } from './run-tests.mjs'

describe('parseTestSummary', () => {
  it('reads the vitest file and test counts', () => {
    const output = [
      ' RUN  v5.1.1',
      ' Test Files  194 passed (194)',
      '      Tests  1450 passed (1450)',
      '   Duration  17.09s'
    ].join('\n')
    expect(parseTestSummary(output)).toEqual({ files: 194, tests: 1450 })
  })

  it('ignores skipped counts before the passed count', () => {
    const output =
      ' Test Files  1 skipped | 193 passed (194)\n      Tests  2 skipped | 1448 passed (1450)'
    expect(parseTestSummary(output)).toEqual({ files: 193, tests: 1448 })
  })

  it('returns nulls when the summary block is missing', () => {
    expect(parseTestSummary('something else entirely')).toEqual({ files: null, tests: null })
  })
})
