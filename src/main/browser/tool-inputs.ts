import type {
  ActOptions,
  FindOptions,
  ObserveOptions,
  WaitCondition
} from '@hyperbolictonic/hypagon-browser'
import type { BrowserHumanRequestInput } from '../../shared/browser'
import {
  type BridgeArgs,
  readOptionalBoolean,
  readOptionalEnum,
  readOptionalInteger,
  readOptionalNumber,
  readOptionalString,
  readString
} from '../tools/bridge-args'
import { fail } from '../tools/bridge-format'

const OBSERVE_VIEWS = [
  'markdown',
  'text',
  'components',
  'som',
  'ax',
  'list',
  'table',
  'app_data'
] as const
const ACT_ACTIONS = ['click', 'type', 'hover', 'press', 'focus', 'select', 'scroll'] as const
const HISTORY_ACTIONS = ['back', 'forward', 'reload', 'stop'] as const
const SCREENSHOT_DETAILS = ['full', 'economy', 'markdown'] as const
const SNAPSHOT_FORMATS = ['ax_tree', 'markdown', 'html'] as const

/** What a screenshot call asks for: plain PNG, or a Set-of-Marks capture. */
export interface ScreenshotOptions {
  fullPage: boolean
  marks: boolean
  detail: 'full' | 'economy' | 'markdown'
  includeOffscreen: boolean
}

/** What a rendered snapshot call asks for. */
export interface SnapshotOptions {
  format: 'ax_tree' | 'markdown' | 'html'
  waitUntilIdleMs: number
  pierceShadowDom: boolean
}

/** When to use: browser_navigate input schema. */
export const NAVIGATE_INPUT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    url: {
      type: 'string',
      minLength: 1,
      maxLength: 2048,
      description:
        'Absolute http(s) URL, a host like example.com, or plain words for a web search.'
    }
  },
  required: ['url']
}

/** When to use: browser_observe input schema. */
export const OBSERVE_INPUT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    as: {
      type: 'string',
      enum: OBSERVE_VIEWS,
      description:
        'View: markdown (default page read with [id] marks), text, components (interactive controls with roles, values and actions), som (mark table), ax (accessibility tree), list/table/app_data (structured extracts).'
    },
    region: {
      description: 'Optional mark id or CSS selector to limit the read to one region of the page.'
    },
    budget: { type: 'integer', minimum: 200, maximum: 60000, description: 'Character budget.' },
    limit: {
      type: 'integer',
      minimum: 1,
      maximum: 200,
      description: 'Maximum rows for list/table views.'
    },
    includeOffscreen: { type: 'boolean', description: 'Include controls below the fold.' },
    includeFrames: { type: 'boolean', description: 'Include controls from child frames.' },
    full: { type: 'boolean', description: 'Read the full page when a funnel would scope it.' }
  }
}

/** When to use: browser_act input schema. */
export const ACT_INPUT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    action: { type: 'string', enum: ACT_ACTIONS },
    markId: { type: 'integer', minimum: 1, description: 'Mark id from observe/find.' },
    selector: { type: 'string', description: 'CSS selector alternative to markId.' },
    x: { type: 'number', description: 'Viewport x coordinate (with y).' },
    y: { type: 'number', description: 'Viewport y coordinate (with x).' },
    text: {
      type: 'string',
      description:
        'Text to type for action="type"; key name for action="press" (default Enter).'
    },
    value: {
      type: 'string',
      description:
        'For action="select": the option value or visible label to choose on a marked native select control (needs markId).'
    },
    deltaY: {
      type: 'number',
      minimum: -20000,
      maximum: 20000,
      description:
        'For action="scroll": vertical wheel delta in CSS pixels (positive scrolls down; default 560).'
    },
    targetText: { type: 'string', description: 'Visible label to target when no mark is known.' },
    targetExact: { type: 'boolean', description: 'Match targetText exactly instead of by substring.' },
    sealedToken: {
      type: 'string',
      description: 'Opaque token from find(sealed:true) for a control in a closed shadow root.'
    },
    includeOffscreen: { type: 'boolean', description: 'Resolve marks outside the viewport too.' },
    secret: { type: 'boolean', description: 'Do not echo the typed value back.' },
    clearFirst: { type: 'boolean', description: 'Replace an existing field value before typing.' },
    dryRun: { type: 'boolean', description: 'Resolve the target without acting.' },
    timeoutMs: { type: 'integer', minimum: 100, maximum: 60000 },
    await: {
      type: 'array',
      items: { type: 'object' },
      maxItems: 8,
      description: 'Optional readiness conditions to wait for after acting.'
    }
  },
  required: ['action']
}

/** When to use: browser_find input schema. */
export const FIND_INPUT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    role: { type: 'string', description: 'Control role, e.g. button, link, textbox.' },
    name: { type: 'string', description: 'Visible name or label.' },
    contains: { type: 'string', description: 'Substring of the visible text or value.' },
    regex: { type: 'string', description: 'Regular expression matched against text and value.' },
    flags: { type: 'string', description: 'Regex flags.' },
    tag: { type: 'string', description: 'HTML tag name.' },
    selector: { type: 'string', description: 'CSS selector to limit candidates.' },
    limit: { type: 'integer', minimum: 1, maximum: 50 },
    includeOffscreen: { type: 'boolean' },
    includeFrames: { type: 'boolean' },
    sealed: { type: 'boolean', description: 'Search closed shadow roots.' },
    refresh: { type: 'boolean' }
  }
}

/** When to use: browser_history input schema. */
export const HISTORY_INPUT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    action: { type: 'string', enum: HISTORY_ACTIONS }
  },
  required: ['action']
}

/** When to use: browser_screenshot input schema. */
export const SCREENSHOT_INPUT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    fullPage: {
      type: 'boolean',
      description: 'Plain mode only: capture the whole page instead of the viewport.'
    },
    marks: {
      type: 'boolean',
      description: 'Set-of-Marks: badge interactive elements and return mark ids for act.'
    },
    detail: {
      type: 'string',
      enum: SCREENSHOT_DETAILS,
      description:
        'With marks=true: full (PNG, default), economy (640px JPEG) or markdown (marks table only, no image).'
    },
    includeOffscreen: {
      type: 'boolean',
      description: 'With marks=true: also badge elements outside the viewport.'
    }
  }
}

/** When to use: browser_snapshot input schema. */
export const SNAPSHOT_INPUT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    format: {
      type: 'string',
      enum: SNAPSHOT_FORMATS,
      description:
        'ax_tree (default, semantic roles and labels), markdown (rendered content), or html (rendered DOM).'
    },
    waitUntilIdleMs: {
      type: 'integer',
      minimum: 0,
      maximum: 5000,
      description: 'Settle time in ms before reading (default 400).'
    },
    pierceShadowDom: {
      type: 'boolean',
      description: 'Include open shadow roots in rendered HTML (default true).'
    }
  }
}

/** When to use: browser_press_key input schema. */
export const PRESS_KEY_INPUT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    key: {
      type: 'string',
      minLength: 1,
      maxLength: 40,
      description: 'Key name, e.g. Enter, Tab, Escape, Backspace, ArrowDown.'
    }
  },
  required: ['key']
}

/** When to use: browser_evaluate_javascript input schema. */
export const EVALUATE_INPUT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    script: {
      type: 'string',
      minLength: 1,
      maxLength: 20000,
      description:
        'JavaScript expression or script to run in the page context, e.g. "document.title".'
    }
  },
  required: ['script']
}

/** When to use: browser_request_human input schema. */
export const REQUEST_HUMAN_INPUT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    reason: {
      type: 'string',
      minLength: 1,
      maxLength: 1000,
      description:
        'Clear explanation of what the human needs to do, e.g. "Please solve the CAPTCHA" or "Enter the 2FA code sent to your phone".'
    },
    timeoutSeconds: {
      type: 'integer',
      minimum: 5,
      maximum: 1800,
      description: 'How long to wait for the human before timing out (default 180).'
    },
    bringToFront: {
      type: 'boolean',
      description: 'Bring the app window to the front and flash its taskbar (default true).'
    }
  },
  required: ['reason']
}

function optionalText(args: BridgeArgs, key: string, max: number): string | undefined {
  const value = args[key]
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') throw fail('invalid_input', `"${key}" must be a string.`)
  if (value.length > max) {
    throw fail('invalid_input', `"${key}" must be at most ${max} characters.`)
  }
  return value
}

function optionalRegion(args: BridgeArgs): number | string | undefined {
  const value = args.region
  if (value === undefined || value === null) return undefined
  if (typeof value === 'number' && Number.isInteger(value)) return value
  if (typeof value === 'string' && value.trim()) return value.trim()
  throw fail('invalid_input', '"region" must be a mark id or a CSS selector.')
}

function optionalWaitConditions(args: BridgeArgs): WaitCondition[] | undefined {
  const value = args.await
  if (value === undefined || value === null) return undefined
  if (
    !Array.isArray(value) ||
    value.some((item) => typeof item !== 'object' || item === null || Array.isArray(item))
  ) {
    throw fail('invalid_input', '"await" must be an array of condition objects.')
  }
  return value as WaitCondition[]
}

/** When to use: browser_observe handler — validate args into SDK ObserveOptions. */
export function readObserveOptions(args: BridgeArgs): ObserveOptions {
  const options: ObserveOptions = {}
  const as = readOptionalEnum(args, 'as', OBSERVE_VIEWS)
  const region = optionalRegion(args)
  const budget = readOptionalInteger(args, 'budget', 200, 60_000)
  const limit = readOptionalInteger(args, 'limit', 1, 200)
  const includeOffscreen = readOptionalBoolean(args, 'includeOffscreen')
  const includeFrames = readOptionalBoolean(args, 'includeFrames')
  const full = readOptionalBoolean(args, 'full')
  if (as !== undefined) options.as = as
  if (region !== undefined) options.region = region
  if (budget !== undefined) options.budget = budget
  if (limit !== undefined) options.limit = limit
  if (includeOffscreen !== undefined) options.includeOffscreen = includeOffscreen
  if (includeFrames !== undefined) options.includeFrames = includeFrames
  if (full !== undefined) options.full = full
  return options
}

/** When to use: browser_find handler — validate args into SDK FindOptions. */
export function readFindOptions(args: BridgeArgs): FindOptions {
  const options: FindOptions = {}
  const role = readOptionalString(args, 'role', 200)
  const name = readOptionalString(args, 'name', 500)
  const contains = readOptionalString(args, 'contains', 500)
  const regex = readOptionalString(args, 'regex', 500)
  const flags = readOptionalString(args, 'flags', 20)
  const tag = readOptionalString(args, 'tag', 50)
  const selector = readOptionalString(args, 'selector', 2_000)
  const limit = readOptionalInteger(args, 'limit', 1, 50)
  const includeOffscreen = readOptionalBoolean(args, 'includeOffscreen')
  const includeFrames = readOptionalBoolean(args, 'includeFrames')
  const sealed = readOptionalBoolean(args, 'sealed')
  const refresh = readOptionalBoolean(args, 'refresh')
  if (role !== undefined) options.role = role
  if (name !== undefined) options.name = name
  if (contains !== undefined) options.contains = contains
  if (regex !== undefined) options.regex = regex
  if (flags !== undefined) options.flags = flags
  if (tag !== undefined) options.tag = tag
  if (selector !== undefined) options.selector = selector
  if (limit !== undefined) options.limit = limit
  if (includeOffscreen !== undefined) options.includeOffscreen = includeOffscreen
  if (includeFrames !== undefined) options.includeFrames = includeFrames
  if (sealed !== undefined) options.sealed = sealed
  if (refresh !== undefined) options.refresh = refresh
  return options
}

/** When to use: browser_act handler — validate args into SDK ActOptions. */
export function readActOptions(args: BridgeArgs): ActOptions {
  const action = readOptionalEnum(args, 'action', ACT_ACTIONS)
  if (!action) throw fail('invalid_input', '"action" is required.')
  const options: ActOptions = { action }
  const markId = readOptionalInteger(args, 'markId', 1, 999_999)
  const selector = readOptionalString(args, 'selector', 2_000)
  const x = readOptionalNumber(args, 'x', 0, 20_000)
  const y = readOptionalNumber(args, 'y', 0, 20_000)
  const content = optionalText(args, 'text', 20_000)
  const value = optionalText(args, 'value', 500)
  const deltaY = readOptionalNumber(args, 'deltaY', -20_000, 20_000)
  const targetText = readOptionalString(args, 'targetText', 500)
  const targetExact = readOptionalBoolean(args, 'targetExact')
  const sealedToken = readOptionalString(args, 'sealedToken', 4_000)
  const includeOffscreen = readOptionalBoolean(args, 'includeOffscreen')
  const secret = readOptionalBoolean(args, 'secret')
  const clearFirst = readOptionalBoolean(args, 'clearFirst')
  const dryRun = readOptionalBoolean(args, 'dryRun')
  const timeoutMs = readOptionalInteger(args, 'timeoutMs', 100, 60_000)
  const awaited = optionalWaitConditions(args)
  if (markId !== undefined) options.markId = markId
  if (selector !== undefined) options.selector = selector
  if (x !== undefined) options.x = x
  if (y !== undefined) options.y = y
  if (content !== undefined) options.text = content
  if (value !== undefined) options.value = value
  if (deltaY !== undefined) options.deltaY = deltaY
  if (targetText !== undefined) options.targetText = targetText
  if (targetExact !== undefined) options.targetExact = targetExact
  if (sealedToken !== undefined) options.sealedToken = sealedToken
  if (includeOffscreen !== undefined) options.includeOffscreen = includeOffscreen
  if (secret !== undefined) options.secret = secret
  if (clearFirst !== undefined) options.clearFirst = clearFirst
  if (dryRun !== undefined) options.dryRun = dryRun
  if (timeoutMs !== undefined) options.timeoutMs = timeoutMs
  if (awaited !== undefined) options.await = awaited
  return options
}

/** When to use: browser_screenshot handler — validate plain or Set-of-Marks options. */
export function readScreenshotOptions(args: BridgeArgs): ScreenshotOptions {
  const fullPage = readOptionalBoolean(args, 'fullPage') ?? false
  const marks = readOptionalBoolean(args, 'marks') ?? false
  const detail = readOptionalEnum(args, 'detail', SCREENSHOT_DETAILS) ?? 'full'
  const includeOffscreen = readOptionalBoolean(args, 'includeOffscreen') ?? false
  if (marks && fullPage) {
    throw fail('invalid_input', '"fullPage" cannot be combined with "marks"; marked shots capture the viewport.')
  }
  return { fullPage, marks, detail, includeOffscreen }
}

/** When to use: browser_snapshot handler — validate format, settle time and shadow option. */
export function readSnapshotOptions(args: BridgeArgs): SnapshotOptions {
  const format = readOptionalEnum(args, 'format', SNAPSHOT_FORMATS) ?? 'ax_tree'
  const waitUntilIdleMs = readOptionalInteger(args, 'waitUntilIdleMs', 0, 5_000) ?? 400
  const pierceShadowDom = readOptionalBoolean(args, 'pierceShadowDom') ?? true
  return { format, waitUntilIdleMs, pierceShadowDom }
}

/** When to use: browser_press_key handler — read the key name. */
export function readPressKey(args: BridgeArgs): string {
  return readString(args, 'key', 40)
}

/** When to use: browser_evaluate_javascript handler — read the script string. */
export function readEvaluateScript(args: BridgeArgs): string {
  return readString(args, 'script', 20_000)
}

/** When to use: browser_request_human handler — validate reason, timeout and alert flag. */
export function readRequestHumanOptions(args: BridgeArgs): BrowserHumanRequestInput {
  const reason = readString(args, 'reason', 1000)
  const timeoutSeconds = readOptionalInteger(args, 'timeoutSeconds', 5, 1800)
  const bringToFront = readOptionalBoolean(args, 'bringToFront')
  return {
    reason,
    ...(timeoutSeconds !== undefined ? { timeoutSeconds } : {}),
    ...(bringToFront !== undefined ? { bringToFront } : {})
  }
}
