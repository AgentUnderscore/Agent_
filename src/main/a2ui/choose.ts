import { DEFAULT_A2UI_CHOOSER_THRESHOLD, type A2uiChooserThreshold } from '../../shared/a2ui-settings'
import type { A2uiComponentName, A2uiGroup } from '../../shared/a2ui'
import { A2UI_REFERENCE, a2uiReference } from '../../shared/a2ui-reference'
import type { ModelRef } from '../../shared/types'
import type { DecisionService } from '../decisions/service'
import type { DecisionResult } from '../decisions/types'
import type { SettingsService } from '../settings'

/** One short description of what a reply needs to show. */
export interface A2uiChooseInput {
  content: string
  title?: string
}

/** Why Jev accepted or declined an A2UI widget. */
export type A2uiChooseReason =
  | 'visual'
  | 'not_visual'
  | 'below_threshold'
  | 'invalid_component'
  | 'disabled'
  | 'unavailable'

/** Typed result returned to the agent by the A2UI widget-chooser tool. */
export interface A2uiChooseResult {
  ok: boolean
  useA2ui: boolean
  fallback: 'agent'
  component?: A2uiComponentName
  group?: A2uiGroup
  confidence?: number
  threshold?: number
  visualProbability?: number
  reason: A2uiChooseReason
  model?: ModelRef
  latencyMs?: number
  error?: { code: string; message: string }
}

/** The seam the A2UI bridge uses to ask whether and how to present a reply. */
export interface A2uiChooser {
  choose(input: A2uiChooseInput): Promise<A2uiChooseResult>
}

const CHOOSER_INSTRUCTIONS =
  'You are choosing how an assistant reply should present information in Agent_. Prefer A2UI when a visual or interactive surface makes the content clearer. Choose no surface for plain prose, code, or when no catalog component fits.'

const VISUAL_QUESTION =
  'Should this reply be shown with an A2UI surface instead of plain text or ASCII art? Choose true for charts, graphs, plots, tables, dashboards, KPI metrics, comparisons, timelines, progress, forms and pickers, image choices and galleries, carousels, UI variants, tabs or dialogs; false for plain prose, code, or when no component fits.'

const WIDGET_QUESTION = 'Which A2UI component best presents this content? Pick the most specific fit.'

const WIDGET_CRITERIA = Object.fromEntries(
  A2UI_REFERENCE.map((entry) => [entry.name, `${entry.summary} (${entry.group})`])
)

function chooserError(
  code: string,
  message: string,
  threshold: number,
  reason: 'disabled' | 'unavailable'
): A2uiChooseResult {
  return {
    ok: false,
    useA2ui: false,
    fallback: 'agent',
    threshold,
    reason,
    error: { code, message }
  }
}

function interpretDecision(result: DecisionResult, threshold: number): A2uiChooseResult {
  if (!result.ok || !result.answers) {
    const error = result.error ?? {
      code: 'UPSTREAM_ERROR',
      message: 'The decision model returned no answer.'
    }
    return chooserError(error.code, error.message, threshold, 'unavailable')
  }
  const visual = result.answers.visual
  const widget = result.answers.widget
  const visualProbability = visual?.type === 'predicate' ? visual.probability : undefined
  const entry =
    widget?.type === 'choice' && typeof widget.choice === 'string'
      ? a2uiReference(widget.choice)
      : undefined
  const confidence =
    widget?.type === 'choice' && Number.isFinite(widget.confidence)
      ? widget.confidence
      : undefined
  const base = {
    ok: true,
    fallback: 'agent' as const,
    threshold,
    model: result.model,
    latencyMs: result.latencyMs,
    ...(visualProbability !== undefined ? { visualProbability } : {}),
    ...(entry ? { component: entry.name, group: entry.group } : {}),
    ...(confidence !== undefined ? { confidence } : {})
  }
  if (visual?.type !== 'predicate' || !visual.answer) {
    return { ...base, useA2ui: false, reason: 'not_visual' }
  }
  if (!entry) return { ...base, useA2ui: false, reason: 'invalid_component' }
  if (confidence === undefined || confidence < threshold) {
    return { ...base, useA2ui: false, reason: 'below_threshold' }
  }
  return { ...base, useA2ui: true, reason: 'visual' }
}

async function chooseWidget(
  decisions: Pick<DecisionService, 'decide'>,
  settings: Pick<SettingsService, 'read'>,
  input: A2uiChooseInput
): Promise<A2uiChooseResult> {
  let enabled = true
  let threshold: A2uiChooserThreshold = DEFAULT_A2UI_CHOOSER_THRESHOLD
  try {
    const current = await settings.read()
    enabled = current.a2uiChooser ?? true
    threshold = current.a2uiChooserThreshold ?? DEFAULT_A2UI_CHOOSER_THRESHOLD
  } catch {
    // Settings failures should never block the agent's own judgment.
  }
  if (!enabled) {
    return chooserError(
      'DISABLED',
      'A2UI widget suggestions are turned off in Settings.',
      threshold,
      'disabled'
    )
  }
  const result = await decisions.decide({
    state: {
      content: input.content,
      ...(input.title ? { title: input.title } : {})
    },
    instructions: CHOOSER_INSTRUCTIONS,
    questions: {
      visual: { type: 'predicate', instructions: VISUAL_QUESTION },
      widget: {
        type: 'choice',
        instructions: WIDGET_QUESTION,
        criteria: WIDGET_CRITERIA
      }
    },
    purpose: 'a2ui.choose',
    timeoutMs: 15_000
  })
  return interpretDecision(result, threshold)
}

/**
 * When to use: construct the Jev-backed A2UI widget chooser used by the
 * bridge. Settings are read per call so a toggle takes effect immediately.
 */
export function createA2uiChooser(
  decisions: Pick<DecisionService, 'decide'>,
  settings: Pick<SettingsService, 'read'>
): A2uiChooser {
  return {
    choose: (input) => chooseWidget(decisions, settings, input)
  }
}
