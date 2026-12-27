/** Unit tests for the one-select-primitive gate. Fixtures are in-memory. */

import { describe, expect, it } from 'vitest'

import {
  checkSelectPrimitive,
  findViolations,
  isAllowedFile,
  isSelectPrimitiveImport
} from './check-select-primitive.mjs'

const COMPONENT = 'src/renderer/src/components/demo/thing.tsx'
const CANONICAL = 'src/renderer/src/components/common/select-field.tsx'

describe('isAllowedFile', () => {
  it('allows the canonical wrapper and the ui primitives directory', () => {
    expect(isAllowedFile(CANONICAL)).toBe(true)
    expect(isAllowedFile('src/renderer/src/components/ui/select.tsx')).toBe(true)
    expect(isAllowedFile('src/renderer/src/components/ui/combobox.tsx')).toBe(true)
  })

  it('rejects ordinary components', () => {
    expect(isAllowedFile(COMPONENT)).toBe(false)
    expect(isAllowedFile('src/renderer/src/components/common/enum-select.tsx')).toBe(false)
  })
})

describe('isSelectPrimitiveImport', () => {
  it('matches aliased and relative ui select/combobox imports', () => {
    expect(isSelectPrimitiveImport('@/components/ui/select', COMPONENT)).toBe(true)
    expect(isSelectPrimitiveImport('@/components/ui/combobox', COMPONENT)).toBe(true)
    expect(
      isSelectPrimitiveImport('../../components/ui/select', 'src/renderer/src/components/demo/a.tsx')
    ).toBe(true)
    expect(isSelectPrimitiveImport('../ui/combobox', 'src/renderer/src/components/demo/a.tsx')).toBe(
      true
    )
  })

  it('matches the Base UI packages directly', () => {
    expect(isSelectPrimitiveImport('@base-ui/react/select', COMPONENT)).toBe(true)
    expect(isSelectPrimitiveImport('@base-ui/react/combobox', COMPONENT)).toBe(true)
  })

  it('ignores the app-level wrapper and unrelated ui modules', () => {
    expect(isSelectPrimitiveImport('@/components/common/select-field', COMPONENT)).toBe(false)
    expect(isSelectPrimitiveImport('@/components/ui/dialog', COMPONENT)).toBe(false)
    expect(isSelectPrimitiveImport('react', COMPONENT)).toBe(false)
  })
})

describe('findViolations', () => {
  it('flags a raw <select> in an app component', () => {
    const source = `export function Demo() {\n  return <select value="" />\n}\n`
    expect(findViolations(source, COMPONENT)).toEqual([
      {
        file: COMPONENT,
        line: 2,
        rule: 'native-select',
        message: 'raw <select>; use SelectField from @/components/common/select-field'
      }
    ])
  })

  it('allows the canonical wrapper to render and import primitives', () => {
    const source = `import { Select } from '@/components/ui/select'\nexport function X() { return <select /> }\n`
    expect(findViolations(source, CANONICAL)).toEqual([])
  })

  it('flags a direct ui/select import in an app component', () => {
    const source = `import { Select } from '@/components/ui/select'\n`
    expect(findViolations(source, COMPONENT)).toHaveLength(1)
    expect(findViolations(source, COMPONENT)[0].rule).toBe('select-primitive-import')
  })

  it('flags a relative primitive import', () => {
    const source = `import { Combobox } from '../ui/combobox'\n`
    const violations = findViolations(source, COMPONENT)
    expect(violations).toHaveLength(1)
    expect(violations[0].message).toContain('../ui/combobox')
  })

  it('flags a direct Base UI select or combobox import', () => {
    const source = `import { Combobox } from '@base-ui/react/combobox'\n`
    expect(findViolations(source, COMPONENT)).toHaveLength(1)
  })

  it('passes a component that uses SelectField', () => {
    const source = `import { SelectField } from '@/components/common/select-field'\nexport function Demo() { return <SelectField value="" options={[]} /> }\n`
    expect(findViolations(source, COMPONENT)).toEqual([])
  })

  it('ignores commented-out raw selects', () => {
    const source = `// return <select />\n/* <select /> */\nexport const x = 1\n`
    expect(findViolations(source, COMPONENT)).toEqual([])
  })
})

describe('checkSelectPrimitive', () => {
  it('collects violations across files', () => {
    const violations = checkSelectPrimitive([
      { file: COMPONENT, source: 'export const a = <select />' },
      { file: CANONICAL, source: 'export const a = <select />' }
    ])
    expect(violations).toHaveLength(1)
    expect(violations[0].file).toBe(COMPONENT)
  })
})
