import { useEffect, useRef, useState } from 'react'
import { label } from '../../../../shared/labels'
import type {
  StorageExistingChoice,
  StorageInfo,
  StorageRootSource
} from '../../../../shared/storage-settings'
import type { StorageOperation } from '@/stores/app-state'
import { Row, Stack } from '@/components/common'
import { Button } from '@/components/ui/button'
import { useAppStore } from '@/stores/app-store'
import { StorageChoice } from './storage-existing-choice'
import {
  INITIAL_FLOW,
  readableStorageError,
  type StorageFlowFocus,
  type StorageFlowState
} from './storage-flow'
import {
  cancelExistingChoice,
  cancelPendingStorageMove,
  continueExistingChoice,
  pickStorageFolder,
  restartStorageApp,
  retryStorageAction,
  selectExistingChoice,
  pickDefaultStorageLocation,
  type StorageFlowContext
} from './storage-flow-actions'
import { StoragePath } from './storage-path'
import { StoragePendingMove } from './storage-pending-move'
import { InfoRow, SettingsFocusSection } from './settings-section'
import { ErrorNote } from './updates-settings-rows'

interface StorageFocus {
  choiceRef: React.RefObject<HTMLDivElement | null>
  pendingRef: React.RefObject<HTMLDivElement | null>
  chooseRef: React.RefObject<HTMLButtonElement | null>
  useDefaultRef: React.RefObject<HTMLButtonElement | null>
  fallbackRef: React.RefObject<HTMLDivElement | null>
  request: (key: StorageFlowFocus) => void
}

function useStorageFocus(): StorageFocus {
  const choiceRef = useRef<HTMLDivElement | null>(null)
  const pendingRef = useRef<HTMLDivElement | null>(null)
  const chooseRef = useRef<HTMLButtonElement | null>(null)
  const useDefaultRef = useRef<HTMLButtonElement | null>(null)
  const fallbackRef = useRef<HTMLDivElement | null>(null)
  const requested = useRef<StorageFlowFocus | null>(null)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    const key = requested.current
    if (!key) return
    requested.current = null
    const target =
      key === 'choice'
        ? choiceRef.current
        : key === 'pending'
          ? pendingRef.current
          : key === 'useDefault'
            ? (useDefaultRef.current ?? chooseRef.current ?? fallbackRef.current)
            : key === 'choose'
              ? (chooseRef.current ?? fallbackRef.current)
              : fallbackRef.current
    target?.focus({ preventScroll: true })
  }, [tick])

  const request = (key: StorageFlowFocus): void => {
    requested.current = key
    setTick((value) => value + 1)
  }
  return { choiceRef, pendingRef, chooseRef, useDefaultRef, fallbackRef, request }
}

interface StorageViewProps extends Omit<StorageFocus, 'request'> {
  info: StorageInfo | null
  loading: boolean
  loadError: string | null
  operation: StorageOperation | null
  flow: StorageFlowState
  announcement: string
  onRetryLoad: () => void
  onChoose: () => void
  onUseDefault: () => void
  onRetry: () => void
  onSelectChoice: (choice: StorageExistingChoice) => void
  onContinueChoice: () => void
  onCancelChoice: () => void
  onRestart: () => void
  onCancelMove: () => void
}

type StorageLoadedProps = Omit<
  StorageViewProps,
  'info' | 'loading' | 'loadError' | 'announcement'
> & { info: StorageInfo }

function sourceLabel(source: StorageRootSource): string {
  if (source === 'env') return label('settings.storage.sourceEnv')
  if (source === 'bootstrap') return label('settings.storage.sourceBootstrap')
  return label('settings.storage.sourceDefault')
}

function storageProgressLabel(
  flow: StorageFlowState,
  operation: StorageOperation | null
): string | null {
  if (flow.inspecting) return label('settings.storage.inspecting')
  if (operation === 'request') return label('settings.storage.requesting')
  if (operation === 'cancel') return label('settings.storage.cancelling')
  if (operation === 'restart') return label('settings.storage.restarting')
  return null
}

function StorageLoadError({
  error,
  onRetry
}: {
  error: string | null
  onRetry: () => void
}): React.JSX.Element {
  return (
    <>
      <ErrorNote text={readableStorageError(error)} />
      <Row wrap>
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          {label('settings.storage.retry')}
        </Button>
      </Row>
    </>
  )
}

function StorageIdleActions({
  info,
  flow,
  operation,
  chooseRef,
  useDefaultRef,
  onChoose,
  onUseDefault,
  onRetry
}: {
  info: StorageInfo
  flow: StorageFlowState
  operation: StorageOperation | null
  chooseRef: React.RefObject<HTMLButtonElement | null>
  useDefaultRef: React.RefObject<HTMLButtonElement | null>
  onChoose: () => void
  onUseDefault: () => void
  onRetry: () => void
}): React.JSX.Element {
  const busy = flow.picking || flow.inspecting || operation !== null
  const canRetry = flow.retryInspect !== null || flow.retryRequest !== null
  const showDefault = info.source === 'bootstrap' && info.current !== info.defaultRoot
  return (
    <>
      {flow.actionAlert !== null ? (
        <Stack gap={2}>
          <ErrorNote text={flow.actionAlert} />
          {canRetry ? (
            <Row wrap>
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onRetry}>
                {label('settings.storage.retry')}
              </Button>
            </Row>
          ) : null}
        </Stack>
      ) : null}
      <Row wrap>
        <Button
          ref={chooseRef}
          type="button"
          size="sm"
          disabled={busy}
          aria-busy={busy || undefined}
          onClick={onChoose}
        >
          {label('settings.storage.chooseFolder')}
        </Button>
        {showDefault ? (
          <Button
            ref={useDefaultRef}
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={onUseDefault}
          >
            {label('settings.storage.useDefault')}
          </Button>
        ) : null}
      </Row>
    </>
  )
}

function StorageFlowArea({
  info,
  flow,
  operation,
  choiceRef,
  pendingRef,
  chooseRef,
  useDefaultRef,
  onChoose,
  onUseDefault,
  onRetry,
  onSelectChoice,
  onContinueChoice,
  onCancelChoice,
  onRestart,
  onCancelMove
}: StorageLoadedProps): React.JSX.Element | null {
  const pending = info.pendingMove
  if (!pending && info.source === 'env' && flow.actionAlert === null) return null
  const progress = storageProgressLabel(flow, operation)
  return (
    <div className="flex min-w-0 flex-col gap-3 border-t border-border/60 pt-3">
      {progress !== null ? (
        <p role="status" className="text-muted-foreground">
          {progress}
        </p>
      ) : null}
      {pending ? (
        <StoragePendingMove
          pending={pending}
          envOverride={info.source === 'env'}
          busy={operation !== null}
          operation={operation}
          error={flow.pendingAlert}
          headingRef={pendingRef}
          onRestart={onRestart}
          onCancel={onCancelMove}
        />
      ) : info.source === 'env' ? (
        flow.actionAlert !== null ? (
          <ErrorNote text={flow.actionAlert} />
        ) : null
      ) : flow.inspection ? (
        <StorageChoice
          inspection={flow.inspection.inspection}
          selected={flow.inspection.choice}
          stale={flow.inspection.stale}
          busy={operation !== null || flow.picking || flow.inspecting}
          error={flow.choiceAlert}
          headingRef={choiceRef}
          onSelect={onSelectChoice}
          onContinue={onContinueChoice}
          onCancel={onCancelChoice}
        />
      ) : (
        <StorageIdleActions
          info={info}
          flow={flow}
          operation={operation}
          chooseRef={chooseRef}
          useDefaultRef={useDefaultRef}
          onChoose={onChoose}
          onUseDefault={onUseDefault}
          onRetry={onRetry}
        />
      )}
    </div>
  )
}

function StorageLoaded({
  info,
  flow,
  operation,
  ...handlers
}: StorageLoadedProps): React.JSX.Element {
  return (
    <>
      <InfoRow title={label('settings.storage.current')} container="storage">
        <StoragePath>{info.current}</StoragePath>
      </InfoRow>
      <InfoRow title={label('settings.storage.source')} container="storage">
        {sourceLabel(info.source)}
      </InfoRow>
      <p className="text-muted-foreground">{label('settings.storage.detail')}</p>
      {info.source === 'env' ? (
        <p className="text-muted-foreground">{label('settings.storage.envNotice')}</p>
      ) : null}
      <StorageFlowArea info={info} flow={flow} operation={operation} {...handlers} />
    </>
  )
}

function StorageSettingsView(props: StorageViewProps): React.JSX.Element {
  const { info, loading, loadError, announcement, fallbackRef } = props
  const showError = !loading && (loadError !== null || info === null)
  return (
    <SettingsFocusSection
      title={label('settings.storage.title')}
      containerClass="@container/storage"
      focusRef={fallbackRef}
      stacked
      announcement={announcement}
    >
      {loading ? (
        <p role="status" className="text-muted-foreground">
          {label('settings.storage.loading')}
        </p>
      ) : null}
      {showError ? <StorageLoadError error={loadError} onRetry={props.onRetryLoad} /> : null}
      {!loading && !showError && info !== null ? <StorageLoaded {...props} info={info} /> : null}
    </SettingsFocusSection>
  )
}

/** Storage location settings: current folder, move flow and pending restart actions. */
export function StorageSettings(): React.JSX.Element {
  const storageInfo = useAppStore((state) => state.storageInfo)
  const storageLoading = useAppStore((state) => state.storageLoading)
  const storageLoadError = useAppStore((state) => state.storageLoadError)
  const storageOperation = useAppStore((state) => state.storageOperation)
  const loadStorage = useAppStore((state) => state.loadStorage)
  const flowRef = useRef<StorageFlowState>(INITIAL_FLOW)
  const [flow, setFlow] = useState<StorageFlowState>(INITIAL_FLOW)
  const [announcement, setAnnouncement] = useState('')
  const alive = useRef(true)
  const { choiceRef, pendingRef, chooseRef, useDefaultRef, fallbackRef, request } =
    useStorageFocus()
  const ctx: StorageFlowContext = {
    alive: () => alive.current,
    getFlow: () => flowRef.current,
    patch: (patch) => {
      flowRef.current = { ...flowRef.current, ...patch }
      setFlow(flowRef.current)
    },
    focus: request,
    announce: (text) => setAnnouncement(text)
  }
  useEffect(() => {
    alive.current = true
    void loadStorage()
    return () => {
      alive.current = false
    }
  }, [loadStorage])
  const loading = storageLoading || (storageInfo === null && storageLoadError === null)
  return (
    <StorageSettingsView
      info={storageInfo}
      loading={loading}
      loadError={storageLoadError}
      operation={storageOperation}
      flow={flow}
      announcement={announcement}
      choiceRef={choiceRef}
      pendingRef={pendingRef}
      chooseRef={chooseRef}
      useDefaultRef={useDefaultRef}
      fallbackRef={fallbackRef}
      onRetryLoad={() => void loadStorage()}
      onChoose={() => void pickStorageFolder(ctx)}
      onUseDefault={() => void pickDefaultStorageLocation(ctx)}
      onRetry={() => void retryStorageAction(ctx)}
      onSelectChoice={(choice) => selectExistingChoice(ctx, choice)}
      onContinueChoice={() => void continueExistingChoice(ctx)}
      onCancelChoice={() => cancelExistingChoice(ctx)}
      onRestart={() => void restartStorageApp(ctx)}
      onCancelMove={() => void cancelPendingStorageMove(ctx)}
    />
  )
}
