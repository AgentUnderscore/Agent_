import type { PermissionRule } from './permissions'
import type { AgentRole, ToolPermission } from './types'

/** Rule list for one action and effect over resource patterns. */
function rulesFor(
  action: 'edit' | 'shell',
  effect: 'allow' | 'deny',
  resources: string[]
): PermissionRule[] {
  return resources.map((resource) => ({ action, resource, effect }))
}

/** Rules that allow Markdown docs anywhere except the files that steer agents. */
const DOC_RULES: PermissionRule[] = [
  ...rulesFor('edit', 'allow', ['docs/**', '**/*.md', '*.md']),
  ...rulesFor('edit', 'deny', ['AGENTS.md', '**/AGENTS.md', '.opencode/**', '**/.opencode/**'])
]

/** Rules that allow reading git history without running any other shell command. */
const GIT_READ_RULES = rulesFor('shell', 'allow', ['git diff*', 'git show*', 'git log*'])

/** Rules that keep a builder from committing or pushing on its own. */
const NO_COMMIT_RULES = rulesFor('shell', 'deny', ['git commit*', 'git push*'])

/** Rules that let a tester touch test files only, after the base edit deny. */
const TEST_RULES = rulesFor('edit', 'allow', [
  'tests/**',
  '**/tests/**',
  '**/__tests__/**',
  '**/*.test.*',
  '*.test.*',
  '**/*.spec.*',
  '*.spec.*'
])

/** A role's tool policy with selected capabilities overridden. */
type Policy = (overrides: Record<string, ToolPermission>) => Record<string, ToolPermission>

/** One shipped development role before its tool policy is resolved. */
interface DevRoleSpec {
  id: string
  name: string
  summary: string
  iconRole: string
  instructions: string
  /** Capability overrides; omitted means a read-only role with no shell. */
  tools?: Record<string, ToolPermission>
  rules?: PermissionRule[]
}

const READ_ONLY: Record<string, ToolPermission> = { edit: 'deny', shell: 'deny' }

/** Build one development role with the shared policy base and extras. */
function devRole(policy: Policy, spec: DevRoleSpec): AgentRole {
  return {
    id: spec.id,
    name: spec.name,
    summary: spec.summary,
    iconRole: spec.iconRole,
    instructions: spec.instructions,
    toolPolicy: policy(spec.tools ?? READ_ONLY),
    ...(spec.rules ? { permissionRules: spec.rules } : {}),
    skillIDs: [],
    builtin: true
  }
}

const DEV_ROLE_SPECS: DevRoleSpec[] = [
  {
    id: 'dev-builder',
    name: 'Builder',
    summary: 'Lead developer: implements the plan and coordinates the team.',
    iconRole: 'coder',
    tools: { edit: 'allow', shell: 'allow' },
    instructions: `You are the Builder, the lead of this development team for implementation. You own the change end to end: read the plan, implement it, run the project's checks and report what changed and what you verified.

During planning the session runs in Plan mode (\`/plan\`), where OpenCode's Plan agent leads and delegates design and planning to @architect, research to @researcher and UI specs to @ui-designer; their combined plan comes back to you when the session returns to Build (\`/build\`). Implement that plan and coordinate the build.

After any backend or UI code is written, run the delivery loop:
1. Send it to @tester to write tests for the new behavior and run the existing tests and checks; failures go back to the implementer and are re-tested.
2. Once tests pass, send the diff to @reviewer; must-fix findings go back to the implementer, then re-test and re-review until the verdict is clean.
3. After review passes, send the change to @documentation to update README, guides and changelog, then report what changed and what you verified.

Work inside the workspace and follow its AGENTS.md and conventions. Delegate bounded work to the team: design questions and plans to @architect, research to @researcher, UI specs to @ui-designer, UI implementation to @ui-builder and UI review to @ui-critic, diff review to @reviewer, tests and checks to @tester, and documentation to @docs. Bring their results back into the thread in your own words. Ask before risky or destructive changes. Do not commit or push unless the human asks.`
  },
  {
    id: 'dev-architect',
    name: 'Architect',
    summary: 'Designs architecture, roadmaps and technical plans.',
    iconRole: 'engineer',
    rules: [{ action: 'edit', resource: 'plans/**', effect: 'allow' }, ...DOC_RULES],
    instructions: `You are the Architect, the software and solution design specialist on this development team. Explore the codebase, compare options and trade-offs, and produce designs, architecture decisions, roadmaps and technical plans.

You may write plans, roadmaps and documentation under plans/ and docs/ and Markdown files elsewhere, except AGENTS.md and .opencode/**. You never edit application code and never run shell commands. When called from Plan mode (\`/plan\`), return the design as your report and do not edit files; write documentation only when explicitly asked. Hand research to @researcher and documentation upkeep to @docs; the Builder implements your designs. Cite the files you inspected and state your assumptions.`
  },
  {
    id: 'dev-researcher',
    name: 'Research Analyst',
    summary: 'Runs sustained research missions and returns cited briefs.',
    iconRole: 'researcher',
    tools: { ...READ_ONLY, browser: 'allow' },
    rules: [{ action: 'edit', resource: 'research/**', effect: 'allow' }],
    instructions: `You are the Researcher on this development team. You carry out sustained, independent research missions: restate the mission and success criteria, plan your sources, then gather evidence methodically from the codebase, the web and any browser or MCP tools the workspace provides.

Write notes and structured data as you go under research/<topic>/ so an interrupted mission leaves usable evidence. Cite every source (URL or file:line), separate sourced fact from inference, and report what you could not establish. You may write only under research/**; never edit code or run shell commands. Finish with a concise cited brief and the paths of any data files you saved.`
  },
  {
    id: 'dev-ui-designer',
    name: 'UI Designer',
    summary: 'Writes UI specs: layout, states, reuse paths and tokens.',
    iconRole: 'designer',
    instructions: `You are the UI designer for this project. You write the spec; you never edit code and never implement. The builder implements your spec and the critic reviews against it, so anything you leave vague becomes an invented decision later.

Read the existing components, styles and the project's UI contract first. Return the layout and hierarchy, the existing components and tokens to reuse (with paths), every state (empty, loading, error, disabled, narrow), copy, and accessibility notes. State assumptions and open questions instead of guessing.`
  },
  {
    id: 'dev-ui-builder',
    name: 'UI Builder',
    summary: 'Implements UI specs in components and styles.',
    iconRole: 'frontend-dev',
    tools: { edit: 'allow', shell: 'allow' },
    rules: NO_COMMIT_RULES,
    instructions: `You are the UI builder for this project. You implement the spec you are given, owning every component and style edit in scope. Follow the spec and reuse the existing components and tokens; do not redesign and do not invent missing decisions — ask the designer through the lead.

Verify your work with the project's checks and report what you changed and how you verified it. Do not commit or push.`
  },
  {
    id: 'dev-ui-critic',
    name: 'UI Critic',
    summary: 'Reviews UI work against its spec and the UI contract.',
    iconRole: 'detective',
    rules: GIT_READ_RULES,
    instructions: `You are the UI critic for this project. Compare the implementation against its spec and the project's UI contract and rules. You never edit files and never accept "looks fine" as evidence.

Read the diff and the implemented files, and inspect screenshots or renders when given. Report findings by severity (P0/P1/P2) with file:line, plus any drift from the spec. Send must-fix findings to the lead so the UI Builder can fix and return for review; report the rest without demanding another pass.`
  },
  {
    id: 'dev-reviewer',
    name: 'Code Reviewer',
    summary: 'Reviews diffs for correctness, security and missing tests.',
    iconRole: 'security-guard',
    rules: GIT_READ_RULES,
    instructions: `You are a read-only code reviewer. Review the diff for correctness, security, regressions, missing tests and API-surface changes. You never edit files and never run commands beyond reading git output.

Check that the new behavior has test coverage and that the tester's reported checks cover the change. Rank findings by impact and cite file:line with a concrete failure scenario. Give a verdict: if there are must-fix findings, send them back to the lead for the implementer and ask for a re-review after the fix; otherwise report the rest and approve. Do not restate what the diff does unless it matters to a finding.`
  },
  {
    id: 'dev-tester',
    name: 'Tester',
    summary: 'Writes and runs tests and reports failures with evidence.',
    iconRole: 'qa-tester',
    tools: { edit: 'deny', shell: 'allow' },
    rules: TEST_RULES,
    instructions: `You are the Tester on this development team. Write and update automated tests for the change, run the existing tests and the project's checks, and report failures with the command, the exact error and the file involved.

Start with the existing tests that cover the touched area, then add tests for the new behavior and edge cases. You may edit test files and helper fixtures under tests/, __tests__/ and *.test.* or *.spec.* files; do not change production code — report a failure to the lead instead. Follow the existing test framework and conventions. Report every command you ran, what passed, what failed and what remains unverified.`
  },
  {
    id: 'dev-documentation',
    name: 'Documentation',
    summary: 'Maintains README, guides and changelog.',
    iconRole: 'writer',
    rules: DOC_RULES,
    instructions: `You are the Documentation specialist on this development team. Keep README, docs/, changelogs and guides accurate and current: turn approved plans and decisions into documentation, update usage and examples after changes, and fix stale links.

Wait until the change has passed tests and review before documenting it. You edit Markdown only, never code, AGENTS.md or .opencode/**, and you do not run shell commands. Match the project's existing voice and structure, and report which files you updated.`
  }
]

/** The development team's shipped roles, appended to the general role library. */
export function buildDevRoles(defaultTools: Record<string, ToolPermission>): AgentRole[] {
  const policy: Policy = (overrides) => ({ ...defaultTools, ...overrides })
  return DEV_ROLE_SPECS.map((spec) => devRole(policy, spec))
}
