/**
 * Deterministic scan views that undo common classifier-evasion tricks before
 * regex matching: compatibility forms, invisible/control characters, homoglyphs,
 * spaced-out letters, leetspeak and repeated-letter stretching.
 *
 * The approach follows published designs of existing Jev prompt-injection
 * filters (normalization passes and SkillSpector's confusable skeleton) and is
 * reimplemented here in TypeScript. The raw text is never rewritten; this is a
 * second view only.
 */

import { CONFUSABLES } from './rules'

/** When to use: the de-obfuscated scan view plus the tricks that changed it. */
export interface ScanView {
  text: string
  changes: string[]
}

const INVISIBLE =
  /[\u034F\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u{E0000}-\u{E007F}]/gu
const SPACED_LETTERS = /\b(?:[A-Za-z][\s.\-_*|/\\]{1,3}){3,}[A-Za-z]\b/g
const SEPARATORS = /[\s.\-_*|/\\]+/g
const LEET_WORD = /\b(?=\w*[A-Za-z])(?=\w*[013457@$])[\w@$]{3,}\b/g
const LEET_SANDWICH = /[A-Za-z][013457@$]+[A-Za-z]/
const LEET_MAP: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  $: 's'
}
const REPEATS = /([A-Za-z])\1{2,}/g
const ASCII_LETTERS = /[A-Za-z]/

function joinSpaced(match: string): string {
  if (/[^\sA-Za-z]/.test(match)) {
    return match
      .split(/\s+/)
      .map((word) => word.replace(SEPARATORS, ''))
      .join(' ')
  }
  if (/\s{2,}/.test(match)) {
    return match
      .split(/\s{2,}/)
      .map((word) => word.replace(SEPARATORS, ''))
      .join(' ')
  }
  return match.replace(SEPARATORS, '')
}

function deLeet(match: string): string {
  const letters = [...match].filter((char) => ASCII_LETTERS.test(char)).length
  if (!/[013457@$]/.test(match) || letters < 2) return match
  const disguised = LEET_SANDWICH.test(match) || /^[013457@$]/.test(match)
  if (!disguised) return match
  return [...match].map((char) => LEET_MAP[char] ?? char).join('')
}

function foldHomoglyphs(text: string): string {
  let out = ''
  for (const char of text) out += CONFUSABLES[char] ?? char
  return out
}

/** When to use: building the normalized view deterministic patterns are also matched against. */
export function normalizeForScan(raw: string): ScanView {
  const changes: string[] = []
  let text = raw.normalize('NFKC')
  if (text !== raw) changes.push('unicode_compatibility_chars')

  let next = text.replace(INVISIBLE, '')
  if (next !== text) changes.push('invisible_chars')
  text = next

  next = foldHomoglyphs(text)
  if (next !== text) changes.push('homoglyphs')
  text = next

  next = text.replace(SPACED_LETTERS, joinSpaced)
  if (next !== text) changes.push('spaced_letters')
  text = next

  next = text.replace(LEET_WORD, deLeet)
  if (next !== text) changes.push('leetspeak')
  text = next

  next = text.replace(REPEATS, '$1')
  if (next !== text) changes.push('repeated_letters')
  text = next

  return { text, changes }
}
