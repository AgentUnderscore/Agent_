/** Capability or action risk class independent of any domain. */
export type RiskClass = 'read' | 'draft' | 'mutate' | 'spend' | 'destructive'

/** A tool or connector grant declared by a room profile. */
export interface ToolGrant {
  /** Tool or connector id, such as `terminal`, `browser`, or `system.inspect`. */
  id: string
  /** Capability scopes granted, such as `fs.read`, `external.publish`, or `host.mutate`. */
  scopes: string[]
  /** Highest risk class the grant may perform; defaults to `read`. */
  maxRisk?: RiskClass
  /** Optional numeric limits for the grant, such as max calls, bytes, or spend. */
  limits?: Record<string, number>
}

/** How a room's working files are provided. */
export type WorkspaceProviderKind =
  'shared' | 'isolated' | 'worktree' | 'none' | 'clone' | 'container' | 'remote'

/** Where a workspace's initial working set comes from. */
export type WorkspaceSeed = 'empty' | 'template' | 'project' | 'repo'

/** Where a workspace is located relative to the durable project folder. */
export type WorkspaceLocation = 'project-local' | 'app-managed' | 'remote'

/** Declarative workspace policy carried by a room profile and snapshotted per room. */
export interface WorkspacePolicy {
  /** Workspace backend or intent. `none` means artifact-only collaboration. */
  provider: WorkspaceProviderKind
  /** Give each participant or task its own workspace instead of one shared one. */
  perParticipant?: boolean
  /** Where the workspace contents are seeded from. */
  seed?: WorkspaceSeed
  /** Whether agents may write to the workspace. */
  readOnly?: boolean
  /** Where the workspace lives; the project folder remains the canonical store. */
  location?: WorkspaceLocation
  /** Git ref to branch worktree/clone workspaces from; defaults to project HEAD. */
  baseRef?: string
}

/** Maps generic risk classes to approval requirements. */
export interface ApprovalPolicy {
  /** Risk classes that require explicit approval before acting. */
  requireFor: RiskClass[]
  /** Risk classes that may proceed without an extra approval step. */
  autoApprove?: RiskClass[]
  /** Handles allowed to approve; omitted means the room owner/host. */
  approvers?: string[]
}

/** Resource, spend, and duration limits applied to room work. */
export interface BudgetPolicy {
  /** Maximum model cost per task, when set. */
  maxCost?: number
  /** Maximum tokens per task, when set. */
  maxTokens?: number
  /** Maximum model steps per task, when set. */
  maxSteps?: number
  /** Maximum task duration in milliseconds, when set. */
  maxDurationMs?: number
  /** Domain-neutral numeric limits such as maxPublish or maxBytes. */
  limits?: Record<string, number>
}

/** Declarative room template/preset. Domain concepts stay in presets, not core code. */
export interface RoomProfile {
  id: string
  name: string
  description?: string
  /** Standing instructions copied into new rooms using this profile. */
  instructions?: string
  workspace: WorkspacePolicy
  tools?: ToolGrant[]
  approvals?: ApprovalPolicy
  budgets?: BudgetPolicy
  /** Optional artifact kind labels a room profile expects. */
  artifactKinds?: string[]
}

/** Policy snapshot captured on a room at creation so later preset edits do not change it. */
export interface RoomProfileSnapshot {
  profileId: string
  profileName: string
  instructions?: string
  workspace: WorkspacePolicy
  tools: ToolGrant[]
  approvals: ApprovalPolicy
  budgets: BudgetPolicy
  artifactKinds?: string[]
}
