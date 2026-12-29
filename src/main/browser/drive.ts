import type { Primitives } from '@hyperbolictonic/hypagon-browser'
import {
  detectSensitiveGate,
  driveTask,
  type DriveDecide,
  type DriveDecisionRequest,
  type DriveOptions,
  type DriveResult
} from '@hyperbolictonic/hypagon-agent'
import type { DecisionService } from '../decisions/service'
import type { DecisionGate, DecisionQuestions } from '../decisions/types'
import type { BrowserToolkit } from './bridge-tools'
import { validateDriveAnswers } from './drive-guard'
import type { BrowserScreen } from './screen'
import type { BrowserService } from './service'

/** The slice of DecisionService drive needs; tests pass a fake decideGuarded. */
export type DriveDecisionSource = Pick<DecisionService, 'decideGuarded'>

function gateFor(request: DriveDecisionRequest): DecisionGate | null {
  const gate = detectSensitiveGate(request.state, { url: request.pageUrl })
  return gate ? { kind: gate.kind, reason: gate.reason, evidence: gate.evidence } : null
}

/**
 * When to use: the guarded DriveDecide port for driveTask. It stops on a
 * sensitive gate before any model call and validates answers with the drive
 * guard, so rejected options are eliminated and retried deterministically.
 */
export function createDriveDecider(decisions: DriveDecisionSource): DriveDecide {
  return (request: DriveDecisionRequest) =>
    decisions.decideGuarded({
      state: request.state,
      questions: request.questions as DecisionQuestions,
      guard: request.guard,
      maxAttempts: request.maxAttempts,
      validate: validateDriveAnswers,
      precheck: () => gateFor(request),
      purpose: 'browser.drive'
    })
}

/** When to use: running a browser drive goal through the app's decision service. */
export function runDriveTask(
  primitives: Primitives,
  options: DriveOptions,
  decisions: DriveDecisionSource
): Promise<DriveResult> {
  return driveTask(primitives, options, createDriveDecider(decisions))
}

/**
 * When to use: app composition — adapt the live BrowserService to the bridge
 * toolkit and add browser_drive over the decision service without growing the
 * BrowserService class itself.
 */
export function createBrowserToolkit(
  service: BrowserService,
  decisions: DriveDecisionSource,
  screen?: BrowserScreen
): BrowserToolkit {
  return {
    state: () => service.state(),
    navigate: (url) => service.navigate(url),
    command: (action) => service.command(action),
    kit: () => service.kit(),
    human: service.human,
    drive: (options) => runDriveTask(service.kit().primitives, options, decisions),
    ...(screen ? { screen } : {})
  }
}
