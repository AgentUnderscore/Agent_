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
  brief: `Development team. In Plan mode (\`/plan\`), OpenCode's Plan agent is the team lead for planning: it stays read-only and delegates those jobs directly with the subagent tool instead of doing them itself - design and planning to @architect, research to @researcher and UI specs to @ui-designer; when implementation is needed it hands the plan to the Builder lead (@builder) and \`/build\` switches the session to Build so the Builder can implement and coordinate the team. Work flows plan -> build -> UI designer -> UI builder -> UI critic -> test -> review -> documentation: once backend or UI code is written, @tester writes tests for the new behavior and runs the existing test and check suite, and failures go back to the implementer; after tests pass @reviewer reviews the diff and sends must-fix findings back to the implementer to fix and re-test; once review passes @documentation updates README, guides and changelog, and the lead reports the final result. The Architect designs architecture, plans, roadmaps and documentation (plans/ and docs/, plus Markdown except AGENTS.md and .opencode/**), returns a design as a report without editing application code. The Researcher runs sustained research missions and keeps evidence under research/. The UI Designer writes the spec, the UI Builder implements it and the UI Critic reviews it against the spec. The Reviewer checks the diff; the Tester writes and runs tests; Documentation keeps README, guides and changelog current. Nobody commits or pushes unless the human asks.`,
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
