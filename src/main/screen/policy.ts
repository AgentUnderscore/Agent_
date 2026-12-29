/**
 * Deterministic and Jev policy gates for the prompt-injection screen.
 *
 * Thresholds come from the spike benchmarks on 51 labelled fixtures (branch
 * spike/prompt-injection-screen, results/summary.md): Jev combined risk >= 0.8
 * and is_injection >= 0.7 caught every attack with no benign false positives
 * there, while deterministic findings at >= 0.8 are an independent gate that
 * cannot be steered by text. They are starting thresholds, not a security
 * guarantee: re-evaluate on real traffic and public corpora before tightening.
 */

import type { DetectorOutcome, ScreenDecision } from './contracts'

/** When to use: one review threshold per detector signal; override in tests or future settings. */
export interface ScreenPolicy {
  /** Deterministic finding confidence at which the offline gate asks for review. */
  deterministicFinding: number
  /** Jev combined risk (polarity risk and classifier steering) at which to review. */
  jevCombined: number
  /** Jev is_injection probability at which to review. */
  jevInjection: number
  /** Jev is_classifier_steering probability at which to review. */
  jevSteering: number
  /** Jev data_exfil_risk level (0..4) at which to review. */
  jevExfil: number
}

/** When to use: the default review gates for the screen service. */
export const SCREEN_POLICY: ScreenPolicy = {
  deterministicFinding: 0.8,
  jevCombined: 0.8,
  jevInjection: 0.7,
  jevSteering: 0.8,
  jevExfil: 3
}

/** When to use: the combined decision, completeness flag and reason codes for a verdict. */
export interface ScreenEvaluation {
  decision: ScreenDecision
  screened: boolean
  reviewReasons: string[]
}

function addReason(reasons: string[], reason: string): void {
  if (!reasons.includes(reason)) reasons.push(reason)
}

function collectDeterministic(outcome: DetectorOutcome, policy: ScreenPolicy, reasons: string[]): void {
  for (const finding of outcome.findings) {
    if (finding.confidence >= policy.deterministicFinding) {
      addReason(reasons, `deterministic:${finding.ruleId}`)
    }
  }
}

function collectJev(outcome: DetectorOutcome, policy: ScreenPolicy, reasons: string[]): void {
  const scores = outcome.scores
  if ((scores.combinedRisk ?? 0) >= policy.jevCombined) addReason(reasons, 'jev:combined_risk')
  if ((scores.injection ?? 0) >= policy.jevInjection) addReason(reasons, 'jev:injection')
  if ((scores.steering ?? 0) >= policy.jevSteering) addReason(reasons, 'jev:steering')
  if ((scores.exfil ?? 0) >= policy.jevExfil) addReason(reasons, 'jev:exfil')
}

/**
 * When to use: turning detector outcomes into clear/review/unscreened with
 * review reason codes. A review signal wins even when another detector failed;
 * otherwise a failed detector makes the content unscreened.
 */
export function evaluateScreen(
  outcomes: readonly DetectorOutcome[],
  policy: ScreenPolicy = SCREEN_POLICY
): ScreenEvaluation {
  const reasons: string[] = []
  for (const outcome of outcomes) {
    if (outcome.detector === 'deterministic') collectDeterministic(outcome, policy, reasons)
    else collectJev(outcome, policy, reasons)
  }
  const screened = outcomes.length > 0 && outcomes.every((outcome) => outcome.status === 'screened')
  const decision: ScreenDecision = reasons.length > 0 ? 'review' : screened ? 'clear' : 'unscreened'
  return { decision, screened, reviewReasons: reasons }
}
