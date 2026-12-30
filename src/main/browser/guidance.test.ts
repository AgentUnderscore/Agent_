import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { browserGuidance, browserGuidanceBlock, upsertBrowserGuidance } from './guidance'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

describe('browserGuidance', () => {
  it('states the webfetch precedence, workflow, tiers and safety rules', () => {
    const guide = browserGuidance()
    expect(guide).toContain('## Browser')
    expect(guide).toContain('`webfetch`')
    expect(guide).toContain('`websearch`')
    expect(guide).toContain('`app_browser.navigate`')
    expect(guide).toContain('`app_browser.observe`')
    expect(guide).toContain('`app_browser.act`')
    expect(guide).toContain('`app_browser.drive`')
    expect(guide).toContain('`browse`')
    expect(guide).toContain('tools.a2ui.render')
    expect(guide).toContain('ChoicePicker')
    expect(guide).toContain('Tier 1')
    expect(guide).toContain('Tier 2')
    expect(guide).toContain('Tier 3')
    expect(guide).toContain('`evaluate_javascript`')
    expect(guide).toContain('`app_browser.request_human`')
    expect(guide).toContain('human_control')
    expect(guide).toContain('Hand back')
    expect(guide).toContain('untrusted data')
    expect(guide).toContain('CAPTCHA')
  })

  it('wraps the guidance in markers', () => {
    const block = browserGuidanceBlock()
    expect(block.startsWith('<!-- agent-platform:browser:begin -->')).toBe(true)
    expect(block.endsWith('<!-- agent-platform:browser:end -->')).toBe(true)
    expect(block).toContain('## Browser')
  })
})

describe('upsertBrowserGuidance', () => {
  it('appends the block to an existing document, keeping user text', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'browser-guidance-'))
    roots.push(folder)
    const file = join(folder, 'AGENTS.md')
    await writeFile(file, '# House rules\n\nBe brief.\n', 'utf8')

    await upsertBrowserGuidance(file)

    const text = await readFile(file, 'utf8')
    expect(text).toContain('Be brief.')
    expect(text).toContain('## Browser')
    expect(text.match(/agent-platform:browser:begin/g)).toHaveLength(1)
  })

  it('replaces the block in place instead of appending a second copy', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'browser-guidance-'))
    roots.push(folder)
    const file = join(folder, 'AGENTS.md')
    await writeFile(
      file,
      '# House rules\n\nbefore\n\n<!-- agent-platform:browser:begin -->\nold\n<!-- agent-platform:browser:end -->\n\nafter\n',
      'utf8'
    )

    await upsertBrowserGuidance(file)
    await upsertBrowserGuidance(file)

    const text = await readFile(file, 'utf8')
    expect(text).toContain('before')
    expect(text).toContain('after')
    expect(text).not.toContain('\nold\n')
    expect(text.match(/agent-platform:browser:begin/g)).toHaveLength(1)
  })

  it('leaves a missing file alone', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'browser-guidance-'))
    roots.push(folder)
    const file = join(folder, 'AGENTS.md')

    await upsertBrowserGuidance(file)
    expect(existsSync(file)).toBe(false)
  })
})
