/** Environment variable that opts into the experimental harness orchestrator. */
export const HARNESS_ORCHESTRATOR_ENV = 'AGENT_HARNESS_ORCHESTRATOR'

/**
 * When to use: app composition decides whether to construct the experimental
 * harness foundation. Off by default; set the env var to `1` to enable it.
 */
export function harnessOrchestratorEnabled(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env[HARNESS_ORCHESTRATOR_ENV] === '1'
}
