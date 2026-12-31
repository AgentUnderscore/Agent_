import { lstat, mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import type {
  ReadTextFileRequest,
  ReadTextFileResponse,
  WriteTextFileRequest,
  WriteTextFileResponse
} from '@agentclientprotocol/sdk'
import { insideRoot } from '../computer/contained'

const DEFAULT_MAX_BYTES = 5 * 1024 * 1024

function lineWindow(
  content: string,
  line: number | null | undefined,
  limit: number | null | undefined
): string {
  const hasLine = line !== undefined && line !== null
  const hasLimit = limit !== undefined && limit !== null
  if (!hasLine && !hasLimit) return content
  const startLine = hasLine ? line : 1
  if (!Number.isInteger(startLine) || startLine < 1) {
    throw new Error('File line must be a positive integer')
  }
  if (hasLimit && (!Number.isInteger(limit) || limit < 1)) {
    throw new Error('File limit must be a positive integer')
  }
  const lines = content.split(/\r?\n/)
  const start = startLine - 1
  const end = hasLimit ? start + limit : undefined
  return lines.slice(start, end).join('\n')
}

/**
 * When to use: an ACP agent asks the client to read or write text files. Every
 * path is required to be absolute and its real path (including symlinks and
 * existing ancestors) must stay inside that session's workspace root; attempts
 * to escape the workspace are rejected with a clear error.
 */
export class AcpWorkspaceFs {
  private readonly root: string
  private readonly maxBytes: number

  constructor(
    workspacePath: string,
    options: { platform?: NodeJS.Platform; maxBytes?: number } = {}
  ) {
    this.root = resolve(workspacePath)
    void options.platform
    this.maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES
  }

  private async realRoot(): Promise<string> {
    return realpath(this.root)
  }

  private validateAbsolute(path: string): string {
    if (!isAbsolute(path)) {
      throw new Error(`Path must be absolute: ${path}`)
    }
    return resolve(path)
  }

  private async resolveExisting(requested: string): Promise<string> {
    const lexical = this.validateAbsolute(requested)
    const root = await this.realRoot()
    let real: string
    try {
      real = await realpath(lexical)
    } catch {
      throw new Error(`File does not exist: ${requested}`)
    }
    if (!insideRoot(root, real)) {
      throw new Error(`Path is outside the session workspace: ${requested}`)
    }
    return real
  }

  private async resolveForWrite(requested: string): Promise<string> {
    const lexical = this.validateAbsolute(requested)
    const root = await this.realRoot()
    const missing: string[] = []
    let probe = lexical
    let existingReal: string | null = null
    while (true) {
      let exists = true
      try {
        await lstat(probe)
      } catch {
        exists = false
      }
      if (exists) {
        try {
          existingReal = await realpath(probe)
        } catch {
          // A dangling symlink cannot be resolved safely; treat it as an escape.
          existingReal = null
        }
        break
      }
      const parent = dirname(probe)
      if (parent === probe) break
      missing.unshift(basename(probe))
      probe = parent
    }
    if (!existingReal || !insideRoot(root, existingReal)) {
      throw new Error(`Path is outside the session workspace: ${requested}`)
    }
    const target = missing.length > 0 ? join(existingReal, ...missing) : existingReal
    if (!insideRoot(root, target)) {
      throw new Error(`Path is outside the session workspace: ${requested}`)
    }
    return target
  }

  /** Read a workspace file as UTF-8, optionally returning a 1-based line window. */
  async read(params: ReadTextFileRequest): Promise<ReadTextFileResponse> {
    const target = await this.resolveExisting(params.path)
    const info = await stat(target)
    if (info.size > this.maxBytes) {
      throw new Error('File is too large to read through ACP')
    }
    const content = await readFile(target, 'utf8')
    if (Buffer.byteLength(content, 'utf8') > this.maxBytes) {
      throw new Error('File is too large to read through ACP')
    }
    return { content: lineWindow(content, params.line, params.limit) }
  }

  /** Write UTF-8 content to a workspace path, creating missing folders below the root. */
  async write(params: WriteTextFileRequest): Promise<WriteTextFileResponse> {
    if (typeof params.content !== 'string') throw new Error('File content must be text')
    if (Buffer.byteLength(params.content, 'utf8') > this.maxBytes) {
      throw new Error('File is too large to write through ACP')
    }
    const target = await this.resolveForWrite(params.path)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, params.content, 'utf8')
    return {}
  }
}
