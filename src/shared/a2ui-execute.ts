import { isA2uiRenderTool, parseA2uiRenderInput, type A2uiRenderInput } from './a2ui'

/** The shape of a transcript tool part that {@link a2uiRenderCalls} reads. */
export interface A2uiToolPartLike {
  name: string
  input?: unknown
}

/**
 * Matches a code-mode call to the A2UI render tool: `tools.a2ui.render(`,
 * `tools["a2ui"].render(`, `tools.a2ui["render"](` or the bracket-only form.
 */
const RENDER_CALL =
  /tools\s*(?:\.\s*a2ui\s*\.\s*render|\.\s*a2ui\s*\[\s*['"]render['"]\s*\]|\[\s*['"]a2ui['"]\s*\]\s*(?:\.\s*render|\[\s*['"]render['"]\s*\]))\s*\(/g

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/

/** Index just past a quoted string or template literal starting at `start`. */
function skipString(code: string, start: number): number {
  const quote = code[start]
  let index = start + 1
  while (index < code.length) {
    const char = code[index]
    if (char === '\\') {
      index += 2
      continue
    }
    if (char === quote) return index + 1
    index += 1
  }
  return index
}

/** Index just past a comment starting at `index`, or null when it is not one. */
function skipComment(code: string, index: number): number | null {
  if (code[index] !== '/') return null
  const next = code[index + 1]
  if (next === '/') {
    const end = code.indexOf('\n', index + 2)
    return end === -1 ? code.length : end
  }
  if (next === '*') {
    const end = code.indexOf('*/', index + 2)
    return end === -1 ? code.length : end + 2
  }
  return null
}

/**
 * Read one JavaScript expression (a JSON object literal or an identifier) from
 * `start` up to the next top-level comma, closing paren, semicolon or newline.
 */
function readExpression(code: string, start: number): string {
  let index = start
  let brace = 0
  let bracket = 0
  let paren = 0
  const top = (): boolean => brace === 0 && bracket === 0 && paren === 0
  while (index < code.length) {
    const char = code[index]
    if (char === '"' || char === "'" || char === '`') {
      index = skipString(code, index)
      continue
    }
    const comment = skipComment(code, index)
    if (comment !== null) {
      index = comment
      continue
    }
    if (char === '{') brace += 1
    else if (char === '}' && brace > 0) brace -= 1
    else if (char === '[') bracket += 1
    else if (char === ']' && bracket > 0) bracket -= 1
    else if (char === '(') paren += 1
    else if (char === ')' && paren > 0) paren -= 1
    else if (top() && (char === ',' || char === ')' || char === ';' || char === '\n')) break
    index += 1
  }
  return code.slice(start, index).trim()
}

/** The object literal assigned to `name` in the nearest declaration before `before`. */
function assignedLiteral(code: string, name: string, before: number): string | null {
  const pattern = new RegExp(`(?:const|let|var)\\s+${name.replace(/\$/g, '\\$')}\\s*=\\s*`, 'g')
  let match: RegExpExecArray | null
  let last: RegExpExecArray | null = null
  while ((match = pattern.exec(code)) !== null) {
    if (match.index >= before) break
    last = match
  }
  return last ? readExpression(code, last.index + last[0].length) : null
}

/** Parse the recovered expression as a JSON object, resolving one variable name. */
function parseExpression(expression: string, code: string, callIndex: number): unknown {
  const trimmed = expression.trim()
  let literal = trimmed
  if (!trimmed.startsWith('{')) {
    if (!IDENTIFIER.test(trimmed)) return undefined
    const assigned = assignedLiteral(code, trimmed, callIndex)
    if (!assigned) return undefined
    literal = assigned
  }
  if (!literal.startsWith('{')) return undefined
  try {
    return JSON.parse(literal)
  } catch {
    return undefined
  }
}

/**
 * When to use: recover validated A2UI render calls from the JavaScript passed
 * to OpenCode's code-mode `execute` tool, where the agent calls
 * `tools.a2ui.render({ ... })` instead of a standalone tool part.
 */
export function extractExecuteA2uiCalls(code: string): A2uiRenderInput[] {
  const calls: A2uiRenderInput[] = []
  RENDER_CALL.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = RENDER_CALL.exec(code)) !== null) {
    const expression = readExpression(code, match.index + match[0].length)
    const input = parseA2uiRenderInput(parseExpression(expression, code, match.index))
    if (input) calls.push(input)
  }
  return calls
}

/**
 * When to use: turn a transcript tool part into the A2UI surfaces it asked to
 * render. Reads a direct `a2ui_render` part or an `execute` part whose code
 * calls `tools.a2ui.render`; invalid or missing payloads yield an empty list.
 */
export function a2uiRenderCalls(part: A2uiToolPartLike): A2uiRenderInput[] {
  if (isA2uiRenderTool(part.name)) {
    const input = parseA2uiRenderInput(part.input)
    return input ? [input] : []
  }
  const compact = part.name.toLowerCase().replace(/[^a-z0-9]/g, '')
  if (compact !== 'execute') return []
  const code = (part.input as { code?: unknown } | undefined)?.code
  return typeof code === 'string' ? extractExecuteA2uiCalls(code) : []
}
