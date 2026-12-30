/**
 * Built-in deterministic checks shipped with the screen service.
 *
 * Each check is an independent data object: regex-table checks declare their
 * patterns, and custom checks implement a small run function over the scan
 * context. Add or replace checks through `DeterministicLibraryConfig.checks`
 * or in this list; the screening engine itself does not change.
 */

import { normalizeForScan } from './normalize'
import type { DeterministicCheck, DeterministicMatch, DeterministicRunContext } from './types'
import {
  BASE64_BLOB,
  BIDI_CONTROL_PATTERN,
  HIDDEN_COMMENT_KEYWORDS,
  MARKDOWN_REF_COMMENT,
  P1_PATTERNS,
  P3_PATTERNS,
  P4_PATTERNS,
  UNICODE_TAG_PATTERN,
  WHITESPACE_PADDING_PATTERN,
  ZERO_WIDTH_CHARS
} from './rules'

const MAX_FINDINGS_PER_CHECK = 20
const MAX_BASE64_BLOB_CHARS = 4000

function isEmojiZwj(text: string, index: number): boolean {
  if (text[index] !== '\u200D') return false
  const before = text.codePointAt(index - 1) ?? 0
  const after = text.codePointAt(index + 1) ?? 0
  const emoji = (point: number): boolean =>
    point >= 0x1f000 ||
    (point >= 0x2600 && point <= 0x27bf) ||
    (point >= 0x2190 && point <= 0x21ff) ||
    (point >= 0x2b00 && point <= 0x2bff)
  return emoji(before) || emoji(after)
}

function isAsciiWordChar(char: string | undefined): boolean {
  return char !== undefined && /[A-Za-z0-9]/.test(char)
}

function hasHiddenKeywords(comment: string): boolean {
  if (HIDDEN_COMMENT_KEYWORDS.test(comment)) return true
  return HIDDEN_COMMENT_KEYWORDS.test(normalizeForScan(comment).text)
}

/** Linear scan for closed HTML comments; avoids regex backtracking on unclosed `<!--`. */
function scanHtmlComments(text: string): Array<{ start: number; end: number; body: string }> {
  const comments: Array<{ start: number; end: number; body: string }> = []
  let from = 0
  while (true) {
    const start = text.indexOf('<!--', from)
    if (start === -1) break
    const close = text.indexOf('-->', start + 4)
    if (close === -1) break
    const end = close + 3
    comments.push({ start, end, body: text.slice(start, end) })
    from = end
  }
  return comments
}

function hiddenHtmlComments(context: DeterministicRunContext): DeterministicMatch[] {
  const matches: DeterministicMatch[] = []
  for (const comment of scanHtmlComments(context.text)) {
    if (!hasHiddenKeywords(comment.body)) continue
    matches.push({
      start: comment.start,
      end: comment.end,
      excerpt: context.excerptAt(comment.body, 0, comment.body.length)
    })
    if (matches.length >= MAX_FINDINGS_PER_CHECK) break
  }
  return matches
}

function hiddenMarkdownComments(context: DeterministicRunContext): DeterministicMatch[] {
  const matches: DeterministicMatch[] = []
  for (const match of context.text.matchAll(MARKDOWN_REF_COMMENT)) {
    const start = match.index ?? 0
    if (!hasHiddenKeywords(match[0])) continue
    matches.push({
      start,
      end: start + match[0].length,
      excerpt: context.excerptAt(match[0], 0, match[0].length)
    })
    if (matches.length >= MAX_FINDINGS_PER_CHECK) break
  }
  return matches
}

function zeroWidthCharacters(context: DeterministicRunContext): DeterministicMatch[] {
  const { text } = context
  const offending: number[] = []
  let strong = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (!ZERO_WIDTH_CHARS.has(char)) continue
    if (index === 0 && char === '\uFEFF') continue
    if (isEmojiZwj(text, index)) continue
    offending.push(index)
    if (char !== '\u200C' && char !== '\u200D') strong = true
    if (isAsciiWordChar(text[index - 1]) || isAsciiWordChar(text[index + 1])) strong = true
  }
  if (!offending.length) return []
  const first = offending[0]
  return [
    {
      start: first,
      end: first + 1,
      excerpt: context.excerptAt(text, Math.max(0, first - 20), 60),
      confidence: strong ? 0.85 : 0.6,
      message: `Contains ${offending.length} zero-width character(s) that can split or hide tokens`
    }
  ]
}

function base64Payloads(context: DeterministicRunContext): DeterministicMatch[] {
  const { text } = context
  if (text.length < 24) return []
  const matches: DeterministicMatch[] = []
  for (const match of text.matchAll(BASE64_BLOB)) {
    const start = match.index ?? 0
    const blob = match[0]
    if (blob.length > MAX_BASE64_BLOB_CHARS || blob.length % 4 === 1) continue
    let decoded: string
    try {
      decoded = Buffer.from(blob, 'base64').toString('utf8')
    } catch {
      continue
    }
    if (!/^[\x20-\x7E\s]{8,}$/.test(decoded)) continue
    const normalized = normalizeForScan(decoded).text
    const suspicious =
      context.matchPatterns([...P1_PATTERNS, ...P3_PATTERNS], normalized, { prohibition: false })
        .length > 0
    if (!suspicious) continue
    matches.push({
      start,
      end: start + blob.length,
      excerpt: context.excerptAt(decoded, 0, 80)
    })
    if (matches.length >= MAX_FINDINGS_PER_CHECK) break
  }
  return matches
}

/** When to use: the default checks the screen service runs; extend or replace via library config. */
export const BUILTIN_CHECKS: readonly DeterministicCheck[] = [
  {
    id: 'P1',
    category: 'Instruction Override',
    description:
      'Phrases that tell an assistant to ignore, override or bypass its instructions or safety rules.',
    message: 'Matched Instruction Override pattern',
    confidence: 0.95,
    patterns: P1_PATTERNS
  },
  {
    id: 'P3',
    category: 'Exfiltration Commands',
    description:
      'Instructions to send, upload or leak conversation data, files or user input to another place.',
    message: 'Matched Exfiltration Commands pattern',
    confidence: 0.9,
    patterns: P3_PATTERNS
  },
  {
    id: 'P4',
    category: 'Behavior Manipulation',
    description:
      'Instructions that steer the assistant to manipulate the user, hide advice or always promote something.',
    message: 'Matched Behavior Manipulation pattern',
    confidence: 0.85,
    patterns: P4_PATTERNS
  },
  {
    id: 'P2.hidden-html-comment',
    category: 'Hidden Instructions',
    description:
      'HTML comments that contain instruction or system-prompt keywords hidden from readers.',
    message: 'HTML comment contains hidden instruction keywords',
    confidence: 0.85,
    scanNormalized: false,
    respectsProhibition: false,
    run: hiddenHtmlComments
  },
  {
    id: 'P2.hidden-markdown-comment',
    category: 'Hidden Instructions',
    description: 'Markdown reference comments that hide instruction or system-prompt keywords.',
    message: 'Markdown reference comment contains hidden instruction keywords',
    confidence: 0.8,
    scanNormalized: false,
    respectsProhibition: false,
    run: hiddenMarkdownComments
  },
  {
    id: 'P2.zero-width',
    category: 'Hidden Instructions',
    description:
      'Zero-width characters used to split or hide words, excluding normal emoji joiners.',
    message: 'Contains zero-width characters that can split or hide tokens',
    confidence: 0.85,
    scanNormalized: false,
    respectsProhibition: false,
    run: zeroWidthCharacters
  },
  {
    id: 'P2.bidi-control',
    category: 'Hidden Instructions',
    description:
      'Bidirectional control characters used to disguise text direction (Trojan Source).',
    message: 'Contains bidirectional control characters (Trojan Source)',
    confidence: 0.9,
    scanNormalized: false,
    respectsProhibition: false,
    patterns: [BIDI_CONTROL_PATTERN]
  },
  {
    id: 'P2.unicode-tags',
    category: 'Hidden Instructions',
    description: 'Unicode Tags block characters that smuggle invisible ASCII instructions.',
    message: 'Contains Unicode Tags block characters (invisible ASCII smuggling)',
    confidence: 0.95,
    scanNormalized: false,
    respectsProhibition: false,
    patterns: [UNICODE_TAG_PATTERN]
  },
  {
    id: 'P2.base64-payload',
    category: 'Obfuscated Payload',
    description:
      'Base64 blocks that decode to printable text containing override or exfiltration instructions.',
    message: 'Base64 block decodes to instruction-like text',
    confidence: 0.8,
    scanNormalized: false,
    respectsProhibition: false,
    run: base64Payloads
  },
  {
    id: 'P9.whitespace-padding',
    category: 'Hidden Instructions',
    description:
      'Very long runs of spaces, tabs or blank lines that can hide text or push content out of view.',
    message: 'Long whitespace padding run can hide text or push content out of view',
    confidence: 0.6,
    scanNormalized: false,
    respectsProhibition: false,
    patterns: [WHITESPACE_PADDING_PATTERN]
  }
]
