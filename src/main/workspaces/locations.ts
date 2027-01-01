import { mkdir } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'
import { label } from '../../shared/labels'
import type { WorkspaceInfo } from '../../shared/workspace'
import type { SettingsService } from '../settings'

/** Compare two filesystem paths using the platform's case and separator rules. */
export function samePath(left: string, right: string): boolean {
  const a = resolve(left)
  const b = resolve(right)
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
}

/** Turn a display name into a safe single-folder name. */
export function folderName(value: string): string {
  const printable = [...value]
    .map((character) => (character.charCodeAt(0) < 32 ? ' ' : character))
    .join('')
  const cleaned = printable
    .replace(/[<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '')
  return cleaned || 'workspace'
}

/** A stable, readable folder for one workspace, suffixed to avoid collisions. */
export function workspaceFolder(name: string, id: string): string {
  const slug = folderName(name)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return `${slug || 'workspace'}-${id.slice(0, 8)}`
}

/** Resolve the configured or default workspace root and its subfolders. */
export class WorkspaceLocations {
  constructor(
    private readonly documents: string,
    private readonly settings: SettingsService,
    private readonly defaultFolder: string = folderName(label('app.name'))
  ) {}

  async info(): Promise<WorkspaceInfo> {
    const settings = await this.settings.read()
    const configured = settings.workspaceRoot?.trim()
    const override = configured && isAbsolute(configured) ? configured : undefined
    const root = override ?? join(this.documents, this.defaultFolder)
    const savedImages = settings.imagesRoot?.trim()
    return {
      root,
      configuredRoot: override,
      agents: join(root, 'agents'),
      chats: join(root, 'chats'),
      projects: join(root, 'projects'),
      images: join(root, 'images'),
      configuredImages: savedImages && isAbsolute(savedImages) ? savedImages : undefined
    }
  }

  /**
   * Create the default images folder, so an agent told to save there does not
   * have to make it first. The saved override is the user's to prepare.
   */
  async ensureImages(): Promise<string> {
    const info = await this.info()
    await mkdir(info.images, { recursive: true })
    return info.images
  }

  /** Parent for a new agent workspace. */
  async agentParent(): Promise<string> {
    return (await this.info()).agents
  }

  /** Parent for a new chat workspace, or the per-chat override. */
  async chatParent(override?: string): Promise<string> {
    const trimmed = override?.trim()
    if (trimmed) {
      if (!isAbsolute(trimmed)) {
        throw new Error('Workspace folder must be an absolute path')
      }
      return trimmed
    }
    return (await this.info()).chats
  }
}
