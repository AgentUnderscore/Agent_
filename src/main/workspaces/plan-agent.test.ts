import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { AGENT_MANAGED, buildPlanAgent, writePlanAgent } from './plan-agent'

const roots: string[] = []

async function tempFolder(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'plan-agent-'))
  roots.push(root)
  return root
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

describe('plan agent override', () => {
  it('tells Plan to delegate read-only planning work directly', () => {
    const body = buildPlanAgent()
    expect(body).toContain('mode: primary')
    expect(body).toContain('@architect')
    expect(body).toContain('@researcher')
    expect(body).toContain('@ui-designer')
    expect(body).toContain('read-only delegation')
    expect(body).toContain('directly with the subagent tool')
    expect(body).toContain(AGENT_MANAGED)
  })

  it('writes the managed plan agent and refreshes it on the next sync', async () => {
    const folder = await tempFolder()
    await writePlanAgent(folder)
    const first = await readFile(join(folder, '.opencode', 'agents', 'plan.md'), 'utf8')
    expect(first).toBe(buildPlanAgent())

    await writeFile(
      join(folder, '.opencode', 'agents', 'plan.md'),
      `old managed copy\n${AGENT_MANAGED}\n`,
      'utf8'
    )
    await writePlanAgent(folder)
    expect(await readFile(join(folder, '.opencode', 'agents', 'plan.md'), 'utf8')).toBe(first)
  })

  it('leaves a user-owned plan agent alone', async () => {
    const folder = await tempFolder()
    await mkdir(join(folder, '.opencode', 'agents'), { recursive: true })
    const file = join(folder, '.opencode', 'agents', 'plan.md')
    await writeFile(file, 'my own planner\n', 'utf8')
    await writePlanAgent(folder)
    expect(await readFile(file, 'utf8')).toBe('my own planner\n')
  })
})
