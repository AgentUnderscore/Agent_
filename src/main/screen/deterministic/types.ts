/**
 * Types for the deterministic check library.
 *
 * A deterministic check is one small, offline rule: either a table of regex
 * patterns or a custom evaluation function over the raw and normalized text.
 * Checks are plain data objects so code or future configuration can add,
 * replace, disable or reweight them without editing the screening engine.
 */

import type { DetectorOutcome, ScreenSeverity } from '../contracts'

/** When to use: one regex pattern inside a deterministic check, with an optional weight and message. */
export interface DeterministicPattern {
  /** Case-insensitive regular expression source, compiled globally. */
  pattern: string
  /** Confidence (0..1) for matches of this pattern; defaults to the check's confidence. */
  confidence?: number
  /** Trusted static finding message for matches of this pattern; never interpolate untrusted text. */
  message?: string
}

/** When to use: one regex match returned by the shared pattern matcher or a custom check. */
export interface DeterministicMatch {
  /** Start offset in the scanned text. */
  start: number
  /** End offset in the scanned text. */
  end: number
  /** Short single-line snippet from the scanned text; kept out of compact reports. */
  excerpt: string
  /** Confidence override for this match. */
  confidence?: number
  /** Trusted static message override for this match. */
  message?: string
}

/** When to use: adjusting the pattern matcher when a custom check reuses it on decoded text. */
export interface DeterministicPatternOptions {
  /** Apply the direct-prohibition context check; default true. */
  prohibition?: boolean
}

/** When to use: the context handed to a custom deterministic check's run function. */
export interface DeterministicRunContext {
  /** Original untrusted text. */
  text: string
  /** De-obfuscated scan view of the text. */
  normalized: string
  /** True when normalization changed the text. */
  normalizedChanged: boolean
  /** Build a bounded single-line excerpt from text at a position. */
  excerptAt(text: string, start: number, length: number): string
  /** Run the shared case-insensitive regex matcher over any text. */
  matchPatterns(
    patterns: readonly (string | DeterministicPattern)[],
    text: string,
    options?: DeterministicPatternOptions
  ): DeterministicMatch[]
}

/** When to use: metadata shared by pattern and custom deterministic checks. */
export interface DeterministicCheckBase {
  /** Stable check id; findings and settings use it as the rule id. */
  id: string
  /** Short category shown in findings and reports. */
  category: string
  /** Trusted one-line description for docs and the settings catalog. */
  description: string
  /** Trusted static finding message; never interpolate untrusted text. */
  message: string
  /** Default confidence (0..1) when a match does not override it. */
  confidence: number
  /** Severity override; absent derives low/medium/high from confidence. */
  severity?: ScreenSeverity
  /** Also scan the normalized view; default true. */
  scanNormalized?: boolean
  /** Suppress matches directly governed by a "do not / never" rule; default true. */
  respectsProhibition?: boolean
}

/** When to use: defining a deterministic check as a table of regex patterns. */
export interface PatternCheckSpec extends DeterministicCheckBase {
  patterns: readonly (string | DeterministicPattern)[]
  run?: never
}

/** When to use: defining a deterministic check with its own evaluation function. */
export interface CustomCheckSpec extends DeterministicCheckBase {
  run: (context: DeterministicRunContext) => DeterministicMatch[]
  patterns?: never
}

/** When to use: defining one deterministic check in the screen's check library. */
export type DeterministicCheck = PatternCheckSpec | CustomCheckSpec

/** When to use: overriding one deterministic check from code or configuration. */
export interface DeterministicCheckOverride {
  /** Set false to disable the check; true leaves it enabled. */
  enabled?: boolean
  /** Confidence applied to every finding from this check. */
  confidence?: number
  /** Severity applied to every finding from this check. */
  severity?: ScreenSeverity
}

/** When to use: adding, replacing, disabling or reweighting checks in a library. */
export interface DeterministicLibraryConfig {
  /** Extra checks appended after builtins; a check with an existing id replaces that builtin. */
  checks?: readonly DeterministicCheck[]
  /** Check ids turned off entirely. */
  disabled?: readonly string[]
  /** Per-check overrides keyed by check id; `enabled: false` also disables the check. */
  overrides?: Readonly<Record<string, DeterministicCheckOverride>>
}

/** When to use: listing one check in the catalog shown to settings or documentation. */
export interface DeterministicCheckInfo {
  id: string
  category: string
  description: string
  confidence: number
  enabled: boolean
  /** `builtin` for checks that ship with the app, `custom` for supplied checks. */
  source: 'builtin' | 'custom'
  /** `pattern` for regex-table checks, `custom` for function checks. */
  kind: 'pattern' | 'custom'
  /** Number of regex patterns for pattern checks. */
  patternCount?: number
}

/** When to use: running the library over text while skipping runtime-disabled check ids. */
export interface DeterministicRunOptions {
  /** Check ids to skip for this run, such as the user's disabled checks in settings. */
  disabled?: readonly string[]
}

/** When to use: the resolved deterministic check library the screen service and settings read from. */
export interface DeterministicCheckLibrary {
  /** Effective enabled checks in evaluation order. */
  readonly checks: readonly DeterministicCheck[]
  /** Every check including disabled ones, for settings and docs. */
  readonly catalog: readonly DeterministicCheckInfo[]
  /** Enabled check ids after applying a runtime disabled list. */
  activeIds(disabled?: readonly string[]): string[]
  /** Evaluate all active checks against one untrusted text. */
  run(text: string, options?: DeterministicRunOptions): DetectorOutcome
}
