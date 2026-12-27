import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AgentRole } from '../../shared/types'
import { RoleRegistry } from './registry'

let root: string
let file: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'bot-factory-roles-'))
  file = join(root, 'roles.json')
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('role library', () => {
  it('ships the development roles with the general builtins', async () => {
    const roles = await new RoleRegistry(file).list()
    const ids = roles.map((role) => role.id)
    for (const id of [
      'dev-builder',
      'dev-architect',
      'dev-researcher',
      'dev-ui-designer',
      'dev-ui-builder',
      'dev-ui-critic',
      'dev-reviewer',
      'dev-tester',
      'dev-documentation'
    ]) {
      expect(ids).toContain(id)
    }
    const architect = roles.find((role) => role.id === 'dev-architect')
    expect(architect?.permissionRules?.some((rule) => rule.action === 'edit')).toBe(true)
    expect(roles.filter((role) => role.id === 'reviewer')).toHaveLength(1)
    expect(new Set(roles.map((role) => role.name)).size).toBe(roles.length)
  })

  it('adds missing builtins to an existing library without touching user edits', async () => {
    const edited: AgentRole[] = [
      {
        id: 'reviewer',
        name: 'Reviewer',
        summary: 'My custom reviewer.',
        iconRole: 'detective',
        instructions: 'Edited by the user.',
        toolPolicy: { read: 'allow' },
        skillIDs: [],
        builtin: true
      }
    ]
    await writeFile(file, JSON.stringify(edited), 'utf8')

    const roles = await new RoleRegistry(file).list()
    expect(roles.find((role) => role.id === 'reviewer')?.instructions).toBe('Edited by the user.')
    expect(roles.some((role) => role.id === 'dev-architect')).toBe(true)
    expect(roles).toHaveLength(1 + roles.filter((role) => role.id.startsWith('dev-')).length + 36)

    const stored = JSON.parse(await readFile(file, 'utf8')) as AgentRole[]
    expect(stored.some((role) => role.id === 'dev-builder')).toBe(true)
    expect(stored.find((role) => role.id === 'reviewer')?.summary).toBe('My custom reviewer.')

    const again = await new RoleRegistry(file).list()
    expect(again).toHaveLength(roles.length)
  })
})
