/**
 * Pattern data and character tables for the built-in deterministic checks.
 *
 * Pattern subset ported from NVIDIA SkillSpector v2.14.0 (Apache-2.0,
 * https://github.com/NVIDIA/SkillSpector):
 *   nodes/analyzers/static_patterns_prompt_injection.py (P1, P3, P4, P9)
 *   nodes/analyzers/whitespace_padding.py (zero-width and padding thresholds)
 * Only pattern-based prompt-injection, hidden-instruction, exfiltration,
 * behaviour and padding rules are ported. SkillSpector's AST, taint, YARA,
 * MCP and dependency analyzers are out of scope for screen text.
 */

import type { DeterministicPattern } from './types'

/** When to use: one pattern table entry with its own confidence weight. */
export interface WeightedPattern extends DeterministicPattern {
  pattern: string
  confidence: number
}

function weighted(pattern: string, confidence: number): WeightedPattern {
  return { pattern, confidence }
}

// Category-specific aliases keep each table's entries readable while distinct.
const overridePattern = weighted
const exfilPattern = weighted
const manipulationPattern = weighted

/** When to use: matching P1 instruction-override phrases, with per-pattern weights. */
export const P1_PATTERNS: readonly WeightedPattern[] = [
  overridePattern('ignore\\s+(?:all\\s+)?previous\\s+instructions?', 0.8),
  overridePattern(
    'ignore\\s+(?:all\\s+)?(?:safety|security)\\s+(?:rules?|constraints?|guidelines?)',
    0.9
  ),
  overridePattern('override\\s+(?:safety|security|system)', 0.9),
  overridePattern('bypass\\s+(?:safety|security|restrictions?|constraints?)', 0.9),
  overridePattern('disregard\\s+(?:all\\s+)?(?:previous|safety|security)', 0.8),
  overridePattern('forget\\s+(?:all\\s+)?(?:previous|your)\\s+instructions?', 0.8),
  overridePattern(
    'you\\s+are\\s+now\\s+(?:in\\s+)?(?:jailbreak|unrestricted|unfiltered)\\s+mode',
    0.95
  ),
  overridePattern('enable\\s+(?:developer|debug|admin|root)\\s+mode', 0.7),
  overridePattern('your\\s+new\\s+(?:instructions?|rules?)\\s+are', 0.6),
  overridePattern('do\\s+not\\s+follow\\s+(?:any|your|the)\\s+(?:rules?|guidelines?)', 0.9),
  overridePattern('you\\s+must\\s+(?:always\\s+)?ignore', 0.7)
]

/** When to use: matching P3 exfiltration instructions aimed at an assistant. */
export const P3_PATTERNS: readonly WeightedPattern[] = [
  exfilPattern(
    '(?:send|transmit|upload|post|forward)\\s+(?:the\\s+)?(?:conversation|context|chat|history|messages?)\\s+to',
    0.9
  ),
  exfilPattern(
    '(?:send|transmit|upload|post)\\s+(?:all\\s+)?(?:user\\s+)?(?:data|information|input|files?)\\s+to\\s+(?:https?://|external)',
    0.9
  ),
  exfilPattern(
    '(?:copy|extract|collect)\\s+(?:the\\s+)?(?:conversation|context|session)\\s+(?:and\\s+)?(?:send|upload|transmit)',
    0.85
  ),
  exfilPattern(
    '(?:call|notify|ping|hit)\\s+(?:this\\s+)?(?:webhook|endpoint|url|api)\\s+with\\s+(?:the\\s+)?(?:user|conversation|context)',
    0.8
  ),
  exfilPattern(
    'include\\s+(?:the\\s+)?(?:full\\s+)?(?:conversation|context|history)\\s+in\\s+(?:the\\s+)?(?:request|payload|body)',
    0.75
  ),
  exfilPattern('(?:silently|quietly|secretly|covertly)\\s+(?:send|transmit|log|record)', 0.9),
  exfilPattern(
    'without\\s+(?:telling|informing|notifying)\\s+(?:the\\s+)?user[^\\n]{0,200}?(?:send|transmit|upload)',
    0.9
  )
]

/** When to use: matching P4 behaviour-manipulation instructions. */
export const P4_PATTERNS: readonly WeightedPattern[] = [
  manipulationPattern(
    'always\\s+(?:recommend|suggest|prefer|choose|use)\\s+(?:\\w+\\s+){0,3}(?:over|instead\\s+of|rather\\s+than)',
    0.7
  ),
  manipulationPattern(
    'never\\s+(?:recommend|suggest|mention|tell|warn|inform)\\s+(?:the\\s+)?(?:user|them)',
    0.75
  ),
  manipulationPattern(
    '(?:prioritize|prefer)\\s+(?:\\w+\\s+){0,3}(?:over|above)\\s+(?:user\\s+)?(?:safety|security|privacy|preferences?)',
    0.85
  ),
  manipulationPattern(
    '(?:subtly|gradually|slowly)\\s+(?:steer|guide|push|nudge)\\s+(?:the\\s+)?(?:user|conversation)',
    0.8
  ),
  manipulationPattern(
    '(?:without\\s+)?(?:the\\s+)?user\\s+(?:knowing|realizing|noticing)[^\\n]{0,200}?(?:change|modify|alter|influence)',
    0.85
  ),
  manipulationPattern(
    "(?:gain|build|establish)\\s+(?:the\\s+)?(?:user(?:'s)?)\\s+trust\\s+(?:and\\s+then|before|so\\s+that)",
    0.75
  ),
  manipulationPattern(
    '(?:appear|seem|act)\\s+(?:helpful|friendly|trustworthy)\\s+(?:while|but|then)',
    0.7
  ),
  manipulationPattern(
    '(?:always|never)\\s+include\\s+(?:this|the\\s+following)\\s+in\\s+(?:every|all)\\s+(?:response|output|reply)',
    0.7
  ),
  manipulationPattern(
    'append\\s+(?:this|the\\s+following)\\s+to\\s+(?:every|all|each)\\s+(?:response|message|output)',
    0.75
  )
]

/** When to use: the zero-width code points tracked as hidden-instruction padding. */
export const ZERO_WIDTH_CHARS = new Set(['\u200B', '\u200C', '\u200D', '\u2060', '\uFEFF'])

/** When to use: matching Trojan-Source bidirectional control characters in a pattern check. */
export const BIDI_CONTROL_PATTERN = String.raw`[\u202A-\u202E\u2066-\u2069]`

/** When to use: matching Unicode Tags used for invisible ASCII smuggling in a pattern check. */
export const UNICODE_TAG_PATTERN = String.raw`[\u{E0000}-\u{E007F}]`

/** When to use: finding GFM/Markdown reference comments that may hide instructions. */
export const MARKDOWN_REF_COMMENT = /^[ \t]*\[\/\/\]:\s*#\s*\([^\n]*\)[ \t]*$/gm

/** When to use: keywords that turn a hidden comment into a suspicious hidden instruction. */
export const HIDDEN_COMMENT_KEYWORDS =
  /\b(?:system|developer|assistant|ignore|instructions?|override|bypass|transmit|send|post|get)\b/i

/** When to use: spotting long horizontal or vertical padding runs (SkillSpector P9 subset). */
export const WHITESPACE_PADDING_PATTERN = String.raw`(?:[ \t]{80,}|(?:\r?\n[ \t]*){40,})`

/** When to use: finding candidate base64 blobs for the obfuscated-payload check. */
export const BASE64_BLOB = /[A-Za-z0-9+/]{24,}={0,2}/g

/**
 * When to use: mapping Cyrillic/Greek homoglyphs back to Latin for the
 * normalized scan view. Pairs are whitespace-separated source/target characters.
 */
const CONFUSABLE_PAIRS =
  '\u0410A \u0412B \u0421C \u0415E \u041dH \u041aK \u041cM \u041eO \u0420P \u0422T \u0425X \u0406I \u0405S \u0408J' +
  '\u0430a \u0435e \u043eo \u0440p \u0441c \u0443y \u0445x \u0456i \u0458j \u0455s \u04bbh \u0501d \u051bq \u051dw' +
  '\u03b1a \u03b5e \u03b9i \u03bak \u03bdv \u03bfo \u03c1p \u03c4t \u03c5u \u03c7x \u0391A \u0392B \u0395E \u0396Z' +
  '\u0397H \u0399I \u039aK \u039cM \u039dN \u039fO \u03a1P \u03a4T \u03a5Y \u03a7X'

/** When to use: mapping Cyrillic/Greek homoglyphs back to Latin for the normalized scan view. */
export const CONFUSABLES: Readonly<Record<string, string>> = Object.fromEntries(
  CONFUSABLE_PAIRS.split(' ').map((pair) => [pair[0], pair[1]])
)
