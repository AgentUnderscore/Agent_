import { label } from '../../../../shared/labels'
import type { MemorySettings } from '../../../../shared/memory-settings'
import { MetaText, Stack, Title } from '@/components/common'
import { ConfirmDialog } from '@/components/settings/confirm-dialog'

function ProviderSummary({
  title,
  settings
}: {
  title: string
  settings: MemorySettings
}): React.JSX.Element {
  return (
    <Stack gap={1} className="min-w-0">
      <Title as="h3">{title}</Title>
      <MetaText as="p" wrap>
        {label('settings.memory.consentEndpoint', { endpoint: settings.endpoint })}
      </MetaText>
      <MetaText as="p" wrap>
        {label('settings.memory.consentModel', { model: settings.model })}
      </MetaText>
      <MetaText as="p" wrap>
        {label('settings.memory.consentDimensions', { dimensions: settings.dimensions })}
      </MetaText>
    </Stack>
  )
}

/**
 * Confirm rebuilding semantic memory for changed embedding settings, showing the
 * frozen old and new provider, record count and cancellation effect.
 * @chrome confirm - Confirm an embedding index rebuild.
 * @surface memory.rebuild-consent - Confirm rebuilding semantic memory for changed embedding settings.
 */
export function MemoryRebuildDialog({
  open,
  count,
  oldSettings,
  newSettings,
  pending,
  error,
  onConfirm,
  onCancel
}: {
  open: boolean
  count: number
  oldSettings: MemorySettings
  newSettings: MemorySettings
  pending: boolean
  error: string | null
  onConfirm: () => void
  onCancel: () => void
}): React.JSX.Element {
  return (
    <ConfirmDialog
      open={open}
      title={label('settings.memory.consentTitle')}
      description={label('settings.memory.consentDescription', { count })}
      confirmLabel={label(
        pending ? 'settings.memory.consentPending' : 'settings.memory.consentConfirm'
      )}
      cancelLabel={label('settings.memory.consentCancel')}
      pending={pending}
      error={error}
      scrollable
      onConfirm={() => {
        if (!pending) onConfirm()
      }}
      onOpenChange={(next) => {
        if (next || pending) return
        onCancel()
      }}
    >
      <Stack gap={3}>
        <ProviderSummary title={label('settings.memory.consentOld')} settings={oldSettings} />
        <ProviderSummary title={label('settings.memory.consentNew')} settings={newSettings} />
        <MetaText as="p" wrap>
          {label('settings.memory.consentCancelDetail')}
        </MetaText>
      </Stack>
    </ConfirmDialog>
  )
}
