import type { DriveOptions } from '@hyperbolictonic/hypagon-agent'
import {
  type BridgeArgs,
  readOptionalBoolean,
  readOptionalInteger,
  readOptionalNumber,
  readOptionalObject,
  readString
} from '../tools/bridge-args'
import { fail } from '../tools/bridge-format'

/** When to use: browser_drive input schema. */
export const DRIVE_INPUT = {
  type: 'object',
  additionalProperties: false,
  properties: {
    goal: {
      type: 'string',
      minLength: 1,
      maxLength: 2000,
      description:
        'The user goal to complete in the current page, such as "Sign in with the supplied account". State visible success conditions.'
    },
    values: {
      type: 'object',
      additionalProperties: { type: 'string', maxLength: 5000 },
      description:
        'Field name, label or mark id -> exact text to type. Supplied values are typed by drive; it never invents them.'
    },
    maxSteps: { type: 'integer', minimum: 1, maximum: 25, description: 'Step cap (default 10).' },
    threshold: {
      type: 'number',
      minimum: 0,
      maximum: 1,
      description: 'Minimum decision confidence per step (default 0.45).'
    },
    maxAttempts: {
      type: 'integer',
      minimum: 1,
      maximum: 3,
      description: 'Decision attempts per step before asking the agent (default 2).'
    },
    maxStaleRetries: {
      type: 'integer',
      minimum: 0,
      maximum: 5,
      description: 'How many stale-ref observations trigger a re-decide (default 2).'
    },
    dryRun: {
      type: 'boolean',
      description: 'Decide only the next step and return the intended action without performing it.'
    },
    includePageText: {
      type: 'boolean',
      description: 'Include visible page text in decision state for gate detection (default true).'
    }
  },
  required: ['goal']
}

function readValues(args: BridgeArgs): Record<string, string> | undefined {
  const raw = readOptionalObject(args, 'values')
  if (!raw) return undefined
  const entries = Object.entries(raw)
  if (entries.length > 100) throw fail('invalid_input', '"values" allows at most 100 fields.')
  const values: Record<string, string> = {}
  for (const [key, value] of entries) {
    if (!key.trim()) throw fail('invalid_input', '"values" keys must not be empty.')
    if (typeof value !== 'string') {
      throw fail('invalid_input', `"values.${key}" must be a string.`)
    }
    if (value.length > 5000) {
      throw fail('invalid_input', `"values.${key}" must be at most 5000 characters.`)
    }
    values[key] = value
  }
  return values
}

/** When to use: browser_drive handler — validate goal, supplied values, budgets and flags. */
export function readDriveOptions(args: BridgeArgs): DriveOptions {
  const goal = readString(args, 'goal', 2000)
  const values = readValues(args)
  const maxSteps = readOptionalInteger(args, 'maxSteps', 1, 25)
  const threshold = readOptionalNumber(args, 'threshold', 0, 1)
  const maxAttempts = readOptionalInteger(args, 'maxAttempts', 1, 3)
  const maxStaleRetries = readOptionalInteger(args, 'maxStaleRetries', 0, 5)
  const dryRun = readOptionalBoolean(args, 'dryRun')
  const includePageText = readOptionalBoolean(args, 'includePageText')
  return {
    goal,
    ...(values !== undefined ? { values } : {}),
    ...(maxSteps !== undefined ? { maxSteps } : {}),
    ...(threshold !== undefined ? { threshold } : {}),
    ...(maxAttempts !== undefined ? { maxAttempts } : {}),
    ...(maxStaleRetries !== undefined ? { maxStaleRetries } : {}),
    ...(dryRun !== undefined ? { dryRun } : {}),
    ...(includePageText !== undefined ? { includePageText } : {})
  }
}
