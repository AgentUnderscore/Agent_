import { useId } from 'react'
import { label, type LabelKey } from '../../../../shared/labels'
import {
  SCREEN_EXFIL_THRESHOLDS,
  SCREEN_PROBABILITY_THRESHOLDS,
  type ScreenCheckInfo,
  type ScreenSettings as ScreenSettingsValue,
  type ScreenSettingsPatch,
  type ScreenThresholdKey,
  type ScreenThresholds
} from '../../../../shared/screen-settings'
import { HintText, MetaText, SelectField, Stack, ToggleSwitch } from '@/components/common'
import type { SelectOption } from '@/components/common/select-field'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { useAppStore } from '@/stores/app-store'
import { SettingsRow } from './settings-row'
import { SettingsSection } from './settings-section'

type Field = 'enabled' | 'deterministic' | 'jev' | ScreenThresholdKey | `check:${string}`
type Change = (field: Field, write: () => Promise<void>, saved: () => boolean) => void
type Controls = {
  id: string
  pending: boolean
  error: Field | null
  change: Change
}
type ThresholdKind = 'probability' | 'exfil'

const JEV_THRESHOLDS: ReadonlyArray<{
  key: ScreenThresholdKey
  title: LabelKey
  detail: LabelKey
  kind: ThresholdKind
}> = [
  {
    key: 'jevCombined',
    title: 'settings.screen.jevCombined',
    detail: 'settings.screen.jevCombinedDetail',
    kind: 'probability'
  },
  {
    key: 'jevInjection',
    title: 'settings.screen.jevInjection',
    detail: 'settings.screen.jevInjectionDetail',
    kind: 'probability'
  },
  {
    key: 'jevSteering',
    title: 'settings.screen.jevSteering',
    detail: 'settings.screen.jevSteeringDetail',
    kind: 'probability'
  },
  {
    key: 'jevExfil',
    title: 'settings.screen.jevExfil',
    detail: 'settings.screen.jevExfilDetail',
    kind: 'exfil'
  }
]

function saveError(field: Field, error: Field | null): React.ReactNode {
  if (error !== field) return null
  return (
    <div role="alert">
      <HintText tone="danger" className="p-0">
        {label('settings.screen.saveError')}
      </HintText>
    </div>
  )
}

function optionLabel(kind: ThresholdKind, value: number): string {
  if (kind === 'exfil') return label('settings.screen.exfilOption', { value })
  const percent = Math.round(value * 1000) / 10
  return label('settings.screen.probabilityOption', { value: percent })
}

function thresholdOptions(kind: ThresholdKind, current: number): SelectOption[] {
  const offered: readonly number[] =
    kind === 'probability' ? SCREEN_PROBABILITY_THRESHOLDS : SCREEN_EXFIL_THRESHOLDS
  const values = offered.includes(current) ? [...offered] : [...offered, current]
  return values.map((value) => ({ value: String(value), label: optionLabel(kind, value) }))
}

function thresholdPatch(key: ScreenThresholdKey, value: number): ScreenSettingsPatch {
  return { thresholds: { [key]: value } as Partial<ScreenThresholds> }
}

function TogglePreference({
  descriptionId,
  title,
  detail,
  checked,
  disabled,
  error,
  onChange
}: {
  descriptionId: string
  title: string
  detail: string
  checked: boolean
  disabled: boolean
  error: React.ReactNode
  onChange: () => void
}): React.JSX.Element {
  return (
    <div>
      <div id={descriptionId}>
        <SettingsRow title={title} detail={detail}>
          <ToggleSwitch
            checked={checked}
            disabled={disabled}
            labelText={title}
            describedBy={descriptionId}
            onChange={onChange}
          />
        </SettingsRow>
      </div>
      {error}
    </div>
  )
}

function ThresholdRow({
  id,
  thresholdKey,
  titleKey,
  detailKey,
  kind,
  value,
  disabled,
  controls
}: {
  id: string
  thresholdKey: ScreenThresholdKey
  titleKey: LabelKey
  detailKey: LabelKey
  kind: ThresholdKind
  value: number
  disabled: boolean
  controls: Controls
}): React.JSX.Element {
  const title = label(titleKey)
  const descriptionId = `${id}-${thresholdKey}`
  const options = thresholdOptions(kind, value)
  return (
    <div>
      <div id={descriptionId} className="[&>div]:flex-col @[480px]/screen:[&>div]:flex-row">
        <SettingsRow title={title} detail={label(detailKey)}>
          <SelectField
            size="sm"
            value={String(value)}
            disabled={disabled}
            ariaLabel={title}
            describedBy={descriptionId}
            className="w-48 max-w-full shrink-0"
            options={options}
            onChange={(next) => {
              if (!options.some((option) => option.value === next)) return
              const numeric = Number(next)
              controls.change(
                thresholdKey,
                () => useAppStore.getState().setScreen(thresholdPatch(thresholdKey, numeric)),
                () => useAppStore.getState().screen.thresholds[thresholdKey] === numeric
              )
            }}
          />
        </SettingsRow>
      </div>
      {saveError(thresholdKey, controls.error)}
    </div>
  )
}

function groupedChecks(
  checks: ScreenCheckInfo[]
): Array<{ check: ScreenCheckInfo; index: number }> {
  const groups = new Map<string, Array<{ check: ScreenCheckInfo; index: number }>>()
  checks.forEach((check, index) => {
    const list = groups.get(check.category) ?? []
    list.push({ check, index })
    groups.set(check.category, list)
  })
  return [...groups.values()].flat()
}

function CheckRow({
  check,
  index,
  id,
  disabled,
  listedDisabled,
  controls
}: {
  check: ScreenCheckInfo
  index: number
  id: string
  disabled: boolean
  listedDisabled: boolean
  controls: Controls
}): React.JSX.Element {
  const field: Field = `check:${check.id}`
  const name = label('settings.screen.checkLabel', { id: check.id })
  const descriptionId = `${id}-check-${index}`
  const confidence = label('settings.screen.checkConfidence', {
    confidence: `${Math.round(check.confidence * 100)}%`
  })
  return (
    <div className="border-b border-border/60 py-3 last:border-b-0">
      <div id={descriptionId} className="break-words">
        <SettingsRow title={check.id} detail={check.description}>
          <ToggleSwitch
            checked={!listedDisabled}
            disabled={disabled}
            labelText={name}
            describedBy={descriptionId}
            onChange={() => {
              const current = useAppStore.getState().screen.disabledChecks
              const wasDisabled = current.includes(check.id)
              const next = wasDisabled
                ? current.filter((item) => item !== check.id)
                : [...current.filter((item) => item !== check.id), check.id]
              controls.change(
                field,
                () => useAppStore.getState().setScreen({ disabledChecks: next }),
                () =>
                  useAppStore.getState().screen.disabledChecks.includes(check.id) === !wasDisabled
              )
            }}
          />
        </SettingsRow>
        <MetaText as="p" wrap className="mt-1">
          {check.category} · {confidence}
        </MetaText>
      </div>
      {saveError(field, controls.error)}
    </div>
  )
}

function ChecksBlock({
  id,
  controls,
  screen,
  checks,
  loaded,
  error
}: {
  id: string
  controls: Controls
  screen: ScreenSettingsValue
  checks: ScreenCheckInfo[]
  loaded: boolean
  error: string | null
}): React.JSX.Element {
  const disabled = controls.pending || !screen.enabled || !screen.deterministic
  const rows = groupedChecks(checks)
  const empty = loaded && checks.length === 0 && error === null
  return (
    <>
      <Separator className="my-1" />
      <div className="font-medium">{label('settings.screen.checks')}</div>
      {error !== null ? (
        <div role="alert">
          <HintText tone="danger" className="p-0">
            {label('settings.screen.checksLoadError')}
          </HintText>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void useAppStore.getState().loadScreenChecks()}
          >
            {label('settings.screen.checksRetry')}
          </Button>
        </div>
      ) : null}
      {!loaded && error === null ? (
        <MetaText as="p" role="status" wrap>
          {label('settings.screen.checksLoading')}
        </MetaText>
      ) : null}
      {empty ? (
        <MetaText as="p" wrap>
          {label('settings.screen.checksEmpty')}
        </MetaText>
      ) : null}
      {checks.length > 0 ? (
        <Stack gap={0}>
          {rows.map(({ check, index }) => (
            <CheckRow
              key={check.id}
              check={check}
              index={index}
              id={id}
              disabled={disabled}
              listedDisabled={screen.disabledChecks.includes(check.id)}
              controls={controls}
            />
          ))}
        </Stack>
      ) : null}
    </>
  )
}

function MasterSection({
  controls,
  screen
}: {
  controls: Controls
  screen: ScreenSettingsValue
}): React.JSX.Element {
  return (
    <SettingsSection title={label('settings.screen.section')}>
      <TogglePreference
        descriptionId={`${controls.id}-enabled`}
        title={label('settings.screen.enabled')}
        detail={label('settings.screen.enabledDetail')}
        checked={screen.enabled}
        disabled={controls.pending}
        error={saveError('enabled', controls.error)}
        onChange={() => {
          const next = !screen.enabled
          controls.change(
            'enabled',
            () => useAppStore.getState().setScreen({ enabled: next }),
            () => useAppStore.getState().screen.enabled === next
          )
        }}
      />
    </SettingsSection>
  )
}

function DeterministicSection({
  controls,
  screen,
  checks,
  loaded,
  checksError
}: {
  controls: Controls
  screen: ScreenSettingsValue
  checks: ScreenCheckInfo[]
  loaded: boolean
  checksError: string | null
}): React.JSX.Element {
  const detectorDisabled = controls.pending || !screen.enabled
  const dependentDisabled = detectorDisabled || !screen.deterministic
  return (
    <SettingsSection title={label('settings.screen.deterministicSection')}>
      <TogglePreference
        descriptionId={`${controls.id}-deterministic`}
        title={label('settings.screen.deterministic')}
        detail={label('settings.screen.deterministicDetail')}
        checked={screen.deterministic}
        disabled={detectorDisabled}
        error={saveError('deterministic', controls.error)}
        onChange={() => {
          const next = !screen.deterministic
          controls.change(
            'deterministic',
            () => useAppStore.getState().setScreen({ deterministic: next }),
            () => useAppStore.getState().screen.deterministic === next
          )
        }}
      />
      <Separator className="my-1" />
      <ThresholdRow
        id={controls.id}
        thresholdKey="deterministicFinding"
        titleKey="settings.screen.deterministicFinding"
        detailKey="settings.screen.deterministicFindingDetail"
        kind="probability"
        value={screen.thresholds.deterministicFinding}
        disabled={dependentDisabled}
        controls={controls}
      />
      <ChecksBlock
        id={controls.id}
        controls={controls}
        screen={screen}
        checks={checks}
        loaded={loaded}
        error={checksError}
      />
    </SettingsSection>
  )
}

function JevSection({
  controls,
  screen
}: {
  controls: Controls
  screen: ScreenSettingsValue
}): React.JSX.Element {
  const detectorDisabled = controls.pending || !screen.enabled
  const dependentDisabled = detectorDisabled || !screen.jev
  return (
    <SettingsSection title={label('settings.screen.jevSection')}>
      <TogglePreference
        descriptionId={`${controls.id}-jev`}
        title={label('settings.screen.jev')}
        detail={label('settings.screen.jevDetail')}
        checked={screen.jev}
        disabled={detectorDisabled}
        error={saveError('jev', controls.error)}
        onChange={() => {
          const next = !screen.jev
          controls.change(
            'jev',
            () => useAppStore.getState().setScreen({ jev: next }),
            () => useAppStore.getState().screen.jev === next
          )
        }}
      />
      <Separator className="my-1" />
      {JEV_THRESHOLDS.map((threshold) => (
        <ThresholdRow
          key={threshold.key}
          id={controls.id}
          thresholdKey={threshold.key}
          titleKey={threshold.title}
          detailKey={threshold.detail}
          kind={threshold.kind}
          value={screen.thresholds[threshold.key]}
          disabled={dependentDisabled}
          controls={controls}
        />
      ))}
    </SettingsSection>
  )
}

/** Screen prompts for injection: detector switches, review thresholds and deterministic checks. */
export function ScreenSettings(): React.JSX.Element {
  const screen = useAppStore((state) => state.screen)
  const checks = useAppStore((state) => state.screenChecks)
  const checksLoaded = useAppStore((state) => state.screenChecksLoaded)
  const checksError = useAppStore((state) => state.screenChecksError)
  const loaded = useAppStore((state) => state.screenLoaded)
  const savePending = useAppStore((state) => state.screenSavePending)
  const saveError = useAppStore((state) => state.screenSaveError)
  const id = useId()

  const change: Change = async (field, write, saved) => {
    if (useAppStore.getState().screenSavePending !== null) return
    useAppStore.getState().setScreenSaveState(field, null)
    try {
      await write()
      const failed = !saved()
      useAppStore.getState().setScreenSaveState(null, failed ? field : null)
    } catch {
      useAppStore.getState().setScreenSaveState(null, field)
    }
  }
  const pending = savePending !== null
  const controls = {
    id,
    pending: pending || !loaded,
    error: saveError as Field | null,
    change
  }

  return (
    <div className="@container/screen" aria-busy={pending || !loaded}>
      <Stack gap={4}>
        {!loaded ? (
          <MetaText as="p" role="status" wrap>
            {label('settings.screen.loading')}
          </MetaText>
        ) : null}
        <MasterSection controls={controls} screen={screen} />
        <DeterministicSection
          controls={controls}
          screen={screen}
          checks={checks}
          loaded={checksLoaded}
          checksError={checksError}
        />
        <JevSection controls={controls} screen={screen} />
      </Stack>
    </div>
  )
}
