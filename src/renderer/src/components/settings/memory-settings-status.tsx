import { label } from '../../../../shared/labels'
import type {
  EmbeddingKeySource,
  MemoryRecallStatus,
  MemorySettingsState
} from '../../../../shared/memory-settings'
import { Stack, Title } from '@/components/common'
import { formatMemoryUpdatedAt, shortFingerprint } from './memory-settings-model'
import { InfoRow } from './settings-section'

function statusLabel(status: MemoryRecallStatus): string {
  if (status === 'degraded') return label('settings.memory.statusDegraded')
  if (status === 'rebuilding') return label('settings.memory.statusRebuilding')
  if (status === 'disabled') return label('settings.memory.statusDisabled')
  return label('settings.memory.statusReady')
}

function degradedReasonLabel(reason: MemorySettingsState['degradedReason']): string {
  if (reason === 'no-credential') return label('settings.memory.reasonNoCredential')
  if (reason === 'jobs-failing') return label('settings.memory.reasonJobsFailing')
  return label('settings.memory.reasonGeneric')
}

function keySourceLabel(source: EmbeddingKeySource): string {
  if (source === 'stored') return label('settings.memory.keySourceStored')
  if (source === 'env') return label('settings.memory.keySourceEnv')
  if (source === 'opencode-session') return label('settings.memory.keySourceSession')
  return label('settings.memory.keySourceNone')
}

function vectorBackendLabel(backend: MemorySettingsState['vectorBackend']): string {
  return label(
    backend === 'sqlite-vec' ? 'settings.memory.vectorSqliteVec' : 'settings.memory.vectorCosine'
  )
}

function lexicalBackendLabel(backend: MemorySettingsState['lexicalBackend']): string {
  return label(backend === 'fts5' ? 'settings.memory.lexicalFts' : 'settings.memory.lexicalLike')
}

/** Read-only diagnostics for the latest loaded or saved memory settings state. */
export function MemorySettingsStatus({ state }: { state: MemorySettingsState }): React.JSX.Element {
  const activeIndex = state.activeIndex
  return (
    <Stack gap={2}>
      <Title as="h3">{label('settings.memory.statusHeading')}</Title>
      <InfoRow title={label('settings.memory.status')} container="memory">
        {statusLabel(state.status)}
      </InfoRow>
      {state.status === 'degraded' ? (
        <InfoRow title={label('settings.memory.degradedReason')} container="memory">
          {degradedReasonLabel(state.degradedReason)}
        </InfoRow>
      ) : null}
      <InfoRow title={label('settings.memory.keySource')} container="memory">
        {keySourceLabel(state.keySource)}
      </InfoRow>
      <InfoRow title={label('settings.memory.vectorBackend')} container="memory">
        {vectorBackendLabel(state.vectorBackend)}
      </InfoRow>
      <InfoRow title={label('settings.memory.lexicalBackend')} container="memory">
        {lexicalBackendLabel(state.lexicalBackend)}
      </InfoRow>
      {activeIndex ? (
        <>
          <InfoRow title={label('settings.memory.indexModel')} container="memory">
            {activeIndex.model}
          </InfoRow>
          <InfoRow title={label('settings.memory.indexDimensions')} container="memory">
            {activeIndex.dim}
          </InfoRow>
          <InfoRow title={label('settings.memory.indexFingerprint')} container="memory">
            <span title={activeIndex.fingerprint}>{shortFingerprint(activeIndex.fingerprint)}</span>
            <span className="sr-only">{activeIndex.fingerprint}</span>
          </InfoRow>
          <InfoRow title={label('settings.memory.indexUpdated')} container="memory">
            <time dateTime={new Date(activeIndex.updatedAt).toISOString()}>
              {formatMemoryUpdatedAt(activeIndex.updatedAt)}
            </time>
          </InfoRow>
        </>
      ) : (
        <InfoRow title={label('settings.memory.activeIndex')} container="memory">
          {label('settings.memory.indexNotBuilt')}
        </InfoRow>
      )}
      <InfoRow title={label('settings.memory.records')} container="memory">
        {state.recordCount}
      </InfoRow>
      <InfoRow title={label('settings.memory.embeddings')} container="memory">
        {state.embeddingCount}
      </InfoRow>
      <InfoRow title={label('settings.memory.pendingJobs')} container="memory">
        {state.jobs.pending}
      </InfoRow>
      <InfoRow title={label('settings.memory.failingJobs')} container="memory">
        {state.jobs.failing}
      </InfoRow>
      <InfoRow title={label('settings.memory.rebuildPending')} container="memory">
        {label(state.rebuildPending ? 'settings.memory.yes' : 'settings.memory.no')}
      </InfoRow>
    </Stack>
  )
}
