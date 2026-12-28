/** The minimal event shape the normalizer reads from OpenCode. */
export interface RawEvent {
  type: string
  /** Event creation time in ms, when the server stamped one. */
  created?: number
  data?: Record<string, unknown>
}

/** The session fields the sidebar actually uses. */
export interface RawSessionInfo {
  id: string
  parentID?: string
  agent?: string
  model?: { providerID: string; id: string; variant?: string }
  title?: string
  outcome?: 'succeeded' | 'failed' | 'interrupted'
  time: { created: number; updated: number }
}

/** The tool-state fields shared by live events and persisted messages. */
export interface RawToolState {
  status: 'streaming' | 'running' | 'completed' | 'error'
  input?: unknown
  content?: Array<{ type: string; text?: string; uri?: string; mime?: string; name?: string | null }>
  error?: { message?: string }
}

/** One assistant content block: text, reasoning, or tool. */
export interface RawAssistantContent {
  type: 'text' | 'reasoning' | 'tool'
  text?: string
  id?: string
  name?: string
  state?: RawToolState
}

/** Token counts as OpenCode reports them, with cache nested under `cache`. */
export interface RawTokenUsage {
  input: number
  output: number
  reasoning: number
  cache: { read: number; write: number }
}

/** A persisted user message. */
export interface RawUserMessage {
  id: string
  type: 'user'
  text: string
  time: { created: number }
  files?: Array<{ name?: string }>
}

/** A persisted assistant message and its content blocks. */
export interface RawAssistantMessage {
  id: string
  type: 'assistant'
  agent?: string
  model?: { providerID: string; id: string; variant?: string }
  time: { created: number }
  content: RawAssistantContent[]
  snapshot?: { start?: string; end?: string; files?: string[] }
  /** The provider's charge for this message in USD, when it reports one. */
  cost?: number
  /** Token counts for this message, when the provider reports them. */
  tokens?: RawTokenUsage
}

/** A persisted compaction message: running, completed or failed. */
export interface RawCompactionMessage {
  id: string
  type: 'compaction'
  time: { created: number }
  status: 'running' | 'completed' | 'failed'
  reason: 'auto' | 'manual'
  model?: { providerID: string; id: string; variant?: string }
  summary?: string
  cost?: number
  tokens?: RawTokenUsage
  error?: { type?: string; message?: string }
}

/** Any persisted message the normalizer may encounter. */
export type RawMessage =
  | RawUserMessage
  | RawAssistantMessage
  | RawCompactionMessage
  | { id: string; type: string }
