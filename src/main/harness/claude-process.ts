import { spawn } from 'node:child_process'
import type { RuntimeInput } from '../../shared/harness/runtime'
import type { ClaudeQuery, ClaudeQueryOptions, ClaudeSdkUserMessage } from './claude-sdk'
import { terminateProcessTree } from './process-tree'

const INITIALIZE_TIMEOUT_MS = 15_000

/** The custom process spawner hook accepted by the SDK's `query()` options. */
export type ClaudeProcessSpawner = NonNullable<ClaudeQueryOptions['spawnClaudeCodeProcess']>

const WINDOWS_SHELL_SCRIPT_RE = /\.(?:cmd|bat)$/i

function quoteWindowsArg(value: string): string {
  return `"${value.replace(/"/g, '\\"')}"`
}

function windowsShellLaunch(
  command: string,
  args: string[]
): { command: string; args: string[] } {
  const comspec = process.env.ComSpec || process.env.COMSPEC || 'cmd.exe'
  const line = [command, ...args].map(quoteWindowsArg).join(' ')
  return { command: comspec, args: ['/d', '/s', '/c', `"${line}"`] }
}

/** Build the user message text for one runtime input, including parts. */
export function claudeInputText(input: RuntimeInput): string {
  const parts: string[] = []
  if (input.text) parts.push(input.text)
  for (const part of input.parts ?? []) {
    if (part.kind === 'file') {
      parts.push(`[file: ${part.uri}${part.name ? ` (${part.name})` : ''}]`)
    } else if (part.kind === 'data') {
      try {
        parts.push(JSON.stringify(part.data))
      } catch {
        parts.push(String(part.data))
      }
    } else if (part.kind === 'text' && !input.text.trim() && part.text) {
      parts.push(part.text)
    }
  }
  return parts.join('\n')
}

/** Build one SDK streaming-input user message bound to this session. */
export function createClaudeUserMessage(
  input: RuntimeInput,
  sessionId: string
): ClaudeSdkUserMessage {
  return {
    type: 'user',
    message: { role: 'user', content: claudeInputText(input) },
    parent_tool_use_id: null,
    session_id: sessionId
  }
}

/** Await CLI initialization for a resumed or forked query within a bounded timeout. */
export async function awaitClaudeInitialization(
  query: ClaudeQuery,
  timeoutMs: number = INITIALIZE_TIMEOUT_MS
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('Claude Code did not initialize in time.')),
      timeoutMs
    )
  })
  try {
    await Promise.race([query.initializationResult(), timeout])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/** Close a Claude query, ignoring errors when it already ended or failed startup. */
export function closeClaudeQuery(query: ClaudeQuery): void {
  try {
    query.close()
  } catch {
    // The query may already have ended after a failed resume.
  }
}

/** A push/close async iterable of SDK user messages for streaming input mode. */
export class ClaudeInputQueue implements AsyncIterable<ClaudeSdkUserMessage> {
  private readonly items: ClaudeSdkUserMessage[] = []
  private readonly waiters: Array<(value: IteratorResult<ClaudeSdkUserMessage>) => void> = []
  private closed = false

  /** Enqueue one user message; returns false after `close()`. */
  push(message: ClaudeSdkUserMessage): boolean {
    if (this.closed) return false
    const waiter = this.waiters.shift()
    if (waiter) waiter({ value: message, done: false })
    else this.items.push(message)
    return true
  }

  /** End the stream so the SDK closes the CLI's stdin. */
  close(): void {
    if (this.closed) return
    this.closed = true
    for (const waiter of this.waiters.splice(0)) {
      waiter({ value: undefined, done: true })
    }
  }

  /** Whether the input stream has been closed. */
  get isClosed(): boolean {
    return this.closed
  }

  [Symbol.asyncIterator](): AsyncIterator<ClaudeSdkUserMessage> {
    return {
      next: () => {
        const item = this.items.shift()
        if (item) return Promise.resolve({ value: item, done: false })
        if (this.closed) return Promise.resolve({ value: undefined, done: true })
        return new Promise<IteratorResult<ClaudeSdkUserMessage>>((resolve) => {
          this.waiters.push(resolve)
        })
      }
    }
  }
}

/**
 * When to use: a Claude session spawns the user's Claude Code CLI through the
 * SDK. Spawns into its own POSIX process group (or Windows tree) and routes
 * every kill and the SDK's forwarded abort signal through `terminateProcessTree`
 * so closing the session or quitting the app leaves no child processes behind.
 */
export function createClaudeProcessSpawner(
  spawnFn: typeof spawn = spawn,
  platform: NodeJS.Platform = process.platform
): ClaudeProcessSpawner {
  return (options) => {
    const needsShell = platform === 'win32' && WINDOWS_SHELL_SCRIPT_RE.test(options.command)
    const launch = needsShell
      ? windowsShellLaunch(options.command, options.args)
      : { command: options.command, args: options.args }
    const child = spawnFn(launch.command, launch.args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      shell: false,
      ...(needsShell ? { windowsVerbatimArguments: true } : {}),
      detached: platform !== 'win32'
    })
    child.on('error', () => undefined)
    child.stdin?.on('error', () => undefined)
    child.stdout?.on('error', () => undefined)
    child.stderr?.on('error', () => undefined)
    const killTree = (): void => {
      terminateProcessTree(child, { platform })
    }
    options.signal.addEventListener('abort', killTree, { once: true })
    child.once('exit', () => {
      options.signal.removeEventListener('abort', killTree)
    })
    child.kill = (() => {
      killTree()
      return true
    }) as typeof child.kill
    return child as unknown as ReturnType<ClaudeProcessSpawner>
  }
}
