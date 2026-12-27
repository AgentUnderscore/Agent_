/** One member of a shipped team preset, created as an app agent on first install. */
export interface TeamPresetMember {
  /** Stable key within the preset; tags the bot so a reinstall reuses it. */
  key: string
  /** The agent's display name. */
  name: string
  /** The builtin role assigned to the created agent. */
  roleID: string
  /** When to delegate to this agent, shown to the coordinating model. */
  description: string
  /** Optional cap on model steps per turn. */
  steps?: number
}

/** A shipped team blueprint: a name, a brief, and the agents it creates. */
export interface TeamPreset {
  id: string
  name: string
  brief: string
  members: TeamPresetMember[]
  /** Member key that owns planning, when the team delegates planning to one member. */
  planner?: string
}

/** The id of the shipped development team preset. */
export const DEVELOPMENT_PRESET_ID = 'development'

/**
 * The development team: Builder leads and implements, Architect designs,
 * Researcher investigates, the UI trio specs/builds/reviews UI, Reviewer and
 * Tester check the change, Documentation keeps the docs current.
 */
export const DEVELOPMENT_TEAM_PRESET: TeamPreset = {
  id: DEVELOPMENT_PRESET_ID,
  name: 'Development team',
  brief: `Development team. The Builder is the lead: it implements the plan and coordinates the team. Work flows plan -> build -> UI designer -> UI builder -> UI critic -> review -> test, with documentation kept current. \`/plan <message>\` delegates planning to @architect for that turn and returns the session to the Builder lead afterwards; \`/plan\` alone switches the session to @architect, and \`/build\` returns to the Builder lead. The Architect designs architecture, plans, roadmaps and documentation (plans/ and docs/, plus Markdown except AGENTS.md and .opencode/**), returns a design as a report without editing application code. The Researcher runs sustained research missions and keeps evidence under research/. The UI Designer writes the spec, the UI Builder implements it and the UI Critic reviews it against the spec. The Reviewer checks the diff; the Tester writes and runs tests; Documentation keeps README, guides and changelog current. Nobody commits or pushes unless the human asks.`,
  planner: 'architect',
  members: [
    {
      key: 'builder',
      name: 'Builder',
      roleID: 'dev-builder',
      description: 'Lead developer: implements plans and coordinates the team.'
    },
    {
      key: 'architect',
      name: 'Architect',
      roleID: 'dev-architect',
      description: 'Designs architecture, roadmaps and technical plans.'
    },
    {
      key: 'researcher',
      name: 'Researcher',
      roleID: 'dev-researcher',
      description: 'Runs sustained research missions and returns cited briefs.',
      steps: 40
    },
    {
      key: 'ui-designer',
      name: 'UI Designer',
      roleID: 'dev-ui-designer',
      description: 'Writes UI specs: layout, states, reuse paths and tokens.'
    },
    {
      key: 'ui-builder',
      name: 'UI Builder',
      roleID: 'dev-ui-builder',
      description: 'Implements UI specs in components and styles.'
    },
    {
      key: 'ui-critic',
      name: 'UI Critic',
      roleID: 'dev-ui-critic',
      description: 'Reviews UI work against its spec and the UI contract.'
    },
    {
      key: 'reviewer',
      name: 'Reviewer',
      roleID: 'dev-reviewer',
      description: 'Reviews diffs for correctness, security and missing tests.'
    },
    {
      key: 'tester',
      name: 'Tester',
      roleID: 'dev-tester',
      description: 'Writes and runs tests and reports failures with evidence.'
    },
    {
      key: 'documentation',
      name: 'Documentation',
      roleID: 'dev-documentation',
      description: 'Maintains README, guides and changelog.'
    }
  ]
}

/** Every shipped team preset, in display order. */
export const TEAM_PRESETS: TeamPreset[] = [DEVELOPMENT_TEAM_PRESET]

/** One shipped preset by id, or undefined for an unknown id. */
export function teamPreset(id: string): TeamPreset | undefined {
  return TEAM_PRESETS.find((preset) => preset.id === id)
}

/** The tag a preset bot carries, so reinstalling reuses it instead of duplicating. */
export function botPresetID(presetID: string, key: string): string {
  return `${presetID}:${key}`
}
