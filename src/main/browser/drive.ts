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

/** Internal signal for a drive step refused because the user took over the browser. */
class BrowserTakenOverError extends Error {}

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

/**
 * Wrap the live primitives so every drive step checks the explicit takeover
 * flag before touching the page. A mid-step act failure still stops the loop.
 */
function controlledPrimitives(primitives: Primitives, takenOver?: () => boolean): Primitives {
  if (!takenOver) return primitives
  return new Proxy(primitives, {
    get(target, property) {
      const value = Reflect.get(target, property, target)
      if (typeof value !== 'function') return value
      return (...args: unknown[]) => {
        if (takenOver()) throw new BrowserTakenOverError('The user took over the browser.')
        return (value as (...inputs: unknown[]) => unknown).apply(target, args)
      }
    }
  })
}

function takenOverResult(goal: string, startedAt: number): DriveResult {
  return {
    status: 'blocked',
    goal,
    steps: [],
    message:
      'The user took over the Browser panel, so drive stopped. Wait until they hand control back, then re-observe before continuing.',
    durationMs: Math.max(0, Date.now() - startedAt)
  }
}

/**
 * When to use: running a browser drive goal through the app's decision service;
 * an explicit user takeover stops the loop with a blocked result.
 */
export async function runDriveTask(
  primitives: Primitives,
  options: DriveOptions,
  decisions: DriveDecisionSource,
  takenOver?: () => boolean
): Promise<DriveResult> {
  if (takenOver?.()) return takenOverResult(options.goal, Date.now())
  const startedAt = Date.now()
  const decide = createDriveDecider(decisions)
  const guardedDecide: DriveDecide = (request) => {
    if (takenOver?.()) throw new BrowserTakenOverError('The user took over the browser.')
    return decide(request)
  }
  try {
    const result = await driveTask(
      controlledPrimitives(primitives, takenOver),
      options,
      guardedDecide
    )
    if (takenOver?.()) return takenOverResult(options.goal, startedAt)
    return result
  } catch (error) {
    if (error instanceof BrowserTakenOverError || takenOver?.()) {
      return takenOverResult(options.goal, startedAt)
    }
    throw error
  }
}

/**
 * When to use: app composition — adapt one BrowserService session to the bridge
 * toolkit and add browser_drive over the decision service without growing the
 * BrowserSession class itself.
 */
export function createBrowserToolkit(
  service: BrowserService,
  sessionID: string | undefined,
  decisions: DriveDecisionSource,
  screen: BrowserScreen
): BrowserToolkit {
  const session = service.session(sessionID)
  return {
    state: () => session.state(),
    navigate: (url) => session.navigate(url),
    command: (action) => session.command(action),
    kit: () => session.kit(),
    human: session.human,
    drive: (options) =>
      runDriveTask(session.kit().primitives, options, decisions, () => {
        return session.state().control === 'user'
      }),
    screen,
    withActivity: (restore, task) => session.withActivity(restore, task)
  }
}
