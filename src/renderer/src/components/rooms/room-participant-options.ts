import { label, type LabelKey } from '../../../../shared/labels'
import { acpProfileIdFromAdapterId } from '../../../../shared/harness'
import type { RoomAdapterInfo } from '../../../../shared/harness/room'
import type { RuntimeModel } from '../../../../shared/harness/runtime'

/** One editable participant row in the room create dialog. */
export interface ParticipantDraft {
  key: number
  name: string
  handle: string
  nameBlurred: boolean
  adapterId: string
  mode: string
  model: string
  reasoningEffort: string
  fastMode: boolean
}

/** A partial edit to one participant row's fields. */
export type ParticipantPatch = Partial<
  Pick<
    ParticipantDraft,
    'name' | 'handle' | 'adapterId' | 'mode' | 'model' | 'reasoningEffort' | 'fastMode'
  >
>

/** Catalog state available to the room create form and its participant rows. */
export interface RoomAdapterCatalog {
  adapters: RoomAdapterInfo[] | null
  loading: boolean
  error: string | null
}

const PREFERRED_ADAPTER_ID = 'opencode'
const FAST_TIER_ID = 'priority'

const ADAPTER_LABELS = new Map<string, LabelKey>([
  ['opencode', 'rooms.adapter.opencode'],
  ['codex', 'rooms.adapter.codex'],
  ['claude', 'rooms.adapter.claude'],
  ['fake', 'rooms.adapter.fake']
])

const MODE_LABELS = new Map<string, LabelKey>([
  ['acceptEdits', 'rooms.mode.acceptEdits'],
  ['plan', 'rooms.mode.plan']
])

const DEFAULT_MODE_ID = 'default'

/** Localized adapter label; unknown adapter ids render as supplied. */
export function roomAdapterLabel(adapterId: string): string {
  const key = ADAPTER_LABELS.get(adapterId)
  if (key) return label(key)
  const profileId = acpProfileIdFromAdapterId(adapterId)
  if (profileId !== null) return label('rooms.adapter.acp', { id: profileId })
  return adapterId
}

/** True when the catalog is loaded, error-free and available for selection. */
export function catalogReady(catalog: RoomAdapterCatalog): boolean {
  return catalog.adapters !== null && !catalog.loading && catalog.error === null
}

function defaultAdapterId(adapters: RoomAdapterInfo[]): string | undefined {
  if (adapters.some((adapter) => adapter.id === PREFERRED_ADAPTER_ID)) {
    return PREFERRED_ADAPTER_ID
  }
  return adapters[0]?.id
}

/** The adapter id a row will submit, resolving an untouched empty draft. */
export function resolvedAdapterId(
  row: ParticipantDraft,
  catalog: RoomAdapterCatalog
): string | undefined {
  if (!catalogReady(catalog) || !catalog.adapters) return undefined
  if (row.adapterId !== '') {
    return catalog.adapters.some((adapter) => adapter.id === row.adapterId)
      ? row.adapterId
      : undefined
  }
  return defaultAdapterId(catalog.adapters)
}

/** The catalog adapter selected for one row, when it is currently registered. */
export function adapterForRow(
  row: ParticipantDraft,
  catalog: RoomAdapterCatalog
): RoomAdapterInfo | undefined {
  const id = resolvedAdapterId(row, catalog)
  if (!id || !catalog.adapters) return undefined
  return catalog.adapters.find((adapter) => adapter.id === id)
}

/** True when an explicitly selected adapter disappeared from the catalog. */
export function adapterSelectionMissing(
  row: ParticipantDraft,
  catalog: RoomAdapterCatalog
): boolean {
  if (!catalogReady(catalog) || row.adapterId === '') return false
  return !(catalog.adapters ?? []).some((adapter) => adapter.id === row.adapterId)
}

/** The explicitly selected catalog model for one row, if any. */
export function selectedRowModel(
  row: ParticipantDraft,
  adapter: RoomAdapterInfo | undefined
): RuntimeModel | undefined {
  if (row.model === '' || !adapter?.models) return undefined
  return adapter.models.find((model) => model.id === row.model)
}

/** Whether a row shows a model selector. */
export function modelSelectable(adapter: RoomAdapterInfo | undefined): boolean {
  return adapter?.capabilities.modelSelection === true && (adapter.models?.length ?? 0) > 0
}

/** Reasoning efforts available for the row's explicitly selected model. */
export function reasoningEffortsFor(
  row: ParticipantDraft,
  adapter: RoomAdapterInfo | undefined
): string[] {
  if (!adapter?.capabilities.reasoningEffort) return []
  const model = selectedRowModel(row, adapter)
  if (!model?.reasoningEfforts || model.reasoningEfforts.length === 0) return []
  return model.reasoningEfforts
}

/** Whether fast mode is offered and enabled for the row's current selection. */
export function fastModeState(
  row: ParticipantDraft,
  adapter: RoomAdapterInfo | undefined
): { included: boolean; enabled: boolean } {
  if (!adapter?.capabilities.fastMode) return { included: false, enabled: false }
  const models = adapter.models ?? []
  if (models.length === 0) return { included: true, enabled: true }
  const model = selectedRowModel(row, adapter)
  const enabled =
    model?.supportsFastMode === true ||
    (model?.serviceTiers?.some((tier) => tier.id === FAST_TIER_ID) ?? false)
  return { included: true, enabled }
}

/** Distinct advertised permission modes in catalog order, excluding blank entries. */
export function advertisedModes(adapter: RoomAdapterInfo | undefined): string[] {
  if (!adapter) return []
  const modes: string[] = []
  for (const mode of adapter.capabilities.modes ?? []) {
    if (mode === '' || modes.includes(mode)) continue
    modes.push(mode)
  }
  return modes
}

/** Advertised modes offered in the picker, omitting the synthetic default entry. */
export function selectableModes(adapter: RoomAdapterInfo | undefined): string[] {
  return advertisedModes(adapter).filter((mode) => mode !== DEFAULT_MODE_ID)
}

/** Localized mode label; unknown advertised modes render as supplied. */
export function modeLabel(mode: string): string {
  const key = MODE_LABELS.get(mode)
  return key ? label(key) : mode
}

/** Whether the permission mode picker should render for the row. */
export function modeFieldVisible(
  row: ParticipantDraft,
  adapter: RoomAdapterInfo | undefined
): boolean {
  if (!adapter) return false
  if (advertisedModes(adapter).length > 1) return true
  return rowModeUnavailable(row, adapter)
}

/** True when an explicitly selected mode is no longer advertised by the adapter. */
export function rowModeUnavailable(
  row: ParticipantDraft,
  adapter: RoomAdapterInfo | undefined
): boolean {
  if (!adapter || row.mode === '') return false
  return !advertisedModes(adapter).includes(row.mode)
}

/** True when an explicitly selected model is no longer offered by the adapter catalog. */
export function rowModelUnavailable(
  row: ParticipantDraft,
  adapter: RoomAdapterInfo | undefined
): boolean {
  if (!adapter || row.model === '') return false
  const models = adapter.models ?? []
  return !modelSelectable(adapter) || !models.some((model) => model.id === row.model)
}

/** True when an explicitly selected reasoning effort is no longer offered. */
export function rowReasoningUnavailable(
  row: ParticipantDraft,
  adapter: RoomAdapterInfo | undefined
): boolean {
  if (!adapter || row.reasoningEffort === '') return false
  return !reasoningEffortsFor(row, adapter).includes(row.reasoningEffort)
}

/** True when fast mode is enabled in the draft but no longer offered. */
export function rowFastModeStale(
  row: ParticipantDraft,
  adapter: RoomAdapterInfo | undefined
): boolean {
  if (!adapter || !row.fastMode) return false
  return !fastModeState(row, adapter).enabled
}
