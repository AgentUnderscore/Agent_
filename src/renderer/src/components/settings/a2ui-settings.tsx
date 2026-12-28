import { useId, useState } from 'react'
import { label, type LabelKey } from '../../../../shared/labels'
import type { A2uiChooserThreshold } from '../../../../shared/a2ui-settings'
import { HintText, MetaText, SelectField, Stack, ToggleSwitch } from '@/components/common'
import { Separator } from '@/components/ui/separator'
import { isModuleEnabled } from '@/plugins/registry'
import { useModules, type ResolvedModule } from '@/plugins/use-modules'
import { useAppStore } from '@/stores/app-store'
import { SettingsRow } from './settings-row'
import { SettingsSection } from './settings-section'

type Preference = 'surfaces' | 'chooser' | 'threshold'
type Change = (field: Preference, write: () => Promise<void>, saved: () => boolean) => void
type Controls = {
  id: string
  disabled: boolean
  error: Preference | null
  change: Change
}

const THRESHOLD_CHOICES: ReadonlyArray<
  readonly [value: string, threshold: A2uiChooserThreshold, labelKey: LabelKey]
> = [
  ['0.4', 0.4, 'settings.a2ui.thresholdLenient'],
  ['0.55', 0.55, 'settings.a2ui.thresholdBalanced'],
  ['0.7', 0.7, 'settings.a2ui.thresholdConfident'],
  ['0.85', 0.85, 'settings.a2ui.thresholdStrict']
]

const THRESHOLDS = new Map<string, A2uiChooserThreshold>(
  THRESHOLD_CHOICES.map(([value, threshold]) => [value, threshold])
)

const THRESHOLD_OPTIONS = THRESHOLD_CHOICES.map(([value, , labelKey]) => ({
  value,
  label: label(labelKey)
}))

function saveError(visible: boolean): React.ReactNode {
  return visible ? (
    <div role="alert">
      <HintText tone="danger" className="p-0">
        {label('settings.a2ui.saveError')}
      </HintText>
    </div>
  ) : null
}

function surfacesSection(module: ResolvedModule | undefined, controls: Controls): React.ReactNode {
  const { id, disabled, error, change } = controls
  return (
    <SettingsSection title={label('settings.a2ui.surfaces')}>
      {module ? (
        <div>
          <div id={`${id}-surfaces`}>
            <SettingsRow
              title={label('settings.a2ui.surfacesLabel')}
              detail={label('settings.a2ui.surfacesDetail')}
            >
              <ToggleSwitch
                checked={module.enabled}
                disabled={disabled}
                labelText={label('settings.a2ui.surfacesLabel')}
                describedBy={`${id}-surfaces`}
                onChange={() => {
                  const next = !module.enabled
                  change(
                    'surfaces',
                    () => useAppStore.getState().setModuleEnabled('a2ui', next),
                    () =>
                      isModuleEnabled(module.module, useAppStore.getState().moduleOverrides) ===
                      next
                  )
                }}
              />
            </SettingsRow>
          </div>
          {saveError(error === 'surfaces')}
        </div>
      ) : (
        <MetaText>{label('modules.none')}</MetaText>
      )}
    </SettingsSection>
  )
}

function chooserSection(controls: Controls, chooser: boolean, threshold: number): React.ReactNode {
  const { id, disabled, error, change } = controls
  return (
    <SettingsSection title={label('settings.a2ui.chooserSection')}>
      <div id={`${id}-chooser`}>
        <SettingsRow
          title={label('settings.a2ui.chooser')}
          detail={label('settings.a2ui.chooserDetail')}
        >
          <ToggleSwitch
            checked={chooser}
            disabled={disabled}
            labelText={label('settings.a2ui.chooser')}
            describedBy={`${id}-chooser`}
            onChange={() =>
              change(
                'chooser',
                () => useAppStore.getState().setA2uiChooser(!chooser),
                () => useAppStore.getState().a2uiChooser === !chooser
              )
            }
          />
        </SettingsRow>
      </div>
      {saveError(error === 'chooser')}
      <Separator className="my-1" />
      <div id={`${id}-threshold`} className="[&>div]:flex-col @[480px]/a2ui:[&>div]:flex-row">
        <SettingsRow
          title={label('settings.a2ui.threshold')}
          detail={label('settings.a2ui.thresholdDetail')}
        >
          <SelectField
            size="sm"
            value={String(threshold)}
            disabled={disabled || !chooser}
            ariaLabel={label('settings.a2ui.threshold')}
            describedBy={`${id}-threshold`}
            className="w-48 max-w-full shrink-0"
            options={THRESHOLD_OPTIONS}
            onChange={(value) => {
              const next = THRESHOLDS.get(value)
              if (next === undefined) return
              change(
                'threshold',
                () => useAppStore.getState().setA2uiChooserThreshold(next),
                () => useAppStore.getState().a2uiChooserThreshold === next
              )
            }}
          />
        </SettingsRow>
      </div>
      {saveError(error === 'threshold')}
      <MetaText as="p" wrap>
        {label('settings.a2ui.chooserModel')}: {label('settings.a2ui.chooserModelDetail')}
      </MetaText>
    </SettingsSection>
  )
}

/** Configure inline A2UI rendering, widget confidence and workspace guidance. */
export function A2uiSettings(): React.JSX.Element {
  const module = useModules().find((item) => item.module.id === 'a2ui')
  const chooser = useAppStore((state) => state.a2uiChooser)
  const threshold = useAppStore((state) => state.a2uiChooserThreshold)
  const [pending, setPending] = useState<Preference | null>(null)
  const [error, setError] = useState<Preference | null>(null)
  const id = useId()

  const change: Change = async (field, write, saved) => {
    if (pending !== null) return
    setPending(field)
    setError(null)
    try {
      await write()
      if (!saved()) setError(field)
    } catch {
      setError(field)
    } finally {
      setPending(null)
    }
  }
  const controls = { id, disabled: pending !== null, error, change }

  return (
    <div className="@container/a2ui" aria-busy={pending !== null}>
      <Stack gap={4}>
        <MetaText as="p" wrap>
          {label('settings.a2ui.description')}
        </MetaText>
        {surfacesSection(module, controls)}
        {chooserSection(controls, chooser, threshold)}
        <SettingsSection title={label('settings.a2ui.guidanceSection')}>
          <div className="font-medium">{label('settings.a2ui.guidance')}</div>
          <MetaText as="p" wrap>
            {label('settings.a2ui.guidanceDetail')}
          </MetaText>
          <MetaText as="p" wrap>
            {label('settings.a2ui.guidanceRefresh')}
          </MetaText>
        </SettingsSection>
      </Stack>
    </div>
  )
}
