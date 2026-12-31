import { describe, expect, it } from 'vitest'
import { label } from '../../../../shared/labels'
import type { RoomAdapterInfo } from '../../../../shared/harness/room'
import type { RuntimeCapabilities } from '../../../../shared/harness/runtime'
import {
  advertisedModes,
  fastModeState,
  modeFieldVisible,
  modeLabel,
  roomAdapterLabel,
  rowModeUnavailable,
  selectableModes,
  type ParticipantDraft,
  type RoomAdapterCatalog
} from './room-participant-options'
import { blankParticipantDraft, buildRoomInput, participantRowValid } from './room-create-model'

const BASE_CAPABILITIES: RuntimeCapabilities = {
  steer: true,
  queue: true,
  approvals: true,
  questions: true,
  resume: true,
  modelSelection: false,
  reasoningEffort: false,
  fastMode: false,
  modes: [],
  configOptions: {},
  compact: true,
  fork: true,
  diff: true,
  streaming: 'token',
  sandbox: 'host'
}

function adapter(
  id: string,
  capabilities: Partial<RuntimeCapabilities> = {},
  models?: RoomAdapterInfo['models']
): RoomAdapterInfo {
  return {
    id,
    capabilities: { ...BASE_CAPABILITIES, ...capabilities },
    ...(models ? { models } : {})
  }
}

function catalog(adapters: RoomAdapterInfo[]): RoomAdapterCatalog {
  return { adapters, loading: false, error: null }
}

function row(patch: Partial<ParticipantDraft> = {}): ParticipantDraft {
  return { ...blankParticipantDraft(0), name: 'Builder', adapterId: 'claude', ...patch }
}

describe('room adapter and mode labels', () => {
  it('maps Claude, ACP profiles, known modes and unknown advertised modes', () => {
    expect(roomAdapterLabel('claude')).toBe('Claude')
    expect(roomAdapterLabel('acp:agy')).toBe(label('rooms.adapter.acp', { id: 'agy' }))
    expect(roomAdapterLabel('custom')).toBe('custom')
    expect(modeLabel('acceptEdits')).toBe('Accept edits')
    expect(modeLabel('plan')).toBe('Plan')
    expect(modeLabel('bypassCustom')).toBe('bypassCustom')
  })

  it('deduplicates advertised modes and omits the synthetic default entry', () => {
    const info = adapter('claude', {
      modes: ['default', 'plan', 'acceptEdits', 'plan', '', 'custom']
    })
    expect(advertisedModes(info)).toEqual(['default', 'plan', 'acceptEdits', 'custom'])
    expect(selectableModes(info)).toEqual(['plan', 'acceptEdits', 'custom'])
    expect(advertisedModes(undefined)).toEqual([])
  })

  it('shows the mode field only with multiple advertised modes or a stale selection', () => {
    const single = adapter('claude', { modes: ['plan'] })
    const multiple = adapter('claude', { modes: ['acceptEdits', 'plan'] })
    expect(modeFieldVisible(row(), single)).toBe(false)
    expect(modeFieldVisible(row({ mode: 'plan' }), single)).toBe(false)
    expect(modeFieldVisible(row({ mode: 'acceptEdits' }), single)).toBe(true)
    expect(modeFieldVisible(row(), multiple)).toBe(true)
    expect(modeFieldVisible(row(), undefined)).toBe(false)
  })

  it('flags stale modes against the selected adapter', () => {
    const info = adapter('claude', { modes: ['acceptEdits', 'plan'] })
    expect(rowModeUnavailable(row(), info)).toBe(false)
    expect(rowModeUnavailable(row({ mode: 'plan' }), info)).toBe(false)
    expect(rowModeUnavailable(row({ mode: 'bypass' }), info)).toBe(true)
    expect(rowModeUnavailable(row({ mode: 'bypass' }), undefined)).toBe(false)
  })
})

describe('fast mode state', () => {
  const fast = { fastMode: true }

  it('offers fast mode when the adapter supports it without models', () => {
    expect(fastModeState(row(), adapter('claude', fast))).toEqual({
      included: true,
      enabled: true
    })
    expect(fastModeState(row(), adapter('claude'))).toEqual({
      included: false,
      enabled: false
    })
  })

  it('enables fast mode for a priority service tier or supportsFastMode', () => {
    const models = [
      {
        id: 'priority',
        name: 'Priority',
        serviceTiers: [{ id: 'priority', name: 'Fast' }]
      },
      { id: 'supports', name: 'Supports', supportsFastMode: true },
      { id: 'neither', name: 'Neither', serviceTiers: [{ id: 'standard', name: 'Std' }] }
    ]
    const info = adapter('claude', fast, models)
    expect(fastModeState(row({ model: 'priority' }), info).enabled).toBe(true)
    expect(fastModeState(row({ model: 'supports' }), info).enabled).toBe(true)
    expect(fastModeState(row({ model: 'neither' }), info).enabled).toBe(false)
    expect(fastModeState(row({ model: '' }), info).enabled).toBe(false)
  })
})

describe('create payload validation', () => {
  const claude = adapter('claude', {
    modelSelection: true,
    fastMode: true,
    modes: ['acceptEdits', 'plan']
  })

  it('omits an empty mode and serializes an advertised mode exactly', () => {
    const input = catalog([claude])
    expect(participantRowValid(row(), input)).toBe(true)
    expect(buildRoomInput('Room', 'code', '', [row()], input).participants).toEqual([
      { name: 'Builder', adapterId: 'claude' }
    ])
    expect(buildRoomInput('Room', 'code', '', [row({ mode: 'plan' })], input).participants).toEqual(
      [{ name: 'Builder', adapterId: 'claude', metadata: { mode: 'plan' } }]
    )
  })

  it('blocks a stale mode and never serializes it', () => {
    const input = catalog([claude])
    expect(participantRowValid(row({ mode: 'bypass' }), input)).toBe(false)
    expect(
      buildRoomInput('Room', 'code', '', [row({ mode: 'bypass' })], input).participants
    ).toEqual([{ name: 'Builder', adapterId: 'claude' }])
  })

  it('keeps a default Claude participant valid without a model catalog', () => {
    const noModels = adapter('claude', {
      modelSelection: true,
      fastMode: true,
      modes: ['acceptEdits', 'plan']
    })
    expect(participantRowValid(row(), catalog([noModels]))).toBe(true)
    expect(participantRowValid(row({ mode: 'acceptEdits' }), catalog([noModels]))).toBe(true)
  })

  it('accepts an advertised default or unknown advertised mode', () => {
    const info = adapter('claude', { modes: ['default', 'customMode'] })
    expect(participantRowValid(row({ mode: 'default' }), catalog([info]))).toBe(true)
    expect(participantRowValid(row({ mode: 'customMode' }), catalog([info]))).toBe(true)
  })
})
