import { describe, expect, it } from 'vitest'
import type { A2uiActionRecord, A2uiSurfaceRecord } from '../../../shared/a2ui-channel'
import { applyA2uiEvent, mergeFeedRecords, type A2uiFeedState } from './a2ui-feed'

function surface(id: string, sessionID = 'ses_1', createdAt = 1): A2uiSurfaceRecord {
  return {
    id,
    sessionID,
    messages: [],
    surfaceIds: ['demo'],
    componentCount: 1,
    createdAt
  }
}

function action(
  id: string,
  status: A2uiActionRecord['status'] = 'pending',
  createdAt = 1
): A2uiActionRecord {
  return {
    id,
    sessionID: 'ses_1',
    surfaceId: 'demo',
    action: 'answer',
    context: {},
    status,
    promptText: '[A2UI action] {}',
    messageID: `msg_${id}`,
    createdAt,
    updatedAt: createdAt
  }
}

function emptyFeed(): A2uiFeedState {
  return { a2uiSurfaces: {}, a2uiActions: {} }
}

describe('applyA2uiEvent', () => {
  it('adds a surface once and ignores a duplicate event', () => {
    const record = surface('a2s_1')
    const once = applyA2uiEvent(emptyFeed(), {
      type: 'a2ui.surface',
      sessionID: 'ses_1',
      surface: record
    })
    expect(once?.a2uiSurfaces.ses_1).toEqual([record])
    const twice = applyA2uiEvent(once as A2uiFeedState, {
      type: 'a2ui.surface',
      sessionID: 'ses_1',
      surface: record
    })
    expect(twice?.a2uiSurfaces.ses_1).toEqual([record])
  })

  it('updates an action record in place across delivery states', () => {
    const pending = action('a2a_1', 'pending')
    const started = applyA2uiEvent(emptyFeed(), {
      type: 'a2ui.action',
      sessionID: 'ses_1',
      action: pending
    }) as A2uiFeedState
    const sent = action('a2a_1', 'sent')
    const next = applyA2uiEvent(started, {
      type: 'a2ui.action',
      sessionID: 'ses_1',
      action: sent
    })
    expect(next?.a2uiActions.ses_1).toEqual([sent])
  })

  it('ignores unrelated events', () => {
    expect(applyA2uiEvent(emptyFeed(), { type: 'notice', message: 'hi' })).toBeNull()
  })
})

describe('mergeFeedRecords', () => {
  it('merges server and live records by id, oldest first', () => {
    const live = [surface('a2s_1', 'ses_1', 2), surface('a2s_2', 'ses_1', 3)]
    const loaded = [surface('a2s_1', 'ses_1', 1), surface('a2s_3', 'ses_1', 4)]
    expect(mergeFeedRecords(live, loaded).map((item) => item.id)).toEqual([
      'a2s_1',
      'a2s_2',
      'a2s_3'
    ])
  })
})
