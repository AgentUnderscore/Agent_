import { resolveModel } from '../../shared/agent-config'
import type { UpdateChatParticipantsInput } from '../../shared/chat-contracts'
import type { Chat, ChatParticipant } from '../../shared/chat-types'
import type { AppEvent } from '../../shared/events'
import { label } from '../../shared/labels'
import { isQuotaFailure, type RunFailure } from '../../shared/run-failure'
import type { Settings } from '../../shared/settings'
import type { Bot, ModelRef } from '../../shared/types'
import type { BotRegistry } from '../bots/registry'
import type { OpenCodePort, SessionInfo } from '../opencode/port'
import type { ProjectRegistry } from '../projects/registry'
import type { SettingsService } from '../settings'
import type { ChatRegistry } from './registry'

const MAX_ANCESTORS = 5
const SETTLE_MS = 700

/** Everything paid fallback reads or writes, injectable for its tests. */
export interface PaidFallbackDeps {
  bots: Pick<BotRegistry, 'list'>
  chats: Pick<ChatRegistry, 'list'>
  projects?: Pick<ProjectRegistry, 'get' | 'setRoster'>
  settings: Pick<SettingsService, 'read'>
  port: Pick<OpenCodePort, 'sessionInfo' | 'setModel' | 'prompt'>
  updateParticipants: (input: UpdateChatParticipantsInput) => Promise<Chat>
  notify?: (message: string) => void
  changed?: () => void
  /** Wait for OpenCode to reload rewritten agent files before retrying. */
  settle?: (ms: number) => Promise<void>
}

interface ChatRoot {
  chat: Chat
  rootID: string
}

interface Target {
  participant: ChatParticipant
  paid: ModelRef
}

function defaultsOf(settings: Settings): { freeModel?: ModelRef; paidModel?: ModelRef } {
  return { freeModel: settings.defaultFreeModel, paidModel: settings.defaultPaidModel }
}

function sameModel(left: ModelRef | undefined, right: ModelRef | undefined): boolean {
  return Boolean(left && right && left.providerID === right.providerID && left.id === right.id)
}

function participantKey(participant: ChatParticipant): string {
  return `${participant.kind}:${participant.id}`
}

function directoryKey(path: string): string {
  return path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}

/** Walk up from a failed session to the chat and root session that own it. */
async function locateChat(
  port: Pick<OpenCodePort, 'sessionInfo'>,
  chats: Chat[],
  info: SessionInfo
): Promise<ChatRoot | undefined> {
  let current: SessionInfo | undefined = info
  for (let depth = 0; depth <= MAX_ANCESTORS && current; depth += 1) {
    const id = current.id
    const chat = chats.find((item) => item.sessionID === id)
    if (chat) return { chat, rootID: id }
    current = current.parentID ? ((await port.sessionInfo(current.parentID)) ?? undefined) : undefined
  }
  return undefined
}

/** Free app agents in the chat that should move to paid for this failure. */
function pickTargets(input: {
  chat: Chat
  bots: Map<string, Bot>
  settings: Settings
  failing: SessionInfo
  root: boolean
}): Target[] {
  const { chat, bots, settings, failing, root } = input
  const defaults = defaultsOf(settings)
  const handle = failing.agent?.toLowerCase()
  const specific = Boolean(
    handle &&
      chat.participants.some(
        (item) => item.kind === 'agent' && item.handle.toLowerCase() === handle
      )
  )
  const targets: Target[] = []
  for (const participant of chat.participants) {
    if (participant.kind !== 'agent' || participant.spendMode === 'paid') continue
    const bot = bots.get(participant.id)
    if (!bot) continue
    const paid = resolveModel(bot.profile, defaults, 'paid')
    if (!paid) continue
    const free = participant.model ?? resolveModel(bot.profile, defaults, 'free')
    if (sameModel(paid, free) || sameModel(paid, failing.model)) continue
    const handleMatch = Boolean(handle) && participant.handle.toLowerCase() === handle
    // With no configured free model the participant runs OpenCode's default,
    // the same model this free-mode failure came from.
    const modelMatch = Boolean(failing.model) && (!free || sameModel(free, failing.model))
    const hostFallback = root && !specific && participant.id === chat.botID
    if (handleMatch || modelMatch || hostFallback) targets.push({ participant, paid })
  }
  return targets
}

/** The roster edit that marks the targets paid and drops their model overrides. */
function paidRoster(
  chat: Chat,
  targets: Set<string>
): UpdateChatParticipantsInput['participants'] {
  return chat.participants.map((participant) => {
    const paid = targets.has(participantKey(participant))
    const base = {
      kind: participant.kind,
      id: participant.id,
      name: participant.name,
      ...(participant.description ? { description: participant.description } : {})
    }
    if (paid) return { ...base, spendMode: 'paid' as const }
    return {
      ...base,
      ...(participant.spendMode ? { spendMode: participant.spendMode } : {}),
      ...(participant.model ? { model: participant.model } : {})
    }
  })
}

/** Record the paid switch on the project's shared roster too, when it has one. */
async function markProjectPaid(
  deps: PaidFallbackDeps,
  projectID: string | undefined,
  targets: Set<string>
): Promise<void> {
  if (!projectID || !deps.projects) return
  const project = await deps.projects.get(projectID)
  if (!project) return
  await deps.projects.setRoster(
    projectID,
    project.participants.map((participant) => {
      if (!targets.has(participantKey(participant))) return participant
      const { model: _drop, ...rest } = participant
      return { ...rest, spendMode: 'paid' as const }
    })
  )
}

/**
 * When a free model hits its quota or rate limit and the user opted in, move the
 * agents using it to their paid models and continue the turn once.
 */
export class PaidFallback {
  private readonly active = new Set<string>()
  private readonly continuing = new Set<string>()
  private readonly pendingRoots = new Set<string>()

  constructor(private readonly deps: PaidFallbackDeps) {}

  /** Observe run lifecycle events; a quota failure starts one recovery attempt. */
  observe(event: AppEvent): void {
    if (event.type !== 'run.status') return
    if (event.status === 'running') {
      this.active.add(event.sessionID)
      return
    }
    this.active.delete(event.sessionID)
    this.continuing.delete(event.sessionID)
    const failure = event.status === 'failed' ? event.error : undefined
    const work =
      failure && isQuotaFailure(failure)
        ? this.recover(event.sessionID, failure)
        : Promise.resolve(false)
    void work
      .catch((error: unknown) => console.error('[fallback] recovery failed', error))
      .finally(() => {
        if (this.pendingRoots.has(event.sessionID)) void this.flushPending(event.sessionID)
      })
  }

  /** Switch the affected free models to paid and continue, when eligible. */
  async recover(failedSessionID: string, _failure: RunFailure): Promise<boolean> {
    const settings = await this.deps.settings.read()
    if (!settings.autoPaidFallback) return false
    const info = await this.deps.port.sessionInfo(failedSessionID)
    if (!info) return false
    const chats = await this.deps.chats.list()
    const located = await locateChat(this.deps.port, chats, info)
    if (located) return this.recoverChat(located, failedSessionID, info, settings)
    return this.recoverPlain(failedSessionID, info, settings)
  }

  private async recoverChat(
    located: ChatRoot,
    failedSessionID: string,
    info: SessionInfo,
    settings: Settings
  ): Promise<boolean> {
    const { chat, rootID } = located
    const rootFailure = failedSessionID === rootID
    const bots = await this.deps.bots.list()
    const botMap = new Map(bots.map((bot) => [bot.id, bot]))
    const targets = pickTargets({ chat, bots: botMap, settings, failing: info, root: rootFailure })
    if (targets.length === 0) {
      if (rootFailure) this.pendingRoots.delete(rootID)
      return false
    }
    const keys = new Set(targets.map((target) => participantKey(target.participant)))
    const paidModels = new Map(targets.map((target) => [participantKey(target.participant), target.paid]))
    let updated: Chat
    try {
      updated = await this.deps.updateParticipants({
        chatID: chat.id,
        participants: paidRoster(chat, keys)
      })
    } catch (error) {
      console.error('[fallback] roster update failed', error)
      return false
    }
    await markProjectPaid(this.deps, updated.projectID, keys)
    await this.switchSessionModel(rootID, info, updated, paidModels, rootFailure)
    this.announce(targets.map((target) => target.participant.name))
    this.deps.changed?.()
    if (rootFailure) {
      this.pendingRoots.delete(rootID)
      await this.sendContinuation(rootID)
    } else {
      this.pendingRoots.add(rootID)
      if (!this.active.has(rootID)) await this.flushPending(rootID)
    }
    return true
  }

  private async recoverPlain(
    sessionID: string,
    info: SessionInfo,
    settings: Settings
  ): Promise<boolean> {
    const bots = await this.deps.bots.list()
    const bot = bots.find((item) => directoryKey(item.workspace) === directoryKey(info.directory))
    if (!bot) return false
    const defaults = defaultsOf(settings)
    const free = resolveModel(bot.profile, defaults, 'free')
    if (info.model && free && !sameModel(free, info.model)) return false
    const paid = resolveModel(bot.profile, defaults, 'paid')
    if (!paid || sameModel(paid, free) || sameModel(paid, info.model)) return false
    try {
      await this.deps.port.setModel(sessionID, paid)
    } catch {
      return false
    }
    this.announce([bot.name])
    this.deps.changed?.()
    await this.sendContinuation(sessionID)
    return true
  }

  private async switchSessionModel(
    rootID: string,
    info: SessionInfo,
    updated: Chat,
    paidModels: Map<string, ModelRef>,
    rootFailure: boolean
  ): Promise<void> {
    let chosen = paidModels.get(`agent:${updated.botID}`)
    if (!chosen && rootFailure) {
      const handle = info.agent?.toLowerCase()
      const agent = updated.participants.find(
        (item) => handle && item.kind === 'agent' && item.handle.toLowerCase() === handle
      )
      chosen = (agent ? paidModels.get(participantKey(agent)) : undefined) ?? [...paidModels.values()][0]
    }
    if (!chosen || sameModel(chosen, info.model)) return
    await this.deps.port.setModel(rootID, chosen).catch(() => undefined)
  }

  private announce(names: string[]): void {
    this.deps.notify?.(label('chat.fallback.notice', { names: names.join(', ') }))
  }

  private async flushPending(rootID: string): Promise<void> {
    if (!this.pendingRoots.delete(rootID)) return
    await this.sendContinuation(rootID)
  }

  private async sendContinuation(rootID: string): Promise<void> {
    if (this.continuing.has(rootID)) return
    this.continuing.add(rootID)
    try {
      if (this.deps.settle) await this.deps.settle(SETTLE_MS)
      else await new Promise((resolve) => setTimeout(resolve, SETTLE_MS))
      await this.deps.port.prompt(rootID, label('chat.fallback.continue'))
    } catch (error) {
      this.continuing.delete(rootID)
      console.error('[fallback] continuation failed', error)
    }
  }
}
