import { useEffect, useRef, useState } from 'react'
import { label } from '../../../../shared/labels'
import type {
  MemorySettingsSaveInput,
  MemorySettingsState
} from '../../../../shared/memory-settings'
import { MetaText, Row, Stack } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { useAppStore } from '@/stores/app-store'
import type { MemorySettingsActionResult } from '@/stores/app-state'
import { MemoryRebuildDialog } from './memory-rebuild-dialog'
import { MemorySettingsCandidates } from './memory-settings-candidates'
import { MemoryProviderFields, MemorySemanticRecall } from './memory-settings-fields'
import { MemorySettingsStatus } from './memory-settings-status'
import { SettingsFocusSection, SettingsSaveActions } from './settings-section'
import {
  useMemorySettings,
  useMemorySettingsFocus,
  type MemorySettingsFocus
} from './use-memory-settings'
import { ErrorNote } from './updates-settings-rows'

function MemoryLoadError({
  detail,
  onRetry
}: {
  detail: string | null
  onRetry: () => void
}): React.JSX.Element {
  return (
    <Stack gap={2}>
      <ErrorNote text={label('settings.memory.loadError')} detail={detail} />
      <Row wrap>
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          {label('settings.memory.retry')}
        </Button>
      </Row>
    </Stack>
  )
}

function MemorySettingsLoaded({
  state,
  saving,
  save,
  saveFailed,
  clearSaveError,
  setAnnouncement,
  focus
}: {
  state: MemorySettingsState
  saving: boolean
  save: (input: MemorySettingsSaveInput) => Promise<MemorySettingsActionResult>
  saveFailed: boolean
  clearSaveError: () => void
  setAnnouncement: (text: string) => void
  focus: MemorySettingsFocus
}): React.JSX.Element {
  const controller = useMemorySettings(
    state,
    saving,
    save,
    saveFailed,
    clearSaveError,
    setAnnouncement,
    focus
  )
  const { loaded, draft, errors, consent } = controller
  return (
    <>
      <Stack gap={3}>
        <MemorySemanticRecall
          enabled={draft.embeddingsEnabled}
          disabled={controller.disabled}
          onChange={controller.toggleSemantic}
        />
        <Separator />
        <MemoryProviderFields
          draft={draft}
          errors={errors}
          disabled={controller.disabled}
          apiKeyConfigured={loaded.apiKeyConfigured}
          keySource={loaded.keySource}
          onChange={controller.changeField}
          onToggleClearKey={controller.toggleClearKey}
        />
        <Separator />
        <Stack gap={2}>
          <Row wrap>
            <SettingsSaveActions
              saveRef={controller.saveRef}
              saving={controller.saving}
              saveDisabled={!controller.canSave}
              secondaryDisabled={!controller.canDiscard}
              saveLabel={label('settings.memory.save')}
              savingLabel={label('settings.memory.saving')}
              secondaryLabel={label('settings.memory.discard')}
              onSave={controller.save}
              onSecondary={controller.discard}
            />
          </Row>
          {controller.saveFailed ? <ErrorNote text={label('settings.memory.saveError')} /> : null}
        </Stack>
        <Separator />
        <MemorySettingsStatus state={loaded} />
      </Stack>
      {consent ? (
        <MemoryRebuildDialog
          open
          count={consent.count}
          oldSettings={consent.oldSettings}
          newSettings={consent.newSettings}
          pending={controller.consentPending}
          error={controller.consentError}
          onConfirm={() => void controller.confirmConsent()}
          onCancel={controller.cancelConsent}
        />
      ) : null}
    </>
  )
}

/** Memory embedding settings, semantic recall switch and read-only index diagnostics. */
export function MemorySettings(): React.JSX.Element {
  const memorySettings = useAppStore((state) => state.memorySettings)
  const loadingState = useAppStore((state) => state.memorySettingsLoading)
  const loadError = useAppStore((state) => state.memorySettingsLoadError)
  const saving = useAppStore((state) => state.memorySettingsSaving)
  const saveError = useAppStore((state) => state.memorySettingsSaveError)
  const revision = useAppStore((state) => state.memorySettingsRevision)
  const loadMemorySettings = useAppStore((state) => state.loadMemorySettings)
  const saveMemorySettings = useAppStore((state) => state.saveMemorySettings)
  const clearSaveError = useAppStore((state) => state.clearMemorySettingsSaveError)
  const focusRef = useRef<HTMLDivElement | null>(null)
  const focus = useMemorySettingsFocus(focusRef)
  const [announcement, setAnnouncement] = useState('')

  useEffect(() => {
    void loadMemorySettings()
  }, [loadMemorySettings])

  const loading = loadingState || (memorySettings === null && loadError === null)
  const failed = !loading && loadError !== null
  const ready = !loading && !failed && memorySettings !== null

  return (
    <SettingsFocusSection
      title={label('settings.memory.title')}
      containerClass="@container/memory"
      focusRef={focusRef}
      stacked
      announcement={announcement}
    >
      {loading ? (
        <MetaText as="p" role="status" wrap>
          {label('settings.memory.loading')}
        </MetaText>
      ) : null}
      {failed ? (
        <MemoryLoadError detail={loadError} onRetry={() => void loadMemorySettings()} />
      ) : null}
      {ready ? (
        <MemorySettingsLoaded
          key={revision}
          state={memorySettings}
          saving={saving}
          save={saveMemorySettings}
          saveFailed={saveError !== null}
          clearSaveError={clearSaveError}
          setAnnouncement={setAnnouncement}
          focus={focus}
        />
      ) : null}
      <Separator />
      <MemorySettingsCandidates />
    </SettingsFocusSection>
  )
}
