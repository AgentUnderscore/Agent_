import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { A2UI_COMPONENT_NAMES } from '../../shared/a2ui'
import { a2uiGuidance, a2uiGuidanceBlock, upsertA2uiGuidance } from './guidance'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

describe('a2uiGuidance', () => {
  it('states the visual-first rule, tools, catalog groups, binding and limits', () => {
    const guide = a2uiGuidance()
    expect(guide).toContain('## Visual replies (A2UI)')
    expect(guide).toContain('always check whether A2UI can present it better')
    expect(guide).toContain('ASCII art')
    expect(guide).toContain('tools.a2ui.choose')
    expect(guide).toContain('tools.a2ui.reference')
    expect(guide).toContain('tools.a2ui.render')
    expect(guide).toContain('a2ui_choose')
    expect(guide).toContain('a2ui_reference')
    expect(guide).toContain('@path')
    expect(guide).toContain('UAX #31')
    expect(guide).toContain('Each render call is self-contained')
    expect(guide).toContain('10-colour palette')
    expect(guide).toContain('put several charts in a `Column` at full width')
    expect(guide).toContain('BarChart')
    expect(guide).toContain('DataTable')
    expect(guide).toContain('ImageGrid')
    for (const name of A2UI_COMPONENT_NAMES) expect(guide).toContain(name)
  })

  it('stays compact enough to live in every workspace file', () => {
    expect(a2uiGuidance().length).toBeLessThan(4_500)
  })

  it('wraps the guidance in markers', () => {
    const block = a2uiGuidanceBlock()
    expect(block.startsWith('<!-- agent-platform:a2ui:begin -->')).toBe(true)
    expect(block.endsWith('<!-- agent-platform:a2ui:end -->')).toBe(true)
    expect(block).toContain('## Visual replies (A2UI)')
  })
})

describe('upsertA2uiGuidance', () => {
  it('appends the block to an existing document, keeping user text', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'a2ui-guidance-'))
    roots.push(folder)
    const file = join(folder, 'AGENTS.md')
    await writeFile(file, '# House rules\n\nBe brief.\n', 'utf8')

    await upsertA2uiGuidance(file)

    const text = await readFile(file, 'utf8')
    expect(text).toContain('Be brief.')
    expect(text).toContain('## Visual replies (A2UI)')
    expect(text.match(/agent-platform:a2ui:begin/g)).toHaveLength(1)
  })

  it('replaces the block in place instead of appending a second copy', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'a2ui-guidance-'))
    roots.push(folder)
    const file = join(folder, 'AGENTS.md')
    await writeFile(
      file,
      '# House rules\n\nbefore\n\n<!-- agent-platform:a2ui:begin -->\nold\n<!-- agent-platform:a2ui:end -->\n\nafter\n',
      'utf8'
    )

    await upsertA2uiGuidance(file)
    await upsertA2uiGuidance(file)

    const text = await readFile(file, 'utf8')
    expect(text).toContain('before')
    expect(text).toContain('after')
    expect(text).not.toContain('\nold\n')
    expect(text.match(/agent-platform:a2ui:begin/g)).toHaveLength(1)
  })

  it('leaves a missing file alone', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'a2ui-guidance-'))
    roots.push(folder)
    const file = join(folder, 'AGENTS.md')

    await upsertA2uiGuidance(file)
    expect(existsSync(file)).toBe(false)
  })
})
