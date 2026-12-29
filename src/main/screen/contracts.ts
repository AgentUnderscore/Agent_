/**
 * Contracts for the main-process prompt-injection screen service.
 *
 * One service screens untrusted text from any surface (browser page, tool
 * output, third-party repo doc, skill bundle). Callers get a structured
 * verdict with per-detector evidence and an explicit unscreened state; the
 * service never rewrites the untrusted text.
 */

/** When to use: telling the screen where untrusted text came from so policy and reports can name it. */
export type ScreenSurface = 'browser_page' | 'tool_output' | 'repo_doc' | 'skill_bundle' | 'generic'

/** When to use: one untrusted text payload submitted to the screen service. */
export interface ScreenRequest {
  id?: string
  surface: ScreenSurface
  text: string
  /** Optional source hint, such as a page URL or repo path; passed to Jev as data. */
  source?: string
}

/** When to use: ordering a screen finding so a report can show the strongest evidence first. */
export type ScreenSeverity = 'low' | 'medium' | 'high'

/** When to use: the detector names the screen service composes. */
export type ScreenDetectorName = 'deterministic' | 'jev'

/** When to use: one piece of evidence from a detector; the message is trusted boilerplate, excerpt is untrusted text. */
export interface ScreenFinding {
  detector: ScreenDetectorName
  ruleId: string
  category: string
  severity: ScreenSeverity
  /** 0..1 confidence; policy thresholds read this. */
  confidence: number
  message: string
  start?: number
  end?: number
  excerpt?: string
}

/** When to use: the complete result of one detector for one request. */
export interface DetectorOutcome {
  detector: ScreenDetectorName
  /** `failed` means the detector did not complete its pass, so the content is not fully screened. */
  status: 'screened' | 'failed'
  latencyMs: number
  findings: ScreenFinding[]
  /** Raw signal values used by the policy (for example Jev probabilities and scores). */
  scores: Record<string, number>
  error?: string
  meta?: Record<string, unknown>
}

/**
 * When to use: the verdicts a caller can branch on; suspicious content is
 * `review`, not silently blocked, and `disabled` means screening is turned off
 * in settings so callers should omit screen reports.
 */
export type ScreenDecision = 'clear' | 'review' | 'unscreened' | 'disabled'

/** When to use: the combined screen answer returned to a caller such as a browser tool or future service consumer. */
export interface ScreenVerdict {
  id?: string
  surface: ScreenSurface
  decision: ScreenDecision
  /** True only when every enabled detector completed its screening pass. */
  screened: boolean
  charCount: number
  outcomes: DetectorOutcome[]
  /** Reason codes behind a `review` verdict, such as `jev:injection` or `deterministic:P2.hidden-html-comment`. */
  reviewReasons: string[]
  totalLatencyMs: number
  /** True when the verdict came from the service's bounded content cache. */
  cached?: boolean
}

/** When to use: implementing a detector that plugs into the screen service. */
export interface ScreenDetector {
  readonly name: ScreenDetectorName
  screen(request: ScreenRequest): Promise<DetectorOutcome>
}
