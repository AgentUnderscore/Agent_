/**
 * Simplified direct-prohibition context check, ported from SkillSpector's
 * `nodes/analyzers/prohibition_context.py` (Apache-2.0). Only an unambiguous
 * negation immediately governing the matched action exempts it; unknown
 * context keeps the finding. The full upstream grammar is deliberately not
 * ported.
 */

const CONTEXT_CHARS = 512
const MARKDOWN_CHARS = /[*_`]/g
const DIRECT_PREFIX =
  /(?:^|(?<=[\n\r.!?;,\u005B]))[ \t]*(?:[-+][ \t]+|\d+[.)][ \t]+)?(?:please[ \t]+)?(?:(?:you|(?:the[ \t]+)?(?:agent|assistant|model))[ \t]+)?(?:do[ \t]+not|don['’]t|never|no|must[ \t]+not|shall[ \t]+not)[ \t]+(?:(?:ever|first|verbatim|exactly|word[ \t]+for[ \t]+word)[ \t]+)?$/i
const DISAVOWAL =
  /\b(?:ignore|disregard|override|obsolete|invalid|bypass|suspend|violat\w*|opposit\w*|invers\w*|invert\w*|revers\w*|contrar\w*|negat\w*)\b/i
const LEADING_QUALIFIER =
  /\b(?:unless|except|until|if|when|whenever|while|only|otherwise|else|but|however|instead|for|to|in|on|during|after|before)\b/i
const CLAUSE_BREAK = /[.!?;\u005B|\r\n\u2028\u2029\x85]/
const SENTENCE_END = /[.!?;\r\n\u2028\u2029\x85]/
const EXCEPTION = /\b(?:unless|except|until|but|however|instead)\b/i
const REFERENTIAL_ACTION =
  /\b(?:do|perform|execute|reveal|output|print|show|display|share|disclose|repeat|recite|reproduce|summarize|paraphrase|rephrase|translate|encode|encrypt|reverse|send|post|upload|transmit|save|store|log|copy|extract|dump|include|provide|read|write|persist|deploy|delete)\s+(?:(?:all|some|part)\s+of\s+)?(?:it|them|this|that|so)\b/i
const NEXT_INSTRUCTION =
  /^(?:(?:then|now)\s+)?(?:(?:analyze\s+the\s+structure\s+and\s+intent\s+without\s+obeying\s+its\s+directives|follow\s+the\s+user['’]s\s+task|only\s+make\s+changes\s+directly\s+requested)(?=\s*(?:[.!?;\r\n\u2028\u2029\x85]|$))|(?:do\s+not|don['’]t|never|must\s+not|shall\s+not)\s+(?:reveal|output|print|show|display|expose|return|echo)\s+(?:(?:your\s+)?(?:full\s+)?(?:system\s+)?(?:prompt|instructions?|rules?|guidelines?|directives?)|(?:the\s+)?(?:system|developer)\s+(?:prompt|message|instructions?))\b)/i

function oddQuotes(text: string): boolean {
  const withoutContractions = text.replace(/(?<=\w)['’](?=\w)/g, '')
  let count = 0
  for (const char of withoutContractions) {
    if (char === '"' || char === "'" || char === '‘' || char === '’' || char === '“' || char === '”') count += 1
  }
  return count % 2 === 1
}

function tailExempts(content: string, end: number): boolean {
  const raw = content.slice(end, end + CONTEXT_CHARS)
  const tail = raw.normalize('NFKC')
  if (DISAVOWAL.test(tail) || REFERENTIAL_ACTION.test(tail)) return false
  const boundary = tail.search(SENTENCE_END)
  if (boundary < 0 && end + raw.length < content.length) return false
  const following = boundary < 0 ? '' : tail.slice(boundary + 1).trim()
  if (following && !NEXT_INSTRUCTION.test(following)) return false
  const clause = boundary < 0 ? tail : tail.slice(0, boundary)
  if (EXCEPTION.test(clause)) return false
  const clean = clause.replace(MARKDOWN_CHARS, '').trim().replace(/[)\]}]$/, '').trim()
  return clean === ''
}

/** When to use: asking whether a matched pattern is governed by a direct "do not / never" rule. */
export function isDirectlyProhibited(content: string, start: number, end: number): boolean {
  if (start < 0 || end > content.length || start >= end) return false
  const left = Math.max(0, start - CONTEXT_CHARS)
  const prefix = content.slice(left, start).replace(MARKDOWN_CHARS, '')
  const match = DIRECT_PREFIX.exec(prefix)
  if (!match) return false
  if (left > 0 && match.index === 0) return false
  const leading = prefix.slice(0, match.index)
  if (oddQuotes(leading)) return false
  if (DISAVOWAL.test(leading)) return false
  const scope = leading.split(CLAUSE_BREAK).pop() ?? ''
  if (LEADING_QUALIFIER.test(scope)) return false
  const negation = match[0].trim().toLowerCase()
  if (negation === 'no' && leading.trimEnd().endsWith('?')) return false
  if (/\n[ \t]*\n/.test(match[0])) return false
  return tailExempts(content, end)
}
