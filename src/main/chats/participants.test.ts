import { describe, expect, it } from 'vitest'
import type { ChatParticipant } from '../../shared/chat-types'
import type { Settings } from '../../shared/settings'
import type { Bot } from '../../shared/types'
import type { RoleRegistry } from '../roles/registry'
import { resolveParticipants } from './participants'

const free = { providerID: 'free', id: 'small' }
const paid = { providerID: 'paid', id: 'large' }

const bot = {
  id: 'bot-1',
  name: 'Builder',
  profile: { roleID: 'coder', skillIDs: [], freeModel: free, paidModel: paid }
} as unknown as Bot

const settings = {
  defaultSpendMode: 'free',
  defaultFreeModel: free,
  defaultPaidModel: paid
} as unknown as Settings

const roles = { get: async () => undefined } as unknown as RoleRegistry

const existing: ChatParticipant = {
  kind: 'agent',
  id: 'bot-1',
  name: 'Builder',
  handle: 'builder',
  description: 'Builds.',
  spendMode: 'free',
  model: free
}

describe('resolveParticipants spend slots', () => {
  it('drops a chosen model override when the free/paid slot changes', async () => {
    const [resolved] = await resolveParticipants(
      [{ kind: 'agent', id: 'bot-1', name: 'Builder', spendMode: 'paid' }],
      settings,
      [bot],
      roles,
      [existing]
    )
    expect(resolved.participant.spendMode).toBe('paid')
    expect(resolved.participant.model).toBeUndefined()
    expect(resolved.model).toEqual(paid)
  })

  it('keeps a chosen model override when the slot stays the same', async () => {
    const [resolved] = await resolveParticipants(
      [{ kind: 'agent', id: 'bot-1', name: 'Builder' }],
      settings,
      [bot],
      roles,
      [existing]
    )
    expect(resolved.participant.spendMode).toBe('free')
    expect(resolved.participant.model).toEqual(free)
    expect(resolved.model).toEqual(free)
  })
})
