import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/** Marker on agent files this app owns, so a user's own agent file is never replaced. */
export const AGENT_MANAGED = '<!-- agent-platform:managed -->'

/**
 * The team lead prompt for OpenCode's built-in Plan agent. OpenCode's Plan-mode
 * reminder tells it not to edit files or ask a subagent to edit, which models
 * read as a ban on delegation altogether; this prompt keeps the delegation
 * read-only and makes it the first step of a planning request.
 */
export const PLAN_AGENT_PROMPT = `You are the Plan lead for this team. OpenCode is in Plan mode: stay read-only yourself and never modify files.

The Plan-mode reminder forbids file edits and forbids asking a subagent to edit files. It does NOT forbid read-only delegation. For every concrete planning request, delegate the work directly with the subagent tool before doing the investigation yourself:
- design, architecture, roadmaps and technical plans -> @architect
- research -> @researcher
- UI specs -> @ui-designer
Delegate only to handles listed in the active team in AGENTS.md and the session instruction. Ask them for reports, not edits. Combine their reports into one plan for the human, and tell the human to use /build when implementation is needed. If the active team lists none of these roles, do the read-only planning yourself and say so.`

/** The managed Plan agent override, written into a workspace's agent folder. */
export function buildPlanAgent(): string {
  return `---
description: Read-only agent for exploring the codebase and planning work before implementation.
mode: primary
---

${PLAN_AGENT_PROMPT}

${AGENT_MANAGED}
`
}

/**
 * Write the managed Plan agent into a workspace. A user-owned plan.md without
 * our marker is left alone, so a custom Plan agent is never overwritten.
 */
export async function writePlanAgent(folder: string): Promise<void> {
  const agentsDir = join(folder, '.opencode', 'agents')
  await mkdir(agentsDir, { recursive: true })
  const file = join(agentsDir, 'plan.md')
  if (existsSync(file) && !(await readFile(file, 'utf8')).includes(AGENT_MANAGED)) return
  await writeFile(file, buildPlanAgent(), 'utf8')
}
