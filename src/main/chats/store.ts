import { join } from 'node:path'
import type { Chat } from '../../shared/chat-types'
import type { ChatRepository } from '../storage/domain-ports'
import { JsonStore } from '../storage/json-store'

/** Storage contract ChatRegistry uses: ordered list, upsert and remove. */
export interface ChatStorage {
  readonly root: string
  list(): Promise<Chat[]>
  save(chat: Chat): Promise<void>
  remove(id: string): Promise<void>
}

/** Persist chats, their participants, and their workspace paths. */
export class ChatStore implements ChatStorage {
  private readonly store: JsonStore<Chat[]> | null

  constructor(
    readonly root: string,
    private readonly repository?: ChatRepository
  ) {
    this.store = repository ? null : new JsonStore(join(root, 'chats.json'), () => [])
  }

  async list(): Promise<Chat[]> {
    if (this.repository) return this.repository.list()
    return this.store!.read()
  }

  async save(chat: Chat): Promise<void> {
    if (this.repository) {
      await this.repository.save(chat)
      return
    }
    const chats = await this.store!.read()
    const index = chats.findIndex((item) => item.id === chat.id)
    if (index === -1) {
      await this.store!.write([...chats, chat])
      return
    }
    const next = [...chats]
    next[index] = chat
    await this.store!.write(next)
  }

  async remove(id: string): Promise<void> {
    if (this.repository) {
      await this.repository.remove(id)
      return
    }
    const chats = await this.store!.read()
    await this.store!.write(chats.filter((item) => item.id !== id))
  }

  /** Legacy read alias over the ordered list. */
  read(): Promise<Chat[]> {
    return this.list()
  }

  /** Legacy whole-list write kept for callers that still replace the list. */
  async write(chats: Chat[]): Promise<void> {
    if (!this.repository) {
      await this.store!.write(chats)
      return
    }
    const existing = await this.repository.list()
    const keep = new Set(chats.map((chat) => chat.id))
    for (const chat of existing) {
      if (!keep.has(chat.id)) await this.repository.remove(chat.id)
    }
    for (const chat of chats) await this.repository.save(chat)
  }
}
