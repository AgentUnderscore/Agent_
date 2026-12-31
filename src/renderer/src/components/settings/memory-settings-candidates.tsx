import { useId } from 'react'
import { label } from '../../../../shared/labels'
import { MetaText, Row, Stack, Title } from '@/components/common'
import { Button } from '@/components/ui/button'
import type { CandidateActionKind, MemoryCandidateRow } from './memory-candidates-model'
import { InfoRow } from './settings-section'
import { ErrorNote } from './updates-settings-rows'
import { useMemoryCandidates } from './use-memory-candidates'

const CANDIDATE_TEXT_CLASS =
  'max-h-48 overflow-y-auto rounded-sm whitespace-pre-wrap break-words text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50'
const CANDIDATE_ROW_CLASS =
  'flex flex-col gap-2 border-b border-border/60 py-3 text-sm last:border-b-0'
const INLINE_VALUE_CLASS = 'min-w-0 break-all'
const SPACED_VALUE_CLASS = 'ms-1 min-w-0 break-all'

function CandidateMetadata({ row }: { row: MemoryCandidateRow }): React.JSX.Element {
  return (
    <Stack gap={1}>
      <InfoRow title={label('settings.memory.candidateKind')} container="memory">
        {row.kind}
      </InfoRow>
      <InfoRow title={label('settings.memory.candidateScope')} container="memory">
        <span>{row.scope}</span>
        {row.scopeId ? <span className={SPACED_VALUE_CLASS}>{row.scopeId}</span> : null}
      </InfoRow>
      <InfoRow title={label('settings.memory.candidateAuthor')} container="memory">
        <span>{row.author}</span>
        {row.authorId ? <span className={SPACED_VALUE_CLASS}>{row.authorId}</span> : null}
      </InfoRow>
      {row.confidence !== undefined ? (
        <InfoRow title={label('settings.memory.candidateConfidence')} container="memory">
          {row.confidence}
        </InfoRow>
      ) : null}
      {row.source ? (
        <>
          <InfoRow title={label('settings.memory.candidateSource')} container="memory">
            {row.source.kind}
          </InfoRow>
          {row.source.id ? (
            <InfoRow title={label('settings.memory.candidateSourceId')} container="memory">
              <span className={INLINE_VALUE_CLASS}>{row.source.id}</span>
            </InfoRow>
          ) : null}
          {row.source.path ? (
            <InfoRow title={label('settings.memory.candidateSourcePath')} container="memory">
              <span className={INLINE_VALUE_CLASS}>{row.source.path}</span>
            </InfoRow>
          ) : null}
          {row.source.url ? (
            <InfoRow title={label('settings.memory.candidateSourceUrl')} container="memory">
              <span className={INLINE_VALUE_CLASS}>{row.source.url}</span>
            </InfoRow>
          ) : null}
        </>
      ) : null}
      <InfoRow title={label('settings.memory.candidateUpdated')} container="memory">
        {row.updated.dateTime ? (
          <time dateTime={row.updated.dateTime}>{row.updated.text}</time>
        ) : (
          row.updated.text
        )}
      </InfoRow>
      {row.feedback ? (
        <>
          <InfoRow title={label('settings.memory.candidateHelpful')} container="memory">
            {row.feedback.helpful}
          </InfoRow>
          <InfoRow title={label('settings.memory.candidateUnhelpful')} container="memory">
            {row.feedback.unhelpful}
          </InfoRow>
        </>
      ) : null}
    </Stack>
  )
}

function CandidateActions({
  row,
  pendingAction,
  errorId,
  onPromote,
  onArchive
}: {
  row: MemoryCandidateRow
  pendingAction: CandidateActionKind | null
  errorId: string | undefined
  onPromote: () => void
  onArchive: () => void
}): React.JSX.Element {
  const locked = pendingAction !== null
  const context = { context: row.context }
  return (
    <Row wrap>
      <Button
        type="button"
        size="sm"
        disabled={locked}
        aria-busy={pendingAction === 'promote' || undefined}
        aria-label={label('settings.memory.candidatePromoteName', context)}
        aria-describedby={errorId}
        onClick={onPromote}
      >
        {label(
          pendingAction === 'promote'
            ? 'settings.memory.candidatePromoting'
            : 'settings.memory.candidatePromote'
        )}
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={locked}
        aria-busy={pendingAction === 'archive' || undefined}
        aria-label={label('settings.memory.candidateArchiveName', context)}
        aria-describedby={errorId}
        onClick={onArchive}
      >
        {label(
          pendingAction === 'archive'
            ? 'settings.memory.candidateArchiving'
            : 'settings.memory.candidateArchive'
        )}
      </Button>
    </Row>
  )
}

function CandidateRowItem({
  row,
  pendingAction,
  error,
  registerRow,
  onPromote,
  onArchive
}: {
  row: MemoryCandidateRow
  pendingAction: CandidateActionKind | null
  error: string | undefined
  registerRow: (id: string, element: HTMLLIElement | null) => void
  onPromote: () => void
  onArchive: () => void
}): React.JSX.Element {
  const id = useId()
  const errorId = error !== undefined ? `${id}-error` : undefined
  return (
    <li ref={(element) => registerRow(row.id, element)} className={CANDIDATE_ROW_CLASS}>
      <Stack gap={2}>
        <div
          role="region"
          tabIndex={0}
          aria-label={label('settings.memory.candidateText')}
          className={CANDIDATE_TEXT_CLASS}
        >
          {row.text}
        </div>
        <CandidateMetadata row={row} />
        <CandidateActions
          row={row}
          pendingAction={pendingAction}
          errorId={errorId}
          onPromote={onPromote}
          onArchive={onArchive}
        />
        {error !== undefined && errorId !== undefined ? (
          <ErrorNote id={errorId} text={error} />
        ) : null}
      </Stack>
    </li>
  )
}

function CandidatesList({
  rows,
  pending,
  errors,
  limitReached,
  headingId,
  registerRow,
  promote,
  archive
}: {
  rows: MemoryCandidateRow[]
  pending: Record<string, CandidateActionKind>
  errors: Record<string, string>
  limitReached: boolean
  headingId: string
  registerRow: (id: string, element: HTMLLIElement | null) => void
  promote: (id: string) => Promise<void>
  archive: (id: string) => Promise<void>
}): React.JSX.Element {
  return (
    <>
      <Stack as="ul" gap={0} labelledBy={headingId}>
        {rows.map((row) => (
          <CandidateRowItem
            key={row.id}
            row={row}
            pendingAction={pending[row.id] ?? null}
            error={errors[row.id]}
            registerRow={registerRow}
            onPromote={() => void promote(row.id)}
            onArchive={() => void archive(row.id)}
          />
        ))}
      </Stack>
      {limitReached ? (
        <MetaText as="p" wrap>
          {label('settings.memory.candidatesLimit')}
        </MetaText>
      ) : null}
    </>
  )
}

/**
 * When to use: reviewing proposed memory candidates in Memory settings, with
 * loading, error, empty, list and per-row promote/archive action states.
 */
export function MemorySettingsCandidates(): React.JSX.Element {
  const controller = useMemoryCandidates()
  const { status, rows, headingId } = controller
  const retry = (): void => {
    controller.retry()
    document.getElementById(headingId)?.focus({ preventScroll: true })
  }
  return (
    <Stack as="section" gap={2} labelledBy={headingId}>
      <Title as="h3" id={headingId} tabIndex={-1}>
        {label('settings.memory.candidatesHeading')}
      </Title>
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {controller.announcement}
      </div>
      {status === 'loading' ? (
        <MetaText as="p" role="status" wrap>
          {label('settings.memory.candidatesLoading')}
        </MetaText>
      ) : null}
      {status === 'error' ? (
        <Stack gap={2}>
          <ErrorNote text={label('settings.memory.candidatesLoadError')} />
          <Row wrap>
            <Button type="button" variant="outline" size="sm" onClick={retry}>
              {label('settings.memory.candidatesRetry')}
            </Button>
          </Row>
        </Stack>
      ) : null}
      {status === 'ready' ? (
        rows.length === 0 ? (
          <MetaText as="p" wrap>
            {label('settings.memory.candidatesEmpty')}
          </MetaText>
        ) : (
          <CandidatesList
            rows={rows}
            pending={controller.pending}
            errors={controller.errors}
            limitReached={controller.limitReached}
            headingId={headingId}
            registerRow={controller.registerRow}
            promote={controller.promote}
            archive={controller.archive}
          />
        )
      ) : null}
      {status !== 'error' ? (
        <Row wrap>
          <Button type="button" variant="outline" size="sm" onClick={controller.refresh}>
            {label('settings.memory.candidatesRefresh')}
          </Button>
        </Row>
      ) : null}
    </Stack>
  )
}
